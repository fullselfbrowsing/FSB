/**
 * Which model turns speech into words, and whether continuous voice mode can
 * run.
 *
 * Two names are locked: Whisper large v3 turbo for the words, and Nemotron 3.5
 * Lightning for the runs and the sorting of continuous mode. Both are served by
 * OpenRouter. OpenAI's own API has no large v3 turbo, so an OpenAI key uses the
 * first model of OPENAI_SPEECH its list names.
 *
 * Without a key of the user's that can do it, the FSB free trial does, on
 * FSB's own account: Whisper too, and for the runs and the sorting the one
 * model the trial serves (CHAT_MODEL in utils/fsb-trial.js).
 * It is the engine 'fsb', and whether it can be used now is handed in.
 *
 * What the services list is kept in chrome.storage.local (STORAGE_KEY) and
 * checked when a key changes, when the Voice Input card opens, and once a day.
 * A model nobody has checked yet counts as there for dictation, where a wrong
 * guess costs one press, and as unknown for continuous mode.
 *
 * Pure: no chrome.* calls, no storage writes, no logging. The worker
 * (utils/voice-session.js) and the control panel store the state.
 *
 * One global: FsbVoiceModels (also module.exports for tests).
 */
(function initVoiceModels(root) {
  'use strict';

  const STORAGE_KEY = 'fsbVoiceModels';
  const SPEECH_MODEL = 'openai/whisper-large-v3-turbo';
  const LOOP_MODEL = 'nvidia/nemotron-3.5-lightning';
  const LOOP_PROVIDER = 'openrouter';
  const OPENAI_SPEECH = Object.freeze(['whisper-large-v3-turbo', 'gpt-transcribe', 'whisper-1']);
  const OPENAI_UNCHECKED = 'gpt-transcribe';   // until its list has been read

  const PROVIDERS = Object.freeze(['auto', 'fsb', 'browser', 'whisper']);
  const DEFAULT_PROVIDER = 'auto';
  const TRIAL = 'fsb';                         // the free trial, as an engine and as a provider of runs
  // The engine a microphone outside the browser cannot feed (Safari, where
  // FSB's Mac app listens): no page is there to recognise speech. route() takes
  // this list as `without`.
  const NATIVE_WITHOUT = Object.freeze(['browser']);
  const KEY_FIELDS = Object.freeze({ openrouter: 'openrouterApiKey', openai: 'openaiApiKey' });
  const SERVICES = Object.freeze(Object.keys(KEY_FIELDS));

  const OPENROUTER = 'https://openrouter.ai/api/v1';
  const LISTS = Object.freeze({
    speech: OPENROUTER + '/audio/transcriptions/models/' + SPEECH_MODEL,
    loop: OPENROUTER + '/models/' + LOOP_MODEL + '/endpoints',
    openai: 'https://api.openai.com/v1/models'
  });

  const CHECK_EVERY_MS = 24 * 60 * 60 * 1000;
  const RETRY_CHECK_MS = 10 * 60 * 1000;       // after a check that got no answer
  const CHECK_TIMEOUT_MS = 10000;
  const REFUSED_MS = 6 * 60 * 60 * 1000;       // a key a call was refused with is left alone this long

  const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
  const isTime = (value) => typeof value === 'number' && Number.isFinite(value) && value > 0;
  const keyOf = (keys, service) => {
    const key = isObject(keys) ? keys[service] : null;
    return typeof key === 'string' ? key.trim() : '';
  };

  function normalizeProvider(value) {
    return PROVIDERS.includes(value) ? value : DEFAULT_PROVIDER;
  }

  /** Tells one key from another without holding it: a stored check belongs to the key it was made with. */
  function keyMark(key) {
    let hash = 0x811c9dc5;
    for (let i = 0; i < key.length; i += 1) hash = Math.imul(hash ^ key.charCodeAt(i), 0x01000193) >>> 0;
    return key ? key.length + '-' + hash.toString(16) : '';
  }

  // Three answers: listed (true), not listed (false), nobody knows (null).
  const known = (value) => (value === true || value === false ? value : null);

  function normalizeState(raw) {
    const source = isObject(raw) ? raw : {};
    const out = {};
    for (const service of SERVICES) {
      const one = isObject(source[service]) ? source[service] : {};
      out[service] = {
        key: typeof one.key === 'string' ? one.key : '',
        checkedAt: isTime(one.checkedAt) ? one.checkedAt : 0,
        triedAt: isTime(one.triedAt) ? one.triedAt : 0,
        refusedUntil: isTime(one.refusedUntil) ? one.refusedUntil : 0
      };
    }
    const router = isObject(source.openrouter) ? source.openrouter : {};
    out.openrouter.speech = known(router.speech);
    out.openrouter.loop = known(router.loop);
    const openai = isObject(source.openai) ? source.openai : {};
    out.openai.models = Array.isArray(openai.models) ? OPENAI_SPEECH.filter((id) => openai.models.includes(id)) : null;
    return out;
  }

  /** What the state says about the key that is saved now; another key starts from nothing. */
  function entry(state, keys, service) {
    const all = normalizeState(state);
    const key = keyOf(keys, service);
    return all[service].key === keyMark(key) ? all[service] : Object.assign(normalizeState(null)[service], { key: keyMark(key) });
  }

  /** The services whose list has to be read again. */
  function due(state, keys, now) {
    return SERVICES.filter((service) => {
      if (!keyOf(keys, service)) return false;
      const one = entry(state, keys, service);
      return now - one.checkedAt >= CHECK_EVERY_MS && now - one.triedAt >= RETRY_CHECK_MS;
    });
  }

  // The status of one GET and its body, or null when no answer came.
  async function read(url, headers, options) {
    const doFetch = typeof options.fetchImpl === 'function' ? options.fetchImpl : root.fetch;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), options.timeoutMs || CHECK_TIMEOUT_MS);
    try {
      const response = await doFetch(url, { method: 'GET', headers, credentials: 'omit', cache: 'no-store', signal: controller.signal });
      let body = null;
      try { body = JSON.parse(await response.text()); } catch (_error) { /* judged by its status */ }
      return { status: response.status, body };
    } catch (_error) {
      return null;
    } finally {
      clearTimeout(timer);
    }
  }

  // One model's own page: there, not there, or no telling.
  async function listed(url, options) {
    const answer = await read(url, {}, options);
    if (!answer) return null;
    if (answer.status === 404) return false;
    if (answer.status !== 200 || !isObject(answer.body)) return null;
    const model = isObject(answer.body.data) ? answer.body.data : answer.body;
    if (typeof model.id !== 'string') return null;
    // A model nobody serves cannot be called.
    return !(Array.isArray(model.endpoints) && model.endpoints.length === 0);
  }

  const CHECKS = {
    // Both pages are public, so the key stays here.
    async openrouter(_key, before, options) {
      const [speech, loop] = await Promise.all([listed(LISTS.speech, options), listed(LISTS.loop, options)]);
      return {
        done: speech !== null && loop !== null,
        found: { speech: speech === null ? before.speech : speech, loop: loop === null ? before.loop : loop }
      };
    },
    async openai(key, before, options) {
      const answer = await read(LISTS.openai, { Authorization: 'Bearer ' + key }, options);
      const list = answer && answer.status === 200 && isObject(answer.body) && Array.isArray(answer.body.data) ? answer.body.data : null;
      if (!list) return { done: false, found: { models: before.models } };
      const ids = list.map((model) => (isObject(model) ? model.id : ''));
      return { done: true, found: { models: OPENAI_SPEECH.filter((id) => ids.includes(id)) } };
    }
  };

  /**
   * Reads the lists of the services with a key and returns the new state.
   * What could not be read keeps its last answer. Never rejects.
   * @param {Object} options - { state, keys: { openrouter, openai }, now, services, fetchImpl, timeoutMs,
   *   openKey(service) }; openKey resolves the key to call with where `keys` holds them as they are saved, encrypted.
   */
  async function check(options) {
    const { keys, now } = options;
    const state = normalizeState(options.state);
    const services = (options.services || SERVICES).filter((service) => keyOf(keys, service));
    await Promise.all(services.map(async (service) => {
      const before = entry(state, keys, service);
      const key = options.openKey ? await options.openKey(service) : keyOf(keys, service);
      const { done, found } = await CHECKS[service](key, before, options);
      state[service] = Object.assign(before, found, { triedAt: now }, done ? { checkedAt: now } : {});
    }));
    return state;
  }

  /**
   * A call was refused. An unknown model is missing from now on; a key without
   * credit, or one the service does not take, is left alone for some hours.
   */
  function refused(raw, keys, service, reason, model, now) {
    const state = normalizeState(raw);
    if (!SERVICES.includes(service)) return state;
    const one = entry(state, keys, service);
    if (reason === 'missing_model') {
      if (service === 'openai') one.models = (one.models || OPENAI_SPEECH).filter((id) => id !== model);
      else if (model === LOOP_MODEL) one.loop = false;
      else one.speech = false;
    } else {
      one.refusedUntil = now + REFUSED_MS;
    }
    state[service] = one;
    return state;
  }

  /** Choosing the engine again, or a new key, gives a refused key another try. */
  function clearRefusals(raw) {
    const state = normalizeState(raw);
    for (const service of SERVICES) state[service].refusedUntil = 0;
    return state;
  }

  // The engine a user's own key buys, or null.
  function own(service, { keys, state, now }) {
    if (!keyOf(keys, service)) return null;
    const one = entry(state, keys, service);
    if (one.refusedUntil > now) return null;
    if (service === 'openrouter') return one.speech === false ? null : { engine: service, model: SPEECH_MODEL };
    const model = one.models === null ? OPENAI_UNCHECKED : one.models[0];
    return model ? { engine: service, model } : null;
  }

  /**
   * The engines for the next press, best first: a key of the user's, then the
   * free trial. The browser's own recognition is the last one, where the
   * microphone's host has it.
   * @param {Object} options - { provider, keys, state, now, trial, without }; trial: true
   *   while the free trial can be used (FsbTrial.usable). without: the engines this
   *   build's microphone cannot feed ('browser' in Safari). A choice of one of them
   *   reads as Automatic, and the list can then be empty.
   */
  function route(options) {
    const without = Array.isArray(options.without) ? options.without : [];
    const chosen = normalizeProvider(options.provider);
    const provider = without.includes(chosen) ? DEFAULT_PROVIDER : chosen;
    const trial = options.trial === true && !without.includes(TRIAL) ? { engine: TRIAL, model: SPEECH_MODEL } : null;
    const keyed = SERVICES.map((service) => own(service, options));
    const order = provider === 'auto' ? keyed.concat(trial) : provider === 'whisper' ? keyed : provider === TRIAL ? [trial] : [];
    return order.filter(Boolean).concat(without.includes('browser') ? [] : { engine: 'browser', model: '' });
  }

  /**
   * The engines that hand FSB the sound, best first, so that it can tell whose
   * voice it is ("Only me", utils/voice-lock.js). The browser's own recognition
   * keeps the sound to itself. Where the user picked it there is none: their key
   * or the trial is not used in its place without their word.
   * @param {Object} options - as for route(), without `without`
   */
  function routeForLock(options) {
    return normalizeProvider(options.provider) === 'browser' ? [] : route(Object.assign({}, options, { without: ['browser'] }));
  }

  // What keeps the user's OpenRouter key from running continuous mode, or ''.
  function keyLacks({ keys, state, now }) {
    if (!keyOf(keys, LOOP_PROVIDER)) return 'no_key';
    const one = entry(state, keys, LOOP_PROVIDER);
    if (one.speech === false) return 'no_speech_model';
    if (one.loop === false) return 'no_loop_model';
    if (one.speech === null || one.loop === null) return 'unchecked';
    return one.refusedUntil > now ? 'key_refused' : '';
  }

  /**
   * Whether continuous mode can run, and on what: { ok, reason, service }.
   * service is 'openrouter' for the user's key, or 'fsb' for the free trial,
   * which steps in where that key is missing or cannot do it. reason says what
   * is missing when it cannot run: 'voice_off', 'no_key', 'no_speech_model',
   * 'no_loop_model', 'key_refused', or 'unchecked' while nobody has read
   * OpenRouter's lists for a key that is there.
   * @param {Object} options - { voiceOn, keys, state, now, trial }; trial as for route().
   */
  function continuous(options) {
    const no = (reason) => ({ ok: false, reason, service: '' });
    if (options.voiceOn !== true) return no('voice_off');
    const lacks = keyLacks(options);
    if (!lacks) return { ok: true, reason: '', service: LOOP_PROVIDER };
    // A key nobody has checked yet may still do it, and is asked first.
    if (lacks !== 'unchecked' && options.trial === true) return { ok: true, reason: '', service: TRIAL };
    return no(lacks);
  }

  const api = Object.freeze({
    STORAGE_KEY, SPEECH_MODEL, LOOP_MODEL, LOOP_PROVIDER, TRIAL, OPENAI_SPEECH, PROVIDERS, DEFAULT_PROVIDER, NATIVE_WITHOUT, KEY_FIELDS, SERVICES,
    LISTS, CHECK_EVERY_MS, RETRY_CHECK_MS, REFUSED_MS,
    normalizeProvider, normalizeState, keyMark, due, check, refused, clearRefusals, route, routeForLock, continuous
  });

  root.FsbVoiceModels = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
