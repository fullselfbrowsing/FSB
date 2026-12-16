'use strict';

/**
 * The single upstream attempt of the hosted transcription route.
 *
 * callTranscription sends one recording to OpenRouter's transcription endpoint
 * (or a loopback fake in tests) and never rejects: every outcome is either
 *   { ok: true, text, seconds, cost, upstreamStatus, upstreamLatencyMs } or
 *   { ok: false, reason, upstreamStatus, upstreamLatencyMs },
 * where reason is a gateway reason from src/stt/contract.js.
 *
 * - One POST, no retry, redirect: 'error', and only the Authorization,
 *   Content-Type and Accept headers.
 * - The body is JSON: { model, input_audio: { data: <base64>, format } }, plus
 *   provider: { sort: 'price', zdr: true } when config.providerRouting is on.
 * - A deadline (config.upstreamTimeoutMs) aborts the request.
 * - OpenRouter can report a failure as HTTP 200 with an `error` object; any
 *   error envelope is a failure, classified by its numeric code.
 * - The transcript must be a string of at most TEXT_MAX_CHARS that never
 *   contains the key; usage seconds and cost are kept only when they are
 *   plausible numbers, else null (the router then estimates).
 * - Error bodies are read as a bounded slice for classification only and
 *   never returned, logged or stored.
 */

const { CONTRACT } = require('./contract');
const { readBounded, isUnknownModelMessage } = require('../jev/upstream');

const ERROR_SLICE_BYTES = 4096;
const MAX_OK_BODY_BYTES = 256 * 1024;
const MAX_REPORTED_SECONDS = 24 * 60 * 60;
const MAX_REPORTED_COST_USD = 10;
const DEADLINE = Symbol('deadline');

