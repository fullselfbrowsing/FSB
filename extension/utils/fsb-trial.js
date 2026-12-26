/**
 * The FSB free trial: the extension's side of the FSB server's /api/trial.
 *
 * An install without an API key of its own runs its tasks and its voice input
 * on FSB's account at OpenRouter, through FSB's server: one chat model and one
 * speech model, for a number of days or an amount of use, whichever comes
 * first. To the rest of the extension the trial is one more provider, `fsb`,
 * whose key is a random trial ID. This module holds what is the trial's own:
 * the addresses, the trial ID, the status call, and the small stored state
 * from which the panel, the bar and the mic tell how the trial stands.
 *
 * No chrome.* call and no logging: the storage area and the fetch it uses are
 * passed in. The trial ID is stored as fsbTrialId and the state as
 * fsbTrialState.
 *
 * MIRROR: CONTRACT is a hand-mirrored copy of
 * showcase/server/src/trial/contract.js. tests/fsb-trial.test.js deep-compares
 * the two, so both copies must change in the same commit.
 *
 * One global: FsbTrial (also module.exports for tests).
 */
(function initFsbTrial(root) {
  'use strict';

  const SERVER_ORIGIN = 'https://full-selfbrowsing.com';
  // The provider key the trial has in settings, beside xai, openrouter and the rest.
  const PROVIDER = 'fsb';
  const KEYS = Object.freeze({ id: 'fsbTrialId', state: 'fsbTrialState', applied: 'fsbTrialDefaultApplied' });
  const ONE_DAY_MS = 24 * 60 * 60 * 1000;

  function deepFreeze(value) {
    if (value !== null && typeof value === 'object' && !Object.isFrozen(value)) {
      for (const key of Object.keys(value)) deepFreeze(value[key]);
      Object.freeze(value);
    }
    return value;
  }

  const REASONS = [
    'disabled',
    'not_configured',
    'invalid_request',
    'unsupported_media_type',
    'payload_too_large',
    'rate_limited',
    'busy',
    'trial_spent',
    'trial_expired',
    'trial_paused',
    'new_id_limit',
    'not_found',
    'timeout',
    'upstream_rate_limited',
    'upstream_auth',
    'upstream_billing',
    'unavailable_model',
    'upstream_rejected',
    'upstream_unavailable',
    'upstream_error',
    'invalid_response',
    'server_error',
    'network_error',
    'aborted',
    'unavailable',
  ];
  const CLIENT_ONLY_REASONS = ['network_error', 'aborted', 'unavailable'];

  const CONTRACT = deepFreeze({
    SCHEMA_VERSION: 1,
    BASE_PATH: '/api/trial',
    PATHS: { chat: '/v1/chat/completions', speech: '/v1/audio/transcriptions', status: '/status' },
    ID_HEADER: 'Authorization',
    ID_SCHEME: 'Bearer',
    CHAT_MODEL: 'deepseek/deepseek-v4.1-flash-1214',
    SPEECH_MODEL: 'openai/whisper-large-v3-turbo',
    DEFAULT_LIMIT_USD: 1,
    DEFAULT_DAYS: 30,
    STATES: ['new', 'active', 'spent', 'expired', 'paused'],
    OVER_STATES: ['spent', 'expired'],
    REASONS: REASONS.slice(),
    GATEWAY_REASONS: REASONS.filter((reason) => !CLIENT_ONLY_REASONS.includes(reason)),
    CLIENT_ONLY_REASONS: CLIENT_ONLY_REASONS.slice(),
    HTTP_STATUS_BY_REASON: {
      disabled: 503,
      not_configured: 503,
      invalid_request: 400,
      unsupported_media_type: 415,
      payload_too_large: 413,
      rate_limited: 429,
      busy: 503,
      trial_spent: 402,
      trial_expired: 402,
      trial_paused: 402,
      new_id_limit: 403,
      not_found: 404,
      timeout: 504,
      upstream_rate_limited: 502,
      upstream_auth: 502,
      upstream_billing: 502,
      unavailable_model: 502,
      upstream_rejected: 502,
      upstream_unavailable: 502,
      upstream_error: 502,
      invalid_response: 502,
      server_error: 500,
    },
    REASON_CLASS: {
      over: ['trial_spent', 'trial_expired'],
      month: ['trial_paused'],
      day: ['new_id_limit'],
      cooldown: ['disabled', 'not_configured', 'not_found', 'upstream_auth', 'upstream_billing',
        'unavailable_model', 'unavailable'],
      retry: ['rate_limited', 'busy', 'timeout', 'upstream_rate_limited', 'upstream_unavailable',
        'upstream_error', 'invalid_response', 'server_error', 'network_error'],
      request: ['invalid_request', 'unsupported_media_type', 'payload_too_large', 'upstream_rejected'],
      silent: ['aborted'],
    },
    COOLDOWN_MS: { unavailable: 60 * 60 * 1000 },
    STATUS_KEYS: ['ok', 'state', 'usedUsd', 'limitUsd', 'days', 'startedAt', 'endsAt', 'pausedUntil',
      'chatModel', 'speechModel'],
    REFUSAL_KEYS: ['ok', 'reason', 'httpStatus', 'resetsAt', 'retryAfterMs', 'error'],
    ERROR_KEYS: ['message', 'type', 'code'],
    ERROR_TYPE: 'fsb_trial',
    ERROR_PREFIX: 'fsb_trial:',
    SPEECH_KEYS: ['text', 'language', 'segments'],
    SEGMENT_KEYS: ['no_speech_prob', 'avg_logprob'],
    AUDIO_TYPE: 'audio/wav',
    WAV_HEADER_BYTES: 44,
    WAV_BYTES_PER_SECOND: 32000,
    FORMAT_HEADER: 'X-FSB-Response-Format',
    FORMATS: ['json', 'verbose_json'],
    TEXT_MAX_CHARS: 20000,
    SEGMENTS_MAX: 200,
    STATUS_TIMEOUT_MS: 10000,
  });

  const BASE_URL = SERVER_ORIGIN + CONTRACT.BASE_PATH;
  // What a client that speaks to OpenRouter is pointed at (offscreen/pi-host.js).
  const API_BASE_URL = BASE_URL + '/v1';
  const URLS = deepFreeze({
    chat: BASE_URL + CONTRACT.PATHS.chat,
    speech: BASE_URL + CONTRACT.PATHS.speech,
    status: BASE_URL + CONTRACT.PATHS.status,
  });

  const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

  function isTrialId(value) {
    return typeof value === 'string' && UUID_V4.test(value);
  }

  /** A fresh random trial ID, or null when the platform has no randomUUID. */
  function newTrialId(cryptoApi) {
    const api = cryptoApi || root.crypto;
    try {
      const id = api && typeof api.randomUUID === 'function' ? api.randomUUID() : null;
      return isTrialId(id) ? id.toLowerCase() : null;
    } catch (_error) {
      return null;
    }
  }

  /**
   * The install's trial ID: the stored one, or a new one stored now. `area` is
   * a storage area ({ get, set }, chrome.storage.local in the worker). Null
   * when none could be made or kept. Never throws.
   */
  async function ensureId(area, cryptoApi) {
    try {
      const stored = (await area.get([KEYS.id])) || {};
      if (isTrialId(stored[KEYS.id])) return stored[KEYS.id].toLowerCase();
      const id = newTrialId(cryptoApi);
      if (id === null) return null;
      await area.set({ [KEYS.id]: id });
      return id;
    } catch (_error) {
      return null;
    }
  }

  function isPlainObject(value) {
    return value !== null && typeof value === 'object' && !Array.isArray(value);
  }

  function isAmount(value) {
    return typeof value === 'number' && Number.isFinite(value) && value >= 0;
  }

  function isTime(value) {
    return typeof value === 'string' && Number.isFinite(Date.parse(value));
  }

  function timeOrNull(value) {
    return isTime(value) ? value : null;
  }

  function classOf(reason) {
    for (const [cls, reasons] of Object.entries(CONTRACT.REASON_CLASS)) {
      if (reasons.includes(reason)) return cls;
    }
    return 'retry';
  }

  /**
   * The refusal named in an error's text, or null. A client library that keeps
   * only the message of a refused call still carries ERROR_PREFIX + the reason.
   */
  function reasonIn(text) {
    const source = typeof text === 'string' ? text : '';
    const at = source.indexOf(CONTRACT.ERROR_PREFIX);
    if (at === -1) return null;
    const match = /^[a-z_]{1,40}/.exec(source.slice(at + CONTRACT.ERROR_PREFIX.length));
    return match && CONTRACT.GATEWAY_REASONS.includes(match[0]) ? match[0] : null;
  }

  function nextMonthStart(ms) {
    const d = new Date(ms);
    return Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1);
  }

  function nextUtcMidnight(ms) {
    const d = new Date(ms);
    return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1);
  }

  function refusal(reason, body) {
    const source = isPlainObject(body) ? body : {};
    return {
      ok: false,
      reason,
      resetsAt: timeOrNull(source.resetsAt),
      retryAfterMs: isAmount(source.retryAfterMs) ? source.retryAfterMs : null,
    };
  }

  /** Map the answer of /status to this contract. Anything that is not it is 'unavailable'. */
  function readStatus(status, text) {
    let body = null;
    try {
      body = JSON.parse(text);
    } catch (_error) {
      return refusal('unavailable');
    }
    if (!isPlainObject(body)) return refusal('unavailable');
    if (body.ok === false) {
      return CONTRACT.GATEWAY_REASONS.includes(body.reason) ? refusal(body.reason, body) : refusal('unavailable');
    }
    if (body.ok !== true || status !== 200) return refusal('unavailable');
    const valid = CONTRACT.STATES.includes(body.state)
      && isAmount(body.usedUsd)
      && isAmount(body.limitUsd) && body.limitUsd > 0
      && Number.isSafeInteger(body.days) && body.days > 0
      && (body.startedAt === null || isTime(body.startedAt))
      && (body.endsAt === null || isTime(body.endsAt))
      && (body.pausedUntil === null || isTime(body.pausedUntil));
    if (!valid) return refusal('invalid_response');
    return {
      ok: true,
      state: body.state,
      usedUsd: body.usedUsd,
      limitUsd: body.limitUsd,
      days: body.days,
      startedAt: body.startedAt,
      endsAt: body.endsAt,
      pausedUntil: body.pausedUntil,
    };
  }

  /**
   * How the trial of `trialId` stands (or, without one, what a new trial gets).
   * Its own deadline; an abort from the caller is 'aborted', the deadline is
   * 'timeout', any other fetch failure is 'network_error'. Never throws.
   */
  async function status({ trialId = null, fetchImpl, signal, timeoutMs = CONTRACT.STATUS_TIMEOUT_MS } = {}) {
    const headers = {};
    if (trialId !== null) {
      if (!isTrialId(trialId)) return refusal('invalid_request');
      headers[CONTRACT.ID_HEADER] = CONTRACT.ID_SCHEME + ' ' + trialId;
    }
    const doFetch = typeof fetchImpl === 'function' ? fetchImpl : root.fetch;
    if (typeof doFetch !== 'function') return refusal('network_error');
    if (signal && signal.aborted) return refusal('aborted');
    const controller = typeof root.AbortController === 'function' ? new root.AbortController() : null;
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      if (controller) controller.abort();
    }, timeoutMs);
    const onAbort = () => { if (controller) controller.abort(); };
    if (signal && typeof signal.addEventListener === 'function') signal.addEventListener('abort', onAbort);
    try {
      const options = { method: 'GET', headers, credentials: 'omit', cache: 'no-store', redirect: 'error' };
      if (controller) options.signal = controller.signal;
      const res = await doFetch(URLS.status, options);
      const text = await res.text();
      return readStatus(res.status, text);
    } catch (_error) {
      if (signal && signal.aborted) return refusal('aborted');
      return refusal(timedOut ? 'timeout' : 'network_error');
    } finally {
      clearTimeout(timer);
      if (signal && typeof signal.removeEventListener === 'function') signal.removeEventListener('abort', onAbort);
    }
  }

  // ---------------------------------------------------------------------------
  // The stored state
  // ---------------------------------------------------------------------------

  const EMPTY_STATE = deepFreeze({
    state: null,           // the last state the server said, or null before it said any
    usedUsd: 0,
    limitUsd: null,        // null until the server has said: CONTRACT.DEFAULT_LIMIT_USD
    days: null,            // null until the server has said: CONTRACT.DEFAULT_DAYS
    startedAt: null,
    endsAt: null,
    checkedAt: null,       // when the server last answered, in ms
    blockedUntil: null,    // no trial before this time, in ms
    blockedReason: null,
  });

  /** A clean copy of a stored state; anything malformed falls back to EMPTY_STATE's value. */
  function normalizeState(raw) {
    const source = isPlainObject(raw) ? raw : {};
    const state = Object.assign({}, EMPTY_STATE);
    if (CONTRACT.STATES.includes(source.state)) state.state = source.state;
    if (isAmount(source.usedUsd)) state.usedUsd = source.usedUsd;
    if (isAmount(source.limitUsd) && source.limitUsd > 0) state.limitUsd = source.limitUsd;
    if (Number.isSafeInteger(source.days) && source.days > 0) state.days = source.days;
    if (isTime(source.startedAt)) state.startedAt = source.startedAt;
    if (isTime(source.endsAt)) state.endsAt = source.endsAt;
    if (isAmount(source.checkedAt)) state.checkedAt = source.checkedAt;
    if (isAmount(source.blockedUntil) && CONTRACT.REASONS.includes(source.blockedReason)) {
      state.blockedUntil = source.blockedUntil;
      state.blockedReason = source.blockedReason;
    }
    return state;
  }

  function block(state, until, reason) {
    state.blockedUntil = until;
    state.blockedReason = reason;
    return state;
  }

  function unblock(state, classes) {
    if (state.blockedReason !== null && classes.includes(classOf(state.blockedReason))) {
      state.blockedUntil = null;
      state.blockedReason = null;
    }
    return state;
  }

  /**
   * Fold a refusal into the state: of a status call, a task or a recording.
   * A trial that is over stays over; a pause, a full day and an unavailable
   * service hold the trial back for a while; anything else changes nothing.
   */
  function applyRefusal(rawState, reason, resetsAt, nowMs) {
    const state = normalizeState(rawState);
    const known = CONTRACT.REASONS.includes(reason) ? reason : 'unavailable';
    const cls = classOf(known);
    const resets = isTime(resetsAt) ? Date.parse(resetsAt) : null;
    if (cls === 'over') {
      state.state = known === 'trial_expired' ? 'expired' : 'spent';
      unblock(state, ['month', 'day', 'cooldown']);
    } else if (cls === 'month') {
      block(state, resets !== null && resets > nowMs ? resets : nextMonthStart(nowMs), known);
    } else if (cls === 'day') {
      block(state, resets !== null && resets > nowMs ? resets : nextUtcMidnight(nowMs), known);
    } else if (cls === 'cooldown') {
      block(state, nowMs + CONTRACT.COOLDOWN_MS.unavailable, known);
    }
    return state;
  }

  /** Fold the answer of status() into the state. */
  function applyStatus(rawState, reply, nowMs) {
    if (!isPlainObject(reply) || reply.ok !== true) {
      const failed = isPlainObject(reply) ? reply : {};
      return applyRefusal(rawState, failed.reason, failed.resetsAt, nowMs);
    }
    const state = normalizeState(rawState);
    state.state = reply.state;
    state.usedUsd = reply.usedUsd;
    state.limitUsd = reply.limitUsd;
    state.days = reply.days;
    state.startedAt = reply.startedAt;
    state.endsAt = reply.endsAt;
    state.checkedAt = nowMs;
    // The server answered, so it is there; and it knows best whether trials are paused.
    unblock(state, ['cooldown', 'month']);
    if (reply.state === 'paused') {
      const until = isTime(reply.pausedUntil) ? Date.parse(reply.pausedUntil) : null;
      block(state, until !== null && until > nowMs ? until : nextMonthStart(nowMs), 'trial_paused');
    }
    return state;
  }

  // The sliver added before the cut undoes the rounding of binary fractions: with
  // 0.34 of 1 used, the sum gives 65.99999999999999 percent.
  function leftPercent(usedUsd, limitUsd) {
    if (!(limitUsd > 0)) return 0;
    return Math.min(100, Math.max(1, Math.floor((limitUsd - usedUsd) / limitUsd * 100 + 1e-6)));
  }

  /**
   * How the trial stands at `nowMs`, for the panel, the bar and the mic.
   *   phase: 'new' | 'active' | 'over' | 'paused' | 'limit' | 'unavailable'
   *   usable: whether the next call may go to the trial
   *   over: whether the trial has ended for good (a key of one's own is needed)
   *   reason: the refusal behind a phase that is not usable, else null
   *   usedUsd, limitUsd, leftUsd, days
   *   leftPercent: the whole percent of the trial that is left, and the only
   *     figure of its use that people see (decision 0071). Rounded down, but not
   *     to 0 while the trial can still be used
   *   daysLeft: whole days left, counted up, or null before the first call
   *   endsAt, until: times in ms, or null (until: when a pause, a full day or
   *     an unavailable service ends)
   */
  function view(rawState, nowMs) {
    const state = normalizeState(rawState);
    const limitUsd = state.limitUsd === null ? CONTRACT.DEFAULT_LIMIT_USD : state.limitUsd;
    const days = state.days === null ? CONTRACT.DEFAULT_DAYS : state.days;
    const endsAt = state.endsAt === null ? null : Date.parse(state.endsAt);
    const out = {
      phase: state.state === 'active' ? 'active' : 'new',
      usable: true,
      over: false,
      reason: null,
      usedUsd: state.usedUsd,
      limitUsd,
      leftUsd: Math.max(0, limitUsd - state.usedUsd),
      leftPercent: leftPercent(state.usedUsd, limitUsd),
      days,
      daysLeft: endsAt === null ? null : Math.max(0, Math.ceil((endsAt - nowMs) / ONE_DAY_MS)),
      endsAt,
      until: null,
    };
    const expired = state.state === 'expired' || (endsAt !== null && nowMs >= endsAt);
    const spent = state.state === 'spent' || (state.state !== null && state.usedUsd >= limitUsd);
    if (expired || spent) {
      return Object.assign(out, { phase: 'over', usable: false, over: true, leftPercent: 0, reason: expired ? 'trial_expired' : 'trial_spent' });
    }
    if (state.blockedUntil !== null && state.blockedUntil > nowMs) {
      const cls = classOf(state.blockedReason);
      const phase = cls === 'month' ? 'paused' : cls === 'day' ? 'limit' : 'unavailable';
      return Object.assign(out, { phase, usable: false, reason: state.blockedReason, until: state.blockedUntil });
    }
    return out;
  }

  /** Whether the next call may go to the trial. */
  function usable(rawState, nowMs) {
    return view(rawState, nowMs).usable;
  }

  /** Picking the trial again clears an unavailable service, never a pause, a full day or an end. */
  function clearCooldown(rawState) {
    return unblock(normalizeState(rawState), ['cooldown']);
  }

  const api = Object.freeze({
    CONTRACT,
    SERVER_ORIGIN,
    PROVIDER,
    KEYS,
    BASE_URL,
    API_BASE_URL,
    URLS,
    EMPTY_STATE,
    isTrialId,
    newTrialId,
    ensureId,
    classOf,
    reasonIn,
    status,
    normalizeState,
    applyStatus,
    applyRefusal,
    view,
    usable,
    clearCooldown,
  });

  root.FsbTrial = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
