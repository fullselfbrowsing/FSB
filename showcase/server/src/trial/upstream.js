'use strict';

/**
 * The single upstream attempt of each free-trial call.
 *
 * callChat sends one chat completion to OpenRouter (or a loopback fake in
 * tests) and passes the answer on to a sink as it arrives; callSpeech sends
 * one recording to OpenRouter's transcription endpoint. Neither rejects.
 *
 * callChat resolves to
 *   { ok: true, cut, usage, outputBytes, upstreamStatus, upstreamLatencyMs }
 *     once the answer, or the part of it that came, has gone to the sink.
 *     cut is null for a whole answer, else why it stopped early: 'client' (the
 *     caller left), 'deadline', 'upstream' (the connection broke) or 'leak'
 *     (the answer carried the credential). usage is { inputTokens,
 *     outputTokens, cost }, each null when the upstream did not report it.
 *   { ok: false, reason, upstreamStatus, upstreamLatencyMs, timedOut }
 *     when nothing was passed on; reason is a gateway reason of the contract.
 *     timedOut is true when this server gave up waiting: the upstream may have
 *     run the call all the same. A timeout the upstream itself reports, as its
 *     status or in an error envelope, has the reason 'timeout' without it.
 *
 * callSpeech resolves to
 *   { ok: true, body, seconds, cost, upstreamStatus, upstreamLatencyMs } or
 *   { ok: false, reason, upstreamStatus, upstreamLatencyMs, timedOut }.
 *
 * - One POST, no retry, redirect: 'error', and only the Authorization,
 *   Content-Type, Accept and (chat) x-session-id headers.
 * - The chat body is the one the router built from its allowlist, as an
 *   object or already serialised. The speech body is a multipart form this
 *   module builds itself: the file, the model, the response format,
 *   temperature 0 and the provider order.
 * - A cost the upstream reports is believed, however high: a call that cost
 *   more than one can is the case that must not be metered as a cheap one.
 * - OpenRouter can report a failure as HTTP 200 with an `error` object; any
 *   error envelope seen before the answer starts is a failure, classified by
 *   its numeric code.
 * - An answer that carries the key is never passed on.
 * - Error bodies are read as a bounded slice for classification only and
 *   never returned, logged or stored.
 */

const { StringDecoder } = require('string_decoder');
const { CONTRACT } = require('./contract');
const { MAX_METERED_USD } = require('./ledger');
const { readBounded, isUnknownModelMessage } = require('../jev/upstream');

const ERROR_SLICE_BYTES = 4096;
const MAX_JSON_BODY_BYTES = 4 * 1024 * 1024;
const MAX_SPEECH_BODY_BYTES = 1024 * 1024;
const MAX_SSE_LINE_CHARS = 1024 * 1024;
const MAX_REPORTED_SECONDS = 24 * 60 * 60;
const MAX_REPORTED_TOKENS = 100000000;
// Far more than a call can cost at the price ceilings. A reported cost above it
// is still charged in full. The router logs a transcription that reports one;
// for a chat answer it has a closer measure, the answer's own token counts.
const MAX_REPORTED_COST_USD = 10;
// The providers asked first for the speech model; the others follow if these fail.
const SPEECH_PROVIDERS = Object.freeze(['groq', 'deepinfra', 'primeintellect']);
// Of every call: only providers that keep nothing and train on nothing.
const KEEP_NOTHING = Object.freeze({ zdr: true, data_collection: 'deny' });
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

function hasUsableConfig(config, urlField, timeoutField) {
  return config !== null && typeof config === 'object'
    && config.status === 'ok'
    && typeof config[urlField] === 'string'
    && typeof config.apiKey === 'string'
    && config.apiKey.length > 0
    && Number.isSafeInteger(config[timeoutField])
    && config[timeoutField] > 0;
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
  // behind the server's own ceilings. Any other 403 is an auth problem.
  if (status === 403) return /\blimit\b|\bcredits?\b/i.test(message) ? 'trial_paused' : 'upstream_auth';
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

function plausibleCount(value) {
  return Number.isSafeInteger(value) && value >= 0 && value <= MAX_REPORTED_TOKENS ? value : null;
}

/** A reported cost in USD, at most what the ledger can hold; null when none was reported. */
function reportedCost(value) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) return null;
  return Math.min(value, MAX_METERED_USD);
}

/** { inputTokens, outputTokens, cost } from an OpenAI-style usage object; null for what is missing. */
function readUsage(raw) {
  const usage = isPlainObject(raw) ? raw : {};
  return {
    inputTokens: plausibleCount(usage.prompt_tokens),
    outputTokens: plausibleCount(usage.completion_tokens),
    cost: reportedCost(usage.cost),
  };
}