function isPlainObject(value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function hasOwn(value, key) {
  return Object.prototype.hasOwnProperty.call(value, key);
}

function readClock(now) {
  try {
    const value = typeof now === 'function' ? now() : Date.now();
    return typeof value === 'number' && Number.isFinite(value) ? value : null;
  } catch (_ignored) {
    return null;
  }
}

function discardBody(res) {
  try {
    const stream = res && res.body;
    if (stream && typeof stream.cancel === 'function') {
      const pending = stream.cancel();
      if (pending && typeof pending.catch === 'function') pending.catch(() => {});
    }
  } catch (_ignored) {
    // Socket cleanup only.
  }
}

function hasUsableConfig(config) {
  return config !== null && typeof config === 'object'
    && config.status === 'ok'
    && typeof config.upstreamUrl === 'string'
    && typeof config.model === 'string'
    && typeof config.apiKey === 'string'
    && config.apiKey.length > 0
    && Number.isSafeInteger(config.upstreamTimeoutMs)
    && config.upstreamTimeoutMs > 0;
}

/**
 * Map an upstream HTTP status (or an error envelope's code) and a bounded
 * message slice to a gateway reason.
 */
function classifyStatus(status, text) {
  const message = typeof text === 'string' ? text : '';
  if (status === 400) return isUnknownModelMessage(message) ? 'unavailable_model' : 'upstream_rejected';
  if (status === 401) return 'upstream_auth';
  if (status === 402) return 'upstream_billing';
  // OpenRouter answers 403 when a key's credit limit is spent: the second stop
  // behind the server's own ceiling. Any other 403 is an auth problem.
  if (status === 403) return /\blimit\b|\bcredits?\b/i.test(message) ? 'spend_cap_reached' : 'upstream_auth';
  if (status === 404) return 'unavailable_model';
  if (status === 408) return 'timeout';
  if (status === 429) return 'upstream_rate_limited';
  if (status >= 500 && status <= 599) return 'upstream_unavailable';
  if (status >= 400 && status <= 499) return 'upstream_rejected';
  return 'upstream_error';
}

function plausible(value, max) {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= max ? value : null;
}

/**
 * Send one recording upstream.
 *
 * @param {{config: object, audio: Buffer, format: string, fetchImpl?: Function, now?: Function}} args
 * @returns {Promise<object>} never rejects; see the file header for the shapes.
 */
async function callTranscription({ config, audio, format, fetchImpl, now = Date.now } = {}) {
  const startedAt = readClock(now);
  const latency = () => {
    const endedAt = readClock(now);
    if (startedAt === null || endedAt === null) return null;
    return Math.max(0, Math.round(endedAt - startedAt));
  };
  const fallback = (reason, upstreamStatus = null) => ({
    ok: false,
    reason: CONTRACT.GATEWAY_REASONS.includes(reason) ? reason : 'server_error',
    upstreamStatus,
    upstreamLatencyMs: latency(),
  });

  let timer = null;
  try {
    if (!hasUsableConfig(config)) return fallback('not_configured');
    if (!Buffer.isBuffer(audio) || audio.length === 0) return fallback('invalid_request');
    if (!Object.values(CONTRACT.AUDIO_TYPES).includes(format)) return fallback('unsupported_media_type');

    const request = { model: config.model, input_audio: { data: audio.toString('base64'), format } };
    if (config.providerRouting === true) request.provider = { sort: 'price', zdr: true };
    let payload;
    try {
      payload = JSON.stringify(request);
    } catch (_ignored) {
      return fallback('server_error');
    }

    const headers = {
      Authorization: 'Bearer ' + config.apiKey,
      'Content-Type': 'application/json',
      Accept: 'application/json',
    };
    const doFetch = fetchImpl === undefined ? globalThis.fetch : fetchImpl;

    const controller = new AbortController();
    let deadlineHit = false;
    let resolveDeadline;
    const deadline = new Promise((resolve) => { resolveDeadline = resolve; });
    timer = setTimeout(() => {
      deadlineHit = true;
      try { controller.abort(); } catch (_ignored) { /* nothing to clean up */ }
      resolveDeadline(DEADLINE);
    }, config.upstreamTimeoutMs);

    // One attempt. A synchronous throw, a rejection and a deadline all land here.
    let res;
    try {
      const attempt = Promise.resolve().then(() => doFetch(config.upstreamUrl, {
        method: 'POST',
        headers,
        body: payload,
        signal: controller.signal,
        redirect: 'error',
      }));
      res = await Promise.race([attempt, deadline]);
    } catch (_ignored) {
      return fallback(deadlineHit ? 'timeout' : 'upstream_error');
    }
    if (res === DEADLINE || deadlineHit) {
      if (res !== DEADLINE) discardBody(res);
      return fallback('timeout');
    }

    let status;
    try {
      status = res && typeof res === 'object' ? res.status : undefined;
    } catch (_ignored) {
      status = undefined;
    }
    if (!Number.isSafeInteger(status) || status < 100 || status > 599) {
      discardBody(res);
      return fallback('upstream_error');
    }

    if (status !== 200) {
      // A bounded slice, used only for classification, then dropped.
      const slice = await Promise.race([readBounded(res, ERROR_SLICE_BYTES), deadline]);
      const text = slice === DEADLINE ? '' : slice.text;
      return fallback(classifyStatus(status, text), status);
    }

    const read = await Promise.race([readBounded(res, MAX_OK_BODY_BYTES), deadline]);
    if (read === DEADLINE || deadlineHit) return fallback('timeout', status);
    if (read.truncated) return fallback('invalid_response', status);

    let parsed;
    try {
      parsed = JSON.parse(read.text);
    } catch (_ignored) {
      return fallback('invalid_response', status);
    }
    if (!isPlainObject(parsed)) return fallback('invalid_response', status);

    if (hasOwn(parsed, 'error') && parsed.error !== null && parsed.error !== undefined) {
      const envelope = parsed.error;
      const code = isPlainObject(envelope) ? envelope.code : undefined;
      let message = '';
      if (isPlainObject(envelope) && typeof envelope.message === 'string') message = envelope.message.slice(0, ERROR_SLICE_BYTES);
      else if (typeof envelope === 'string') message = envelope.slice(0, ERROR_SLICE_BYTES);
      const reason = Number.isSafeInteger(code) ? classifyStatus(code, message) : 'upstream_error';
      return fallback(reason, status);
    }

    const text = parsed.text;
    if (typeof text !== 'string' || text.length > CONTRACT.TEXT_MAX_CHARS) return fallback('invalid_response', status);
    // A transcript that carries the credential is never passed on.
    if (text.includes(config.apiKey)) return fallback('invalid_response', status);

    const usage = isPlainObject(parsed.usage) ? parsed.usage : {};
    return {
      ok: true,
      text,
      seconds: plausible(usage.seconds, MAX_REPORTED_SECONDS),
      cost: plausible(usage.cost, MAX_REPORTED_COST_USD),
      upstreamStatus: status,
      upstreamLatencyMs: latency(),
    };
  } catch (_ignored) {
    return fallback('server_error');
  } finally {
    if (timer !== null) clearTimeout(timer);
  }
}

module.exports = {
  callTranscription,
  classifyStatus,
  ERROR_SLICE_BYTES,
  MAX_OK_BODY_BYTES,
};
