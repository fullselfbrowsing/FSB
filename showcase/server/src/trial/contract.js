'use strict';

/**
 * The frozen wire contract of the FSB free trial (/api/trial).
 *
 * The trial lets an install without an API key of its own run tasks and voice
 * input on FSB's account at OpenRouter: one chat model and one speech model,
 * for one amount of use. It has no time limit.
 *
 * One plain, deeply frozen data object holds every name and bound the server
 * and the extension share: the paths, the refusal reasons and their HTTP
 * statuses, how the extension treats each reason, the trial's states, the
 * reply key sets and the audio format. Everything is JSON-comparable (no Set,
 * no RegExp), so a parity test can deep-compare it.
 *
 * MIRROR: extension/utils/fsb-trial.js holds a hand-mirrored copy, because the
 * server image cannot load extension/ files. tests/fsb-trial.test.js
 * deep-compares the two, so both copies must change in the same commit.
 */

function deepFreeze(value) {
  if (value !== null && typeof value === 'object' && !Object.isFrozen(value)) {
    for (const key of Object.keys(value)) deepFreeze(value[key]);
    Object.freeze(value);
  }
  return value;
}

// The closed refusal enum. Order is part of the contract.
const REASONS = [
  // Gateway policy
  'disabled',
  'not_configured',
  'invalid_request',
  'unsupported_media_type',
  'payload_too_large',
  'rate_limited',
  'busy',
  'trial_spent',
  'trial_paused',
  'new_id_limit',
  'not_found',
  // Upstream-derived
  'timeout',
  'upstream_rate_limited',
  'upstream_auth',
  'upstream_billing',
  'unavailable_model',
  'upstream_rejected',
  'upstream_unavailable',
  'upstream_error',
  'invalid_response',
  // The router's own error handler
  'server_error',
  // Client-only: the request never reached the route, was cancelled, or got
  // something that is not this contract (no route deployed yet, an HTML page).
  'network_error',
  'aborted',
  'unavailable',
];

const CLIENT_ONLY_REASONS = ['network_error', 'aborted', 'unavailable'];

const CONTRACT = deepFreeze({
  SCHEMA_VERSION: 1,

  BASE_PATH: '/api/trial',
  // chat and speech have the shape of OpenRouter's own endpoints under /v1, so
  // a client that speaks to OpenRouter can be pointed at BASE_PATH + '/v1'.
  PATHS: { chat: '/v1/chat/completions', speech: '/v1/audio/transcriptions', status: '/status' },

  // The trial ID is a random v4 UUID the extension mints for the trial only.
  // It travels as the bearer credential, never in a URL, and the server stores
  // only a hash of it.
  ID_HEADER: 'Authorization',
  ID_SCHEME: 'Bearer',

  // What the trial serves. The server's own config names the models it really
  // calls; these are the ones the extension shows before it has asked.
  CHAT_MODEL: 'deepseek/deepseek-v4.1-flash-1214',
  SPEECH_MODEL: 'openai/whisper-large-v3-turbo',

  // Used until the server has said otherwise.
  DEFAULT_LIMIT_USD: 1,

  // new:     no call has been admitted for this ID yet
  // active:  running
  // spent:   the allowance is used up
  // paused:  every trial waits until pausedUntil: the next UTC month (FSB's
  //          monthly ceiling) or the next UTC day (its daily one)
  STATES: ['new', 'active', 'spent', 'paused'],
  OVER_STATES: ['spent'],

  REASONS: REASONS.slice(),
  GATEWAY_REASONS: REASONS.filter((reason) => !CLIENT_ONLY_REASONS.includes(reason)),
  CLIENT_ONLY_REASONS: CLIENT_ONLY_REASONS.slice(),

  // Exactly the gateway reasons. The two trial reasons are 402 and the
  // new-ID limit is 403, so a client library that retries 429 and 5xx by
  // itself does not ask again for an answer that will not change.
  HTTP_STATUS_BY_REASON: {
    disabled: 503,
    not_configured: 503,
    invalid_request: 400,
    unsupported_media_type: 415,
    payload_too_large: 413,
    rate_limited: 429,
    busy: 503,
    trial_spent: 402,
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

  // How the extension treats each reason. Every reason is in exactly one class.
  //   over:      the trial has ended for good; the user needs a key of their own
  //   month:     no trial until resetsAt (the next UTC month, or the next UTC
  //              midnight for a pause that ends with the day)
  //   day:       no trial until resetsAt (the next UTC midnight)
  //   cooldown:  no trial for COOLDOWN_MS.unavailable
  //   retry:     the trial again on the next call
  //   request:   as retry; this one request was not acceptable
  //   silent:    nothing to show (the caller cancelled)
  REASON_CLASS: {
    over: ['trial_spent'],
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

  // Reply key sets, in order. days and endsAt say nothing: a trial has no time
  // limit. They stay for extension 1.1.0, released while it had one, which
  // refuses an answer without them (RELEASED_DAYS in src/routes/trial.js).
  STATUS_KEYS: ['ok', 'state', 'usedUsd', 'limitUsd', 'days', 'startedAt', 'endsAt', 'pausedUntil',
    'chatModel', 'speechModel'],
  // A refusal on any path. `error` is the envelope OpenAI-style clients read;
  // its message starts with ERROR_PREFIX + the reason, so a client that only
  // keeps the message can still tell which refusal it was.
  REFUSAL_KEYS: ['ok', 'reason', 'httpStatus', 'resetsAt', 'retryAfterMs', 'error'],
  ERROR_KEYS: ['message', 'type', 'code'],
  ERROR_TYPE: 'fsb_trial',
  ERROR_PREFIX: 'fsb_trial:',
  // What a transcription answers. language and segments come only with the
  // long format; a segment carries the two scores and nothing else.
  SPEECH_KEYS: ['text', 'language', 'segments'],
  SEGMENT_KEYS: ['no_speech_prob', 'avg_logprob'],

  // Speech goes up as one 16-bit mono WAV file in the request body.
  AUDIO_TYPE: 'audio/wav',
  WAV_HEADER_BYTES: 44,
  WAV_BYTES_PER_SECOND: 32000,
  // 'json' is the transcript alone; 'verbose_json' adds language and segments.
  FORMAT_HEADER: 'X-FSB-Response-Format',
  FORMATS: ['json', 'verbose_json'],
  TEXT_MAX_CHARS: 20000,
  SEGMENTS_MAX: 200,

  STATUS_TIMEOUT_MS: 10000,
});

module.exports = { CONTRACT, REASONS, CLIENT_ONLY_REASONS, deepFreeze };