const NO_USAGE = Object.freeze({ inputTokens: null, outputTokens: null, cost: null });

/** The reason an error envelope stands for, or null when `parsed` carries none. */
function envelopeReason(parsed) {
  if (!isPlainObject(parsed) || !hasOwn(parsed, 'error') || parsed.error === null || parsed.error === undefined) return null;
  const envelope = parsed.error;
  const code = isPlainObject(envelope) ? envelope.code : undefined;
  let message = '';
  if (isPlainObject(envelope) && typeof envelope.message === 'string') message = envelope.message.slice(0, ERROR_SLICE_BYTES);
  else if (typeof envelope === 'string') message = envelope.slice(0, ERROR_SLICE_BYTES);
  return Number.isSafeInteger(code) ? classifyStatus(code, message) : 'upstream_error';
}

/**
 * Reads the usage out of a stream of server-sent events as it passes. Only
 * lines that name a usage are parsed; a line longer than MAX_SSE_LINE_CHARS is
 * skipped.
 */
function createUsageReader() {
  let pending = '';
  let skipping = false;
  let usage = NO_USAGE;
  function line(text) {
    if (!text.startsWith('data:') || !text.includes('"usage"')) return;
    try {
      const event = JSON.parse(text.slice(5));
      if (isPlainObject(event) && isPlainObject(event.usage)) usage = readUsage(event.usage);
    } catch (_ignored) {
      // Not this reader's business; the caller gets the bytes either way.
    }
  }
  return {
    push(text) {
      let from = 0;
      for (;;) {
        const at = text.indexOf('\n', from);
        if (at < 0) break;
        if (!skipping) line((pending + text.slice(from, at)).replace(/\r$/, ''));
        pending = '';
        skipping = false;
        from = at + 1;
      }
      if (skipping) return;
      pending += text.slice(from);
      if (pending.length > MAX_SSE_LINE_CHARS) {
        pending = '';
        skipping = true;
      }
    },
    end() {
      if (!skipping && pending) line(pending.replace(/\r$/, ''));
      pending = '';
      return usage;
    },
  };
}

/** True once `key` has appeared in the text pushed so far, also across two pieces. */
function createLeakWatch(key) {
  let tail = '';
  return (text) => {
    const window = tail + text;
    if (window.includes(key)) return true;
    tail = window.slice(-(key.length - 1));
    return false;
  };
}

function sessionHeader(value) {
  return typeof value === 'string' && /^[A-Za-z0-9._:-]{1,128}$/.test(value) ? value : null;
}

/**
 * Send one chat completion upstream and pass the answer to `sink`.
 *
 * @param {object} args
 * @param {object} args.config - the trial config
 * @param {object} [args.body] - the request body, already built from the allowlist
 * @param {Buffer|string} [args.payload] - that body serialised, instead of `body`:
 *   the caller then need not keep the object for as long as the call runs
 * @param {boolean} [args.stream] - with `payload`, whether it asks for a stream
 * @param {{start: Function, write: Function}} args.sink - start(contentType)
 *   is called once before the first write(chunk); write may return a promise
 *   (back-pressure). Neither is called for a failure.
 * @param {string} [args.sessionId] - passed on as x-session-id when well-formed
 * @param {AbortSignal} [args.signal] - aborted when the caller has left
 * @returns {Promise<object>} never rejects; see the file header for the shapes.
 */
function callChat(args) {
  const { payload, ...call } = isPlainObject(args) ? args : {};
  // Not an async function, and neither is callSpeech. An async function keeps
  // what it was called with for as long as it waits, whatever its code does
  // with the names, and a call can wait ten minutes for the answer to a request
  // of two megabytes. So the request goes into a holder here, and the function
  // that waits is given the holder, which is emptied when fetch has the request.
  return chatCall(call, { bytes: payload });
}

/** True when a holder has a request in it: text or bytes, and not empty. */
function holdsRequest(holder) {
  const bytes = holder.bytes;
  return (typeof bytes === 'string' || Buffer.isBuffer(bytes)) && bytes.length > 0;
}

