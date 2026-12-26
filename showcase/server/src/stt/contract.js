'use strict';

/**
 * The frozen wire contract of the hosted transcription route (/api/stt).
 *
 * One plain, deeply frozen data object holds every name and bound the server
 * and the extension share: the refusal reasons and their HTTP statuses, how
 * the extension treats each reason, the audio types, the voice ID header, the
 * reply key sets and the timing bounds. Everything is JSON-comparable (no Set,
 * no RegExp), so a parity test can deep-compare it.
 *
 * MIRROR: extension/utils/fsb-transcription.js holds a hand-mirrored copy,
 * because the server image cannot load extension/ files.
 * tests/fsb-transcription.test.js deep-compares the two, so both copies must
 * change in the same commit.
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
  'quota_exhausted',
  'spend_cap_reached',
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

  BASE_PATH: '/api/stt',
  PATHS: { transcribe: '/transcribe', quota: '/quota' },

  // A random v4 UUID the extension mints for transcription only. It is sent in
  // this header, never in a URL, and the server stores only a hash of it.
  VOICE_ID_HEADER: 'X-FSB-Voice-Id',

  // Request Content-Type to the upstream input_audio format.
  AUDIO_TYPES: { 'audio/webm': 'webm', 'audio/ogg': 'ogg', 'audio/mp4': 'mp4' },

  REASONS: REASONS.slice(),
  GATEWAY_REASONS: REASONS.filter((reason) => !CLIENT_ONLY_REASONS.includes(reason)),
  CLIENT_ONLY_REASONS: CLIENT_ONLY_REASONS.slice(),

  // Exactly the gateway reasons. The client reads the reason from the body
  // first and falls back to the status only when the body is not this contract.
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

  // How the extension treats each reason. Every reason is in exactly one class.
  //   month:     the browser's own recognition until resetsAt
  //   day:       the browser's own recognition until the next UTC midnight
  //   cooldown:  the browser's own recognition for COOLDOWN_MS.unavailable
  //   retry:     FSB again on the next press; FAILURES_BEFORE_COOLDOWN in a
  //              row start a COOLDOWN_MS.failures cool-down
  //   recording: as retry, with a message about the recording itself
  //   silent:    nothing to show (the person cancelled)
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

  // Reply key sets, in order.
  OK_KEYS: ['ok', 'text', 'secondsUsed', 'secondsLeft', 'secondsPerMonth', 'resetsAt', 'maxClipSeconds'],
  QUOTA_KEYS: ['ok', 'secondsLeft', 'secondsPerMonth', 'resetsAt', 'maxClipSeconds'],
  REFUSAL_KEYS: ['ok', 'reason', 'httpStatus', 'resetsAt', 'retryAfterMs'],

  // The client records at METER_BYTES_PER_SECOND * 8 bits per second. When the
  // upstream reports no duration, the server meters bytes / this value.
  METER_BYTES_PER_SECOND: 4000,
  // The client starts an FSB recording only with at least this many seconds
  // left, and drops clips shorter than MIN_CLIP_MS without uploading them.
  MIN_SECONDS_TO_RECORD: 5,
  MIN_CLIP_MS: 600,
  TEXT_MAX_CHARS: 20000,

  // The client gives up after CLIENT_TIMEOUT_MS. The server's upstream deadline
  // stays at least 5 s under it (config.js LIMITS.upstreamTimeoutMsMax), so an
  // answer the server waits for and meters still reaches the client.
  CLIENT_TIMEOUT_MS: 60000,
  QUOTA_TIMEOUT_MS: 10000,
});

module.exports = { CONTRACT, REASONS, CLIENT_ONLY_REASONS, deepFreeze };
