/**
 * FSB transcription: the client for the FSB server's hosted voice
 * transcription (/api/stt), for the side panel's mic and the control panel's
 * allowance line.
 *
 * The side panel records a short clip and posts it here; the server forwards
 * it to OpenRouter's Whisper endpoint, meters a free monthly allowance per
 * random voice ID, and keeps neither audio nor text. When the allowance is
 * used up or the server says no, the mic falls back to the browser's own
 * speech recognition. This module decides which, from a small stored state.
 *
 * Pure: no chrome.* calls, no storage writes, no logging. speech-to-text.js
 * stores the voice ID (fsbVoiceId) and the state (fsbVoiceState).
 *
 * MIRROR: CONTRACT is a hand-mirrored copy of showcase/server/src/stt/contract.js.
 * tests/fsb-transcription.test.js deep-compares the two, so both copies must
 * change in the same commit.
 *
 * One global: FsbTranscription (also module.exports for tests).
 */
(function initFsbTranscription(root) {
  'use strict';

  const SERVER_ORIGIN = 'https://full-selfbrowsing.com';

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
    'quota_exhausted',
    'spend_cap_reached',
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
    BASE_PATH: '/api/stt',
    PATHS: { transcribe: '/transcribe', quota: '/quota' },
    VOICE_ID_HEADER: 'X-FSB-Voice-Id',
    AUDIO_TYPES: { 'audio/webm': 'webm', 'audio/ogg': 'ogg', 'audio/mp4': 'mp4' },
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
      quota_exhausted: 429,
      spend_cap_reached: 503,
      new_id_limit: 429,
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
      month: ['quota_exhausted', 'spend_cap_reached'],
      day: ['new_id_limit'],
      cooldown: ['disabled', 'not_configured', 'not_found', 'upstream_auth', 'upstream_billing',
        'unavailable_model', 'unavailable'],
      retry: ['rate_limited', 'busy', 'timeout', 'upstream_rate_limited', 'upstream_unavailable',
        'upstream_error', 'invalid_response', 'server_error', 'network_error'],
      recording: ['invalid_request', 'unsupported_media_type', 'payload_too_large', 'upstream_rejected'],
      silent: ['aborted'],
    },
    COOLDOWN_MS: { unavailable: 6 * 60 * 60 * 1000, failures: 15 * 60 * 1000 },
    FAILURES_BEFORE_COOLDOWN: 3,
    OK_KEYS: ['ok', 'text', 'secondsUsed', 'secondsLeft', 'secondsPerMonth', 'resetsAt', 'maxClipSeconds'],
    QUOTA_KEYS: ['ok', 'secondsLeft', 'secondsPerMonth', 'resetsAt', 'maxClipSeconds'],
    REFUSAL_KEYS: ['ok', 'reason', 'httpStatus', 'resetsAt', 'retryAfterMs'],
    METER_BYTES_PER_SECOND: 4000,
    MIN_SECONDS_TO_RECORD: 5,
    MIN_CLIP_MS: 600,
    TEXT_MAX_CHARS: 20000,
    CLIENT_TIMEOUT_MS: 60000,
    QUOTA_TIMEOUT_MS: 10000,
  });

  // The recorder's bit rate. The server meters bytes at METER_BYTES_PER_SECOND
  // when the provider reports no duration, so the two stay tied.
  const RECORDING_BITS_PER_SECOND = CONTRACT.METER_BYTES_PER_SECOND * 8;
  // Used until the server has said otherwise.
  const DEFAULT_MAX_CLIP_SECONDS = 120;

  // What the side panel shows, as codes; sidepanel.js holds the words.
  const NOTICES = deepFreeze({
    firstUse: 'first_use',
    usedUp: 'used_up',
    paused: 'paused',
    networkLimit: 'network_limit',
    unavailable: 'unavailable',
  });
  // Short errors on the mic itself; speech-to-text.js holds the words.
  const ERRORS = deepFreeze({ busy: 'busy', rateLimited: 'rate_limited', failed: 'failed', unreadable: 'unreadable' });

  const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

  function isVoiceId(value) {
    return typeof value === 'string' && UUID_V4.test(value);
  }

  /** A fresh random voice ID, or null when the platform has no randomUUID. */
  function newVoiceId(cryptoApi) {
    const api = cryptoApi || root.crypto;
    try {
      const id = api && typeof api.randomUUID === 'function' ? api.randomUUID() : null;
      return isVoiceId(id) ? id.toLowerCase() : null;
    } catch (_error) {
      return null;
    }
  }

  function isPlainObject(value) {
    return value !== null && typeof value === 'object' && !Array.isArray(value);
  }

  function isCount(value) {
    return typeof value === 'number' && Number.isFinite(value) && value >= 0;
  }

  function isTime(value) {
    return typeof value === 'string' && Number.isFinite(Date.parse(value));
  }

  function classOf(reason) {
    for (const [cls, reasons] of Object.entries(CONTRACT.REASON_CLASS)) {
      if (reasons.includes(reason)) return cls;
    }
    return 'retry';
  }

  function monthKey(ms) {
    return new Date(ms).toISOString().slice(0, 7);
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
      resetsAt: isTime(source.resetsAt) ? source.resetsAt : null,
      retryAfterMs: isCount(source.retryAfterMs) ? source.retryAfterMs : null,
    };
  }

  /** Map a fetch outcome to this contract. Anything that is not it is 'unavailable'. */
  function readReply(status, text, okKeys) {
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
    for (const key of okKeys) {
      if (!Object.prototype.hasOwnProperty.call(body, key)) return refusal('invalid_response');
    }
    const quotaOk = (body.secondsLeft === null || isCount(body.secondsLeft))
      && isCount(body.secondsPerMonth) && body.secondsPerMonth > 0
      && isTime(body.resetsAt)
      && Number.isSafeInteger(body.maxClipSeconds) && body.maxClipSeconds > 0;
    if (!quotaOk) return refusal('invalid_response');
    const reply = {
      ok: true,
      secondsLeft: body.secondsLeft,
      secondsPerMonth: body.secondsPerMonth,
      resetsAt: body.resetsAt,
      maxClipSeconds: body.maxClipSeconds,
    };
    if (okKeys === CONTRACT.OK_KEYS) {
      if (typeof body.text !== 'string' || body.text.length > CONTRACT.TEXT_MAX_CHARS) return refusal('invalid_response');
      if (!isCount(body.secondsUsed) || body.secondsLeft === null) return refusal('invalid_response');
      reply.text = body.text;
      reply.secondsUsed = body.secondsUsed;
    }
    return reply;
  }

  /**
   * One request with its own deadline. An abort from the caller is 'aborted',
   * the deadline is 'timeout', any other fetch failure is 'network_error'.
   * Never throws.
   */
  async function request(url, init, { fetchImpl, signal, timeoutMs, okKeys }) {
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
      const options = Object.assign({}, init, {
        credentials: 'omit',
        cache: 'no-store',
        redirect: 'error',
      });
      if (controller) options.signal = controller.signal;
      const res = await doFetch(url, options);
      const text = await res.text();
      return readReply(res.status, text, okKeys);
    } catch (_error) {
      if (signal && signal.aborted) return refusal('aborted');
      return refusal(timedOut ? 'timeout' : 'network_error');
    } finally {
      clearTimeout(timer);
      if (signal && typeof signal.removeEventListener === 'function') signal.removeEventListener('abort', onAbort);
    }
  }

  /** The allowance for a voice ID (or, without one, just the monthly amount). */
  function quota({ voiceId = null, fetchImpl, signal, timeoutMs = CONTRACT.QUOTA_TIMEOUT_MS } = {}) {
    const headers = {};
    if (voiceId !== null) {
      if (!isVoiceId(voiceId)) return Promise.resolve(refusal('invalid_request'));
      headers[CONTRACT.VOICE_ID_HEADER] = voiceId;
    }
    return request(SERVER_ORIGIN + CONTRACT.BASE_PATH + CONTRACT.PATHS.quota, { method: 'GET', headers },
      { fetchImpl, signal, timeoutMs, okKeys: CONTRACT.QUOTA_KEYS });
  }

  /** Send one recording. `audio` is a Blob whose type is one of CONTRACT.AUDIO_TYPES. */
  function transcribe({ voiceId, audio, fetchImpl, signal, timeoutMs = CONTRACT.CLIENT_TIMEOUT_MS } = {}) {
    if (!isVoiceId(voiceId)) return Promise.resolve(refusal('invalid_request'));
    const type = audio && typeof audio.type === 'string' ? audio.type : '';
    const base = type.split(';')[0].trim().toLowerCase();
    if (!Object.prototype.hasOwnProperty.call(CONTRACT.AUDIO_TYPES, base)) {
      return Promise.resolve(refusal('unsupported_media_type'));
    }
    if (!audio || !(audio.size > 0)) return Promise.resolve(refusal('invalid_request'));
    return request(SERVER_ORIGIN + CONTRACT.BASE_PATH + CONTRACT.PATHS.transcribe, {
      method: 'POST',
      headers: { 'Content-Type': type, [CONTRACT.VOICE_ID_HEADER]: voiceId },
      body: audio,
    }, { fetchImpl, signal, timeoutMs, okKeys: CONTRACT.OK_KEYS });
  }

  // ---------------------------------------------------------------------------
  // The stored state and the routing decision
  // ---------------------------------------------------------------------------

  const EMPTY_STATE = deepFreeze({
    month: null,
    secondsLeft: null,
    secondsPerMonth: null,
    maxClipSeconds: null,
    resetsAt: null,
    blockedUntil: null,
    blockedReason: null,
    failures: 0,
    noticeShown: false,
  });

  /** A clean copy of a stored state; anything malformed falls back to EMPTY_STATE's value. */
  function normalizeState(raw) {
    const source = isPlainObject(raw) ? raw : {};
    const state = Object.assign({}, EMPTY_STATE);
    if (typeof source.month === 'string' && /^\d{4}-\d{2}$/.test(source.month)) state.month = source.month;
    if (isCount(source.secondsLeft)) state.secondsLeft = source.secondsLeft;
    if (isCount(source.secondsPerMonth) && source.secondsPerMonth > 0) state.secondsPerMonth = source.secondsPerMonth;
    if (Number.isSafeInteger(source.maxClipSeconds) && source.maxClipSeconds > 0) state.maxClipSeconds = source.maxClipSeconds;
    if (isTime(source.resetsAt)) state.resetsAt = source.resetsAt;
    if (isCount(source.blockedUntil)) state.blockedUntil = source.blockedUntil;
    if (typeof source.blockedReason === 'string' && (CONTRACT.REASONS.includes(source.blockedReason) || source.blockedReason === 'failures')) {
      state.blockedReason = source.blockedReason;
    }
    if (Number.isSafeInteger(source.failures) && source.failures > 0) state.failures = source.failures;
    if (source.noticeShown === true) state.noticeShown = true;
    return state;
  }

  /**
   * Which recognizer the next mic press uses: 'fsb' or 'browser'.
   * { engine, reason, maxSeconds } -- maxSeconds is the auto-stop for an FSB
   * recording: the clip cap or the seconds left, whichever is smaller.
   */
  function route(rawState, nowMs) {
    const state = normalizeState(rawState);
    if (state.blockedUntil !== null && state.blockedUntil > nowMs) {
      return { engine: 'browser', reason: state.blockedReason || 'blocked', maxSeconds: 0 };
    }
    const clip = state.maxClipSeconds || DEFAULT_MAX_CLIP_SECONDS;
    const sameMonth = state.month === monthKey(nowMs);
    if (sameMonth && state.secondsLeft !== null) {
      if (state.secondsLeft < CONTRACT.MIN_SECONDS_TO_RECORD) {
        return { engine: 'browser', reason: 'quota_exhausted', maxSeconds: 0 };
      }
      return { engine: 'fsb', reason: null, maxSeconds: Math.max(1, Math.min(clip, Math.floor(state.secondsLeft))) };
    }
    return { engine: 'fsb', reason: null, maxSeconds: clip };
  }

  /** The first-use notice is due once, before the first FSB recording. */
  function noticeDue(rawState) {
    return normalizeState(rawState).noticeShown !== true;
  }

  function withNoticeShown(rawState) {
    return Object.assign(normalizeState(rawState), { noticeShown: true });
  }

  /** Picking a mode again clears cool-downs and the failure count, never a month or day block. */
  function clearCooldown(rawState) {
    const state = normalizeState(rawState);
    const cls = state.blockedReason === 'failures' ? 'cooldown' : classOf(state.blockedReason);
    if (state.blockedReason !== null && cls === 'cooldown') {
      state.blockedUntil = null;
      state.blockedReason = null;
    }
    state.failures = 0;
    return state;
  }

  function block(state, until, reason) {
    state.blockedUntil = until;
    state.blockedReason = reason;
    state.failures = 0;
    return state;
  }

  /**
   * Fold one reply into the state.
   * Returns { state, notice, error }: notice is a NOTICES code for the side
   * panel (or null), error an ERRORS code for the mic (or null).
   */
  function apply(rawState, result, nowMs) {
    const state = normalizeState(rawState);
    const reply = isPlainObject(result) ? result : refusal('unavailable');

    if (reply.ok === true) {
      state.month = monthKey(nowMs);
      if (reply.secondsLeft !== null && isCount(reply.secondsLeft)) state.secondsLeft = reply.secondsLeft;
      state.secondsPerMonth = reply.secondsPerMonth;
      state.maxClipSeconds = reply.maxClipSeconds;
      state.resetsAt = reply.resetsAt;
      state.failures = 0;
      if (state.blockedReason !== null && state.blockedUntil !== null && state.blockedUntil <= nowMs) {
        state.blockedUntil = null;
        state.blockedReason = null;
      }
      if (state.secondsLeft !== null && state.secondsLeft < CONTRACT.MIN_SECONDS_TO_RECORD) {
        const until = isTime(reply.resetsAt) ? Date.parse(reply.resetsAt) : nextMonthStart(nowMs);
        block(state, until, 'quota_exhausted');
        return { state, notice: NOTICES.usedUp, error: null };
      }
      return { state, notice: null, error: null };
    }

    const reason = CONTRACT.REASONS.includes(reply.reason) ? reply.reason : 'unavailable';
    const cls = classOf(reason);
    const resetsAt = isTime(reply.resetsAt) ? Date.parse(reply.resetsAt) : null;

    if (cls === 'silent') return { state, notice: null, error: null };
    if (cls === 'month') {
      const until = resetsAt !== null && resetsAt > nowMs ? resetsAt : nextMonthStart(nowMs);
      block(state, until, reason);
      if (reason === 'quota_exhausted') {
        state.month = monthKey(nowMs);
        state.secondsLeft = 0;
      }
      return { state, notice: reason === 'quota_exhausted' ? NOTICES.usedUp : NOTICES.paused, error: null };
    }
    if (cls === 'day') {
      const until = resetsAt !== null && resetsAt > nowMs ? resetsAt : nextUtcMidnight(nowMs);
      block(state, until, reason);
      return { state, notice: NOTICES.networkLimit, error: null };
    }
    if (cls === 'cooldown') {
      block(state, nowMs + CONTRACT.COOLDOWN_MS.unavailable, reason);
      return { state, notice: NOTICES.unavailable, error: null };
    }

    // retry and recording: count toward a short cool-down.
    state.failures += 1;
    if (state.failures >= CONTRACT.FAILURES_BEFORE_COOLDOWN) {
      block(state, nowMs + CONTRACT.COOLDOWN_MS.failures, 'failures');
      return { state, notice: NOTICES.unavailable, error: null };
    }
    let error = ERRORS.failed;
    if (cls === 'recording') error = ERRORS.unreadable;
    else if (reason === 'busy') error = ERRORS.busy;
    else if (reason === 'rate_limited' || reason === 'upstream_rate_limited') error = ERRORS.rateLimited;
    return { state, notice: null, error };
  }

  const api = Object.freeze({
    CONTRACT,
    SERVER_ORIGIN,
    RECORDING_BITS_PER_SECOND,
    DEFAULT_MAX_CLIP_SECONDS,
    NOTICES,
    ERRORS,
    EMPTY_STATE,
    isVoiceId,
    newVoiceId,
    quota,
    transcribe,
    classOf,
    normalizeState,
    route,
    noticeDue,
    withNoticeShown,
    clearCooldown,
    apply,
  });

  root.FsbTranscription = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