/** callChat's work. `request.bytes` is the serialised body, or undefined when `body` is still to be serialised. */
async function chatCall({ config, body, stream, sink, sessionId, signal, fetchImpl, now = Date.now }, request) {
  const startedAt = readClock(now);
  const latency = () => {
    const endedAt = readClock(now);
    if (startedAt === null || endedAt === null) return null;
    return Math.max(0, Math.round(endedAt - startedAt));
  };
  const fallback = (reason, upstreamStatus = null, timedOut = false) => ({
    ok: false,
    reason: CONTRACT.GATEWAY_REASONS.includes(reason) ? reason : 'server_error',
    upstreamStatus,
    upstreamLatencyMs: latency(),
    timedOut,
  });
  const gaveUp = (upstreamStatus) => fallback('timeout', upstreamStatus, true);

  let idleTimer = null;
  let maxTimer = null;
  let onAbort = null;
  try {
    if (!hasUsableConfig(config, 'chatUrl', 'chatIdleTimeoutMs')) return fallback('not_configured');
    if (!sink || typeof sink.start !== 'function' || typeof sink.write !== 'function') return fallback('server_error');
    let streaming = stream === true;
    if (request.bytes === undefined) {
      if (!isPlainObject(body)) return fallback('server_error');
      try {
        request.bytes = JSON.stringify(body);
      } catch (_ignored) {
        return fallback('server_error');
      }
      streaming = body.stream === true;
    }
    if (!holdsRequest(request)) return fallback('server_error');
    const headers = {
      Authorization: 'Bearer ' + config.apiKey,
      'Content-Type': 'application/json',
      Accept: streaming ? 'text/event-stream' : 'application/json',
    };
    const session = sessionHeader(sessionId);
    if (session !== null) headers['x-session-id'] = session;
    const doFetch = fetchImpl === undefined ? globalThis.fetch : fetchImpl;

    const controller = new AbortController();
    let stopped = null;                 // 'deadline' | 'client'
    let resolveStop;
    const stop = new Promise((resolve) => { resolveStop = resolve; });
    const halt = (why) => {
      if (stopped !== null) return;
      stopped = why;
      try { controller.abort(); } catch (_ignored) { /* nothing to clean up */ }
      resolveStop(DEADLINE);
    };
    const idle = () => {
      if (idleTimer !== null) clearTimeout(idleTimer);
      idleTimer = setTimeout(() => halt('deadline'), config.chatIdleTimeoutMs);
    };
    idle();
    if (Number.isSafeInteger(config.chatMaxMs) && config.chatMaxMs > 0) {
      maxTimer = setTimeout(() => halt('deadline'), config.chatMaxMs);
    }
    if (signal) {
      if (signal.aborted) return fallback('server_error');
      onAbort = () => halt('client');
      signal.addEventListener('abort', onAbort);
    }

    // One attempt. A synchronous throw, a rejection and a stop all land here.
    let res;
    try {
      const attempt = Promise.resolve().then(() => {
        const init = {
          method: 'POST',
          headers,
          body: request.bytes,
          signal: controller.signal,
          redirect: 'error',
        };
        // The request is fetch's from here on, and nothing of this call holds it.
        request.bytes = null;
        return doFetch(config.chatUrl, init);
      });
      res = await Promise.race([attempt, stop]);
    } catch (_ignored) {
      if (stopped === 'deadline') return gaveUp();
      return fallback(stopped === 'client' ? 'server_error' : 'upstream_error');
    }
    if (res === DEADLINE || stopped !== null) {
      if (res !== DEADLINE) discardBody(res);
      return stopped === 'deadline' ? gaveUp() : fallback('server_error');
    }

    let status;
    let contentType = '';
    try {
      status = res && typeof res === 'object' ? res.status : undefined;
      const header = res && res.headers && typeof res.headers.get === 'function' ? res.headers.get('content-type') : '';
      contentType = typeof header === 'string' ? header.split(';')[0].trim().toLowerCase() : '';
    } catch (_ignored) {
      status = undefined;
    }
    if (!Number.isSafeInteger(status) || status < 100 || status > 599) {
      discardBody(res);
      return fallback('upstream_error');
    }

    if (status !== 200) {
      // A bounded slice, used only for classification, then dropped.
      const slice = await Promise.race([readBounded(res, ERROR_SLICE_BYTES), stop]);
      const text = slice === DEADLINE ? '' : slice.text;
      return fallback(classifyStatus(status, text), status);
    }

    // An answer in one piece: a call that asked for no stream, or a stream
    // that was answered with a JSON body (OpenRouter's errors before a stream).
    if (!streaming || contentType !== 'text/event-stream') {
      const read = await Promise.race([readBounded(res, MAX_JSON_BODY_BYTES), stop]);
      if (read === DEADLINE || stopped !== null) return stopped === 'deadline' ? gaveUp(status) : fallback('server_error', status);
      if (read.truncated) return fallback('invalid_response', status);
      let parsed;
      try {
        parsed = JSON.parse(read.text);
      } catch (_ignored) {
        return fallback('invalid_response', status);
      }
      if (!isPlainObject(parsed)) return fallback('invalid_response', status);
      const refused = envelopeReason(parsed);
      if (refused !== null) return fallback(refused, status);
      if (read.text.includes(config.apiKey)) return fallback('invalid_response', status);
      const bytes = Buffer.from(read.text, 'utf8');
      await sink.start('application/json');
      await sink.write(bytes);
      return {
        ok: true,
        cut: null,
        usage: readUsage(parsed.usage),
        outputBytes: bytes.length,
        upstreamStatus: status,
        upstreamLatencyMs: latency(),
      };
    }

    // A stream: every piece goes to the sink as it comes.
    const answer = res.body;
    if (!answer || typeof answer.getReader !== 'function') {
      discardBody(res);
      return fallback('invalid_response', status);
    }
    const reader = answer.getReader();
    const decoder = new StringDecoder('utf8');
    const usageReader = createUsageReader();
    const leaked = createLeakWatch(config.apiKey);
    let outputBytes = 0;
    let started = false;
    let cut = null;
    try {
      for (;;) {
        let step;
        try {
          step = await Promise.race([reader.read(), stop]);
        } catch (_ignored) {
          cut = stopped === 'deadline' ? 'deadline' : stopped === 'client' ? 'client' : 'upstream';
          break;
        }
        if (step === DEADLINE || stopped !== null) {
          cut = stopped === 'client' ? 'client' : 'deadline';
          break;
        }
        if (step.done) break;
        let chunk = step.value;
        if (typeof chunk === 'string') chunk = Buffer.from(chunk, 'utf8');
        if (!(chunk instanceof Uint8Array) || chunk.byteLength === 0) continue;
        const text = decoder.write(Buffer.from(chunk.buffer, chunk.byteOffset, chunk.byteLength));
        if (leaked(text)) {
          cut = 'leak';
          break;
        }
        usageReader.push(text);
        if (!started) {
          started = true;
          await sink.start('text/event-stream');
        }
        await sink.write(chunk);
        outputBytes += chunk.byteLength;
        idle();
      }
    } catch (_ignored) {
      // The sink failed: the caller is gone.
      if (cut === null) cut = 'client';
    } finally {
      if (cut !== null) {
        try {
          const pending = reader.cancel();
          if (pending && typeof pending.catch === 'function') pending.catch(() => {});
        } catch (_ignored) {
          // Socket cleanup only.
        }
      }
    }
    if (!started) {
      if (cut === 'deadline') return gaveUp(status);
      if (cut === 'client') return fallback('server_error', status);
      return fallback(cut === 'leak' ? 'invalid_response' : 'upstream_error', status);
    }
    return {
      ok: true,
      cut,
      usage: usageReader.end(),
      outputBytes,
      upstreamStatus: status,
      upstreamLatencyMs: latency(),
    };
  } catch (_ignored) {
    return fallback('server_error');
  } finally {
    if (idleTimer !== null) clearTimeout(idleTimer);
    if (maxTimer !== null) clearTimeout(maxTimer);
    if (signal && onAbort) signal.removeEventListener('abort', onAbort);
  }
}

/** The answer a transcription passes on: the transcript, and with the long format its scores. */
function speechBody(parsed, format) {
  const out = { text: parsed.text };
  if (format !== 'verbose_json') return out;
  if (typeof parsed.language === 'string' && /^\p{L}[\p{L} -]{0,30}$/u.test(parsed.language)) out.language = parsed.language;
  if (Array.isArray(parsed.segments)) {
    out.segments = parsed.segments.slice(0, CONTRACT.SEGMENTS_MAX).filter(isPlainObject).map((segment) => {
      const scores = {};
      for (const key of CONTRACT.SEGMENT_KEYS) {
        if (typeof segment[key] === 'number' && Number.isFinite(segment[key])) scores[key] = segment[key];
      }
      return scores;
    });
  }
  return out;
}

/**
 * The form of a transcription. It takes a copy of the recording, and the holder
 * gives the recording up.
 */
function speechForm(recording, model, format) {
  const form = new FormData();
  form.append('file', new Blob([recording.bytes], { type: CONTRACT.AUDIO_TYPE }), 'speech.wav');
  recording.bytes = null;
  form.append('model', model);
  form.append('response_format', format);
  form.append('temperature', '0');
  form.append('provider', JSON.stringify({ order: SPEECH_PROVIDERS, allow_fallbacks: true, ...KEEP_NOTHING }));
  return form;
}

/** True when a holder has a recording in it. */
function holdsRecording(holder) {
  return Buffer.isBuffer(holder.bytes) && holder.bytes.length > 0;
}

/**
 * Send one recording upstream.
 *
 * @param {{config: object, audio: Buffer, format: string, fetchImpl?: Function, now?: Function}} args
 *   audio is a WAV file; format is one of CONTRACT.FORMATS.
 * @returns {Promise<object>} never rejects; see the file header for the shapes.
 */
function callSpeech(args) {
  const { audio, ...call } = isPlainObject(args) ? args : {};
  // Not an async function, for callChat's reason: the recording goes into a
  // holder, which is emptied once the form has its copy.
  return speechCall(call, { bytes: audio });
}

/** callSpeech's work, with the recording in `recording.bytes`. */
async function speechCall({ config, format, fetchImpl, now = Date.now }, recording) {
  const startedAt = readClock(now);
  const latency = () => {
    const endedAt = readClock(now);
    if (startedAt === null || endedAt === null) return null;
    return Math.max(0, Math.round(endedAt - startedAt));
  };
  const fallback = (reason, upstreamStatus = null, timedOut = false) => ({
    ok: false,
    reason: CONTRACT.GATEWAY_REASONS.includes(reason) ? reason : 'server_error',
    upstreamStatus,
    upstreamLatencyMs: latency(),
    timedOut,
  });
  const gaveUp = (upstreamStatus) => fallback('timeout', upstreamStatus, true);

  let timer = null;
  try {
    if (!hasUsableConfig(config, 'speechUrl', 'speechTimeoutMs') || typeof config.speechModel !== 'string') {
      return fallback('not_configured');
    }
    if (!holdsRecording(recording)) return fallback('invalid_request');
    if (!CONTRACT.FORMATS.includes(format)) return fallback('invalid_request');

    let form;
    try {
      form = speechForm(recording, config.speechModel, format);
    } catch (_ignored) {
      return fallback('server_error');
    }

    const headers = { Authorization: 'Bearer ' + config.apiKey, Accept: 'application/json' };
    const doFetch = fetchImpl === undefined ? globalThis.fetch : fetchImpl;

    const controller = new AbortController();
    let deadlineHit = false;
    let resolveDeadline;
    const deadline = new Promise((resolve) => { resolveDeadline = resolve; });
    timer = setTimeout(() => {
      deadlineHit = true;
      try { controller.abort(); } catch (_ignored) { /* nothing to clean up */ }
      resolveDeadline(DEADLINE);
    }, config.speechTimeoutMs);

    // One attempt. A synchronous throw, a rejection and a deadline all land here.
    let res;
    try {
      const attempt = Promise.resolve().then(() => {
        const init = {
          method: 'POST',
          headers,
          body: form,
          signal: controller.signal,
          redirect: 'error',
        };
        form = null;
        return doFetch(config.speechUrl, init);
      });
      res = await Promise.race([attempt, deadline]);
    } catch (_ignored) {
      return deadlineHit ? gaveUp() : fallback('upstream_error');
    }
    if (res === DEADLINE || deadlineHit) {
      if (res !== DEADLINE) discardBody(res);
      return gaveUp();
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

    const read = await Promise.race([readBounded(res, MAX_SPEECH_BODY_BYTES), deadline]);
    if (read === DEADLINE || deadlineHit) return gaveUp(status);
    if (read.truncated) return fallback('invalid_response', status);

    let parsed;
    try {
      parsed = JSON.parse(read.text);
    } catch (_ignored) {
      return fallback('invalid_response', status);
    }
    if (!isPlainObject(parsed)) return fallback('invalid_response', status);
    const refused = envelopeReason(parsed);
    if (refused !== null) return fallback(refused, status);

    const text = parsed.text;
    if (typeof text !== 'string' || text.length > CONTRACT.TEXT_MAX_CHARS) return fallback('invalid_response', status);
    // An answer that carries the credential is never passed on.
    const body = speechBody(parsed, format);
    if (JSON.stringify(body).includes(config.apiKey)) return fallback('invalid_response', status);

    const usage = isPlainObject(parsed.usage) ? parsed.usage : {};
    return {
      ok: true,
      body,
      seconds: plausible(usage.seconds, MAX_REPORTED_SECONDS),
      cost: reportedCost(usage.cost),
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
  callChat,
  callSpeech,
  classifyStatus,
  readUsage,
  createUsageReader,
  createLeakWatch,
  SPEECH_PROVIDERS,
  KEEP_NOTHING,
  MAX_REPORTED_COST_USD,
  ERROR_SLICE_BYTES,
  MAX_JSON_BODY_BYTES,
  MAX_SPEECH_BODY_BYTES,
};
