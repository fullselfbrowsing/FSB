'use strict';

/**
 * The FSB free trial: /api/trial (PUBLIC, no account).
 *
 * An install without an API key of its own runs its tasks and its voice input
 * here: the server forwards each call to OpenRouter with its own key, to one
 * chat model and one speech model, and meters what the call cost against the
 * trial of the caller's random trial ID. A trial ends after config.days days
 * from its first call or config.usdPerId of use, whichever comes first.
 *
 * POST /v1/chat/completions and POST /v1/audio/transcriptions, in order (every
 * step before the body read uses headers only):
 *   1. config gate               disabled | not_configured
 *   2. trial ID (bearer) shape   invalid_request
 *   3. IP hash, once, inline     (daily salt; never stored next to a trial key)
 *   4. per-IP request limiter    rate_limited
 *   5. Content-Type, Content-Encoding, Content-Length, format
 *                                unsupported_media_type | payload_too_large | invalid_request
 *   6. calls of this ID in flight
 *                                busy
 *   7. the trial itself          trial_expired | trial_spent
 *   8. the monthly ceiling       trial_paused
 *   9. a place for a new trial ID in its network's day (looked up only)
 *                                new_id_limit
 *  10. raw body, capped, checked payload_too_large | invalid_request | unsupported_media_type
 *  11. semaphore, no queue       busy
 *  12. hold the most it may cost trial_paused | busy
 *  13. take the new trial ID's place; its days begin
 *                                new_id_limit
 *  14. one upstream attempt      upstream reasons, timeout
 *  15. meter the cost, let the hold go, then answer (a chat answer is passed
 *      on while it arrives, and metered when it ends)
 * GET /status answers a trial's state for an optional trial ID and writes
 * nothing but a refusal count.
 *
 * Privacy: prompts, answers, audio and transcripts pass through memory only.
 * Nothing here logs or stores a trial ID, an IP, a prompt, an answer, audio,
 * text or an error message; the ledger keeps a hash of the trial ID with what
 * it used, and one allowlisted line per upstream attempt is logged. The
 * plaintext client IP is read exactly once, inline, and hashed with the daily
 * salt.
 */

const express = require('express');
const rateLimit = require('express-rate-limit');
const { ipKeyGenerator } = require('express-rate-limit');
const { CONTRACT } = require('../trial/contract');
const { callChat, callSpeech, KEEP_NOTHING } = require('../trial/upstream');
const ledger = require('../trial/ledger');
const { hashIp, isValidUuidV4 } = require('../utils/telemetry-hash');
const { clientIp } = require('../utils/client-ip');

const LOG_LEDGER_FAILED = '[trial] ledger write failed';
const LOG_SPEND_SEED_FAILED = '[trial] spend seed failed';
const ONE_DAY_MS = 24 * 60 * 60 * 1000;
const STATUS_REQUESTS_PER_MINUTE = 60;
const RETRY_AFTER_MS = Object.freeze({ rate_limited: 60000, busy: 2000 });
const PARSER_ERROR_TYPES = Object.freeze([
  'entity.parse.failed',
  'entity.verify.failed',
  'encoding.unsupported',
  'charset.unsupported',
  'request.aborted',
  'request.size.invalid',
  'stream.encoding.set',
  'stream.not.readable',
]);
const WAV_TYPES = Object.freeze(['audio/wav', 'audio/x-wav', 'audio/wave']);
// The fields of a chat request that go upstream as they came. The model, the
// output limit, the providers that may answer, the stream and usage settings
// are set here; everything else (the caller's routing, fallback models,
// plugins, a user name) is dropped.
const CHAT_PASS_FIELDS = Object.freeze([
  'messages',
  'tools',
  'tool_choice',
  'parallel_tool_calls',
  'temperature',
  'top_p',
  'stop',
  'seed',
  'reasoning',
  'reasoning_effort',
  'response_format',
  'prompt_cache_key',
]);
const MAX_MESSAGES = 4000;
// A token is at least a byte, and a model answers about three bytes a token.
const ESTIMATE_BYTES_PER_TOKEN = 3;

// What the envelope's message says after the reason. Fixed sentences: nothing
// of a request or of the upstream's answer is ever quoted.
const SENTENCES = Object.freeze({
  disabled: 'Complimentary Credits are not available right now.',
  not_configured: 'Complimentary Credits are not available right now.',
  invalid_request: 'The request is not one Complimentary Credits accept.',
  unsupported_media_type: 'Complimentary Credits do not accept this content type.',
  payload_too_large: 'The request is too large for Complimentary Credits.',
  rate_limited: 'Too many requests. Try again in a minute.',
  busy: 'Complimentary Credits are busy. Try again in a moment.',
  trial_spent: 'These Complimentary Credits are used up. Add an API key of your own to go on.',
  trial_expired: 'These Complimentary Credits have expired. Add an API key of your own to go on.',
  trial_paused: 'Complimentary Credits are paused until next month. Add an API key of your own to go on now.',
  new_id_limit: 'No more Complimentary Credits can start on this network today. Try again tomorrow.',
  not_found: 'Complimentary Credits have no such address.',
  timeout: 'The model took too long to answer.',
  upstream_rate_limited: 'The model is rate limited right now. Try again in a moment.',
  upstream_auth: 'Complimentary Credits are not available right now.',
  upstream_billing: 'Complimentary Credits are not available right now.',
  unavailable_model: "The model behind Complimentary Credits is not available right now.",
  upstream_rejected: 'The model refused the request.',
  upstream_unavailable: 'The model is not available right now. Try again in a moment.',
  upstream_error: 'The model could not be reached.',
  invalid_response: 'The model gave an answer FSB could not pass on.',
  server_error: 'Complimentary Credits failed. Try again.',
});

/** In-process semaphore with no queue (one Fly machine serves the route). */
function createSemaphore(max) {
  let inFlight = 0;
  return {
    tryAcquire() {
      if (inFlight >= max) return false;
      inFlight += 1;
      return true;
    },
    release() {
      if (inFlight > 0) inFlight -= 1;
    },
    get inFlight() {
      return inFlight;
    },
  };
}

function isFiniteNumber(value) {
  return typeof value === 'number' && Number.isFinite(value);
}

function isPlainObject(value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function isCount(value) {
  return Number.isSafeInteger(value) && value > 0;
}

function isPrice(value) {
  return isFiniteNumber(value) && value > 0;
}

function isServable(config) {
  return config !== null && typeof config === 'object' && config.status === 'ok'
    && typeof config.apiKey === 'string' && config.apiKey.length > 0
    && typeof config.chatModel === 'string' && typeof config.speechModel === 'string'
    && isPrice(config.usdPerId) && isCount(config.days) && isPrice(config.monthlyUsdCap)
    && isCount(config.ipDailyNewIds)
    && isCount(config.chatRequestsPerMinute) && isCount(config.speechRequestsPerMinute)
    && isCount(config.maxChatBytes) && isCount(config.maxAudioBytes)
    && isCount(config.maxOutputTokens) && isCount(config.maxContextTokens)
    && isCount(config.maxConcurrency) && isCount(config.maxPerId)
    && isPrice(config.inputUsdPerMtokCeiling) && isPrice(config.outputUsdPerMtokCeiling)
    && isPrice(config.usdPerAudioSecondCeiling);
}

function baseType(contentType) {
  return typeof contentType === 'string' ? contentType.split(';')[0].trim().toLowerCase() : '';
}

/**
 * The request that goes upstream for a chat request body, or null when the
 * body is not a chat request. See CHAT_PASS_FIELDS.
 */
function buildChatBody(parsed, config) {
  if (!isPlainObject(parsed)) return null;
  const { messages } = parsed;
  if (!Array.isArray(messages) || messages.length === 0 || messages.length > MAX_MESSAGES) return null;
  if (!messages.every(isPlainObject)) return null;
  const body = { model: config.chatModel };
  for (const field of CHAT_PASS_FIELDS) {
    if (Object.prototype.hasOwnProperty.call(parsed, field) && parsed[field] !== undefined) body[field] = parsed[field];
  }
  const asked = [parsed.max_completion_tokens, parsed.max_tokens].find((value) => Number.isSafeInteger(value) && value > 0);
  body.max_tokens = Math.min(asked === undefined ? config.maxOutputTokens : asked, config.maxOutputTokens);
  body.usage = { include: true };
  body.provider = {
    ...KEEP_NOTHING,
    max_price: { prompt: config.inputUsdPerMtokCeiling, completion: config.outputUsdPerMtokCeiling },
  };
  if (parsed.stream === true) {
    body.stream = true;
    body.stream_options = { include_usage: true };
  }
  return body;
}

/**
 * The length in seconds of a 16 kHz, 16-bit, one-channel PCM WAV file, or null
 * for anything else. The extension records exactly this, so the length follows
 * from the size and no recording can be metered as shorter than it is.
 */
function wavSeconds(audio) {
  if (!Buffer.isBuffer(audio) || audio.length <= CONTRACT.WAV_HEADER_BYTES) return null;
  if (audio.toString('latin1', 0, 4) !== 'RIFF' || audio.toString('latin1', 8, 16) !== 'WAVEfmt ') return null;
  const pcm = audio.readUInt16LE(20) === 1;
  const mono = audio.readUInt16LE(22) === 1;
  const rate = audio.readUInt32LE(24);
  const bits = audio.readUInt16LE(34);
  if (!pcm || !mono || bits !== 16 || rate * 2 !== CONTRACT.WAV_BYTES_PER_SECOND) return null;
  return (audio.length - CONTRACT.WAV_HEADER_BYTES) / CONTRACT.WAV_BYTES_PER_SECOND;
}

function round6(value) {
  return Math.round(value * 1e6) / 1e6;
}

function createTrialRouter({ db, config, fetchImpl, now = Date.now, log = console } = {}) {
  const router = express.Router();
  const servable = isServable(config);
  const semaphores = {
    chat: createSemaphore(servable ? config.maxConcurrency : 1),
    speech: createSemaphore(servable ? config.maxConcurrency : 1),
  };
  // Calls in flight per trial key and kind.
  const inFlight = { chat: new Map(), speech: new Map() };
  const parsers = {
    chat: express.raw({ type: () => true, limit: servable ? config.maxChatBytes : 1, inflate: false }),
    speech: express.raw({ type: () => true, limit: servable ? config.maxAudioBytes : 1, inflate: false }),
  };

  // The month's spend accumulator, seeded from the ledger's cap accrual and
  // moved by every call that may have been billed. A failed seed is not
  // cached: the next request retries it, as in the Jev gateway.
  let spend = { month: null, usd: 0, seeded: false };

  // What the calls at the upstream may still cost, at the upper price bound.
  // Each is counted in `spend` only once its price is known, so without this
  // those side by side could pass the ceiling together.
  let heldUsd = 0;

  function clock() {
    try {
      const value = now();
      if (isFiniteNumber(value)) return value;
    } catch (_ignored) {
      // A broken clock falls back to the wall clock.
    }
    return Date.now();
  }

  function safeLog(method, line) {
    try {
      if (log && typeof log[method] === 'function') log[method](line);
    } catch (_ignored) {
      // A broken logger never breaks a request.
    }
  }

  function spendFor(month) {
    if (spend.month !== month) spend = { month, usd: 0, seeded: false };
    if (!spend.seeded) {
      let seeded;
      try {
        seeded = ledger.monthSpendUsd(db, month);
      } catch (_ignored) {
        safeLog('warn', LOG_SPEND_SEED_FAILED);
        return spend;
      }
      if (isFiniteNumber(seeded) && seeded > 0) spend.usd += seeded;
      spend.seeded = true;
    }
    return spend;
  }

  function accrue(month, usd) {
    if (spend.month === month && isFiniteNumber(usd) && usd > 0) spend.usd += usd;
  }

  /** The only code that writes a whole JSON response. Sends nothing once headers are out. */
  function respond(res, status, body) {
    if (res.headersSent) return false;
    res.set('Cache-Control', 'no-store');
    res.status(status).json(body);
    return true;
  }

  function statusFor(reason) {
    const status = CONTRACT.HTTP_STATUS_BY_REASON[reason];
    return Number.isSafeInteger(status) ? status : 500;
  }

  function resetsAtFor(reason, nowMs) {
    if (reason === 'trial_paused') return ledger.nextMonthStart(nowMs);
    if (reason === 'new_id_limit') return ledger.nextUtcMidnight(nowMs);
    return null;
  }

  function refusalBody(reason, nowMs) {
    const status = statusFor(reason);
    return {
      ok: false,
      reason,
      httpStatus: status,
      resetsAt: resetsAtFor(reason, nowMs),
      retryAfterMs: Object.prototype.hasOwnProperty.call(RETRY_AFTER_MS, reason) ? RETRY_AFTER_MS[reason] : null,
      error: {
        message: CONTRACT.ERROR_PREFIX + reason + ' ' + SENTENCES[reason],
        type: CONTRACT.ERROR_TYPE,
        code: reason,
      },
    };
  }

  /** A typed refusal plus one bounded counter for the month, kind and reason. */
  function refuse(res, reason, nowMs) {
    if (res.headersSent) return false;
    const known = CONTRACT.GATEWAY_REASONS.includes(reason) ? reason : 'server_error';
    let body;
    try {
      body = refusalBody(known, nowMs);
      const kind = ledger.KINDS.includes(res.locals.trialKind) ? res.locals.trialKind : 'other';
      ledger.recordRefusal(db, { month: ledger.monthKey(nowMs), kind, outcome: known });
    } catch (_ignored) {
      safeLog('warn', LOG_LEDGER_FAILED);
      if (!body) body = refusalBody('server_error', Date.now());
    }
    return respond(res, body.httpStatus, body);
  }

  function guarded(step) {
    return (req, res, next) => {
      try {
        step(req, res, next);
      } catch (_ignored) {
        try {
          refuse(res, 'server_error', clock());
        } catch (_swallowed) {
          // Nothing more can be done for this response.
        }
      }
    };
  }

  const kindOf = (kind) => (req, res, next) => {
    res.locals.trialKind = kind;
    next();
  };

  // 1. Operator switch and config.
  const configGate = guarded((req, res, next) => {
    if (servable) {
      next();
      return;
    }
    const reason = config !== null && typeof config === 'object' && config.status === 'disabled'
      ? 'disabled'
      : 'not_configured';
    refuse(res, reason, clock());
  });

  // 2. The trial ID, as the bearer credential: required for a call, optional for /status.
  function idGate(required) {
    return guarded((req, res, next) => {
      const header = req.get(CONTRACT.ID_HEADER);
      if (header === undefined && !required) {
        res.locals.trialKey = null;
        next();
        return;
      }
      const match = typeof header === 'string' ? /^Bearer +(\S+)$/i.exec(header.trim()) : null;
      if (!match || !isValidUuidV4(match[1])) {
        refuse(res, 'invalid_request', clock());
        return;
      }
      res.locals.trialKey = ledger.trialKeyFor(match[1]);
      next();
    });
  }

  // 3. The daily-salted IP hash: the only place this router reads the client IP.
  const ipHashStep = guarded((req, res, next) => {
    res.locals.trialIpHash = hashIp(ipKeyGenerator(clientIp(req)), db);
    next();
  });

  // 4. Per-IP request rate, keyed by the hash from step 3. One window per kind.
  const limiterFor = (limit) => rateLimit({
    windowMs: 60 * 1000,
    limit,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    keyGenerator: (req, res) => res.locals.trialIpHash,
    handler: (req, res) => {
      refuse(res, 'rate_limited', clock());
    },
    validate: false,
  });
  const limiters = {
    chat: limiterFor(servable ? config.chatRequestsPerMinute : 1),
    speech: limiterFor(servable ? config.speechRequestsPerMinute : 1),
    status: limiterFor(STATUS_REQUESTS_PER_MINUTE),
  };

  // 5. Checks from headers alone.
  function headerGate(kind) {
    return guarded((req, res, next) => {
      const nowMs = clock();
      const type = baseType(req.get('Content-Type'));
      if (kind === 'chat' ? type !== 'application/json' : !WAV_TYPES.includes(type)) {
        refuse(res, 'unsupported_media_type', nowMs);
        return;
      }
      const encoding = req.get('Content-Encoding');
      if (encoding !== undefined && encoding.trim().toLowerCase() !== 'identity') {
        refuse(res, 'unsupported_media_type', nowMs);
        return;
      }
      const length = req.get('Content-Length');
      if (length !== undefined) {
        const bytes = Number(length);
        if (!Number.isSafeInteger(bytes) || bytes < 0) {
          refuse(res, 'invalid_request', nowMs);
          return;
        }
        if (bytes > (kind === 'chat' ? config.maxChatBytes : config.maxAudioBytes)) {
          refuse(res, 'payload_too_large', nowMs);
          return;
        }
      }
      if (kind === 'speech') {
        const asked = req.get(CONTRACT.FORMAT_HEADER);
        const format = asked === undefined ? CONTRACT.FORMATS[0] : asked.trim().toLowerCase();
        if (!CONTRACT.FORMATS.includes(format)) {
          refuse(res, 'invalid_request', nowMs);
          return;
        }
        res.locals.trialFormat = format;
      }
      next();
    });
  }

  function readBody(kind, req, res) {
    return new Promise((resolve, reject) => {
      parsers[kind](req, res, (error) => (error ? reject(error) : resolve()));
    });
  }

  function parserReason(fault) {
    let type;
    let status;
    try {
      type = fault !== null && typeof fault === 'object' ? fault.type : undefined;
      status = fault !== null && typeof fault === 'object' ? fault.status : undefined;
    } catch (_ignored) {
      type = undefined;
      status = undefined;
    }
    if (type === 'entity.too.large' || status === 413) return 'payload_too_large';
    if (PARSER_ERROR_TYPES.includes(type) || (Number.isInteger(status) && status >= 400 && status <= 499)) {
      return 'invalid_request';
    }
    return 'server_error';
  }

  /**
   * Where a trial stands: its row (null before its first admitted call), when
   * it ends, and its state. The monthly ceiling pauses a trial that could
   * otherwise run; one that is over stays over.
   */
  function standing(trialKey, nowMs) {
    const row = trialKey === null ? null : ledger.trialRow(db, trialKey);
    const endsAtMs = row === null ? null : row.startedAt + config.days * ONE_DAY_MS;
    let state = 'new';
    if (row !== null) {
      if (nowMs >= endsAtMs) state = 'expired';
      else if (row.usedUsd >= config.usdPerId) state = 'spent';
      else state = 'active';
    }
    const paused = spendFor(ledger.monthKey(nowMs)).usd >= config.monthlyUsdCap;
    if (paused && !CONTRACT.OVER_STATES.includes(state)) state = 'paused';
    return { row, endsAtMs, state };
  }

  const OVER_REASON = Object.freeze({ expired: 'trial_expired', spent: 'trial_spent', paused: 'trial_paused' });

  /** Tokens for a number of bytes when nobody counted them. */
  const tokensFor = (bytes) => Math.ceil(bytes / ESTIMATE_BYTES_PER_TOKEN);

  /** USD for tokens at the upper prices. */
  const chatUsd = (inputTokens, outputTokens) => (inputTokens * config.inputUsdPerMtokCeiling
    + outputTokens * config.outputUsdPerMtokCeiling) / 1e6;

  /**
   * Steps 6 to 9 and 11 to 13, shared by both kinds. Returns what `settle`
   * needs to let go of, or null once a refusal has been sent. `prepare` reads
   * and checks the body (step 10) and returns { boundUsd, ... } or a reason.
   */
  async function admit(kind, req, res, startedAt, prepare) {
    const trialKey = res.locals.trialKey;
    const taken = { kind, trialKey, counted: false, acquired: false, holdUsd: 0, month: ledger.monthKey(startedAt) };
    const fail = (reason) => {
      release(taken);
      refuse(res, reason, startedAt);
      return null;
    };

    // 6. A few calls per trial ID at a time: a run, its summary, the words being spoken.
    const running = inFlight[kind].get(trialKey) || 0;
    if (running >= config.maxPerId) return fail('busy');
    inFlight[kind].set(trialKey, running + 1);
    taken.counted = true;

    // 7 and 8. The trial itself, then the ceiling across every trial.
    const { row, state } = standing(trialKey, startedAt);
    if (Object.prototype.hasOwnProperty.call(OVER_REASON, state)) return fail(OVER_REASON[state]);

    // 9. A trial ID never seen counts against its network's daily allowance of
    // new IDs. Its place is taken in step 13: a request refused before the
    // upstream must not keep other installs out, nor start anyone's days.
    const newcomer = {
      trialKey,
      dayUtc: ledger.dayUtcKey(startedAt),
      ipHash: res.locals.trialIpHash,
      maxNewIds: config.ipDailyNewIds,
      nowMs: Math.floor(startedAt),
    };
    if (row === null && ledger.peekTrialId(db, newcomer) === 'limit') return fail('new_id_limit');

    // 10. The body, capped and checked.
    try {
      await readBody(kind, req, res);
    } catch (fault) {
      return fail(parserReason(fault));
    }
    const prepared = prepare(req.body);
    if (typeof prepared === 'string') return fail(prepared);

    // 11. Bounded upstream concurrency, no queue.
    if (!semaphores[kind].tryAcquire()) return fail('busy');
    taken.acquired = true;

    // 12. Room under the ceiling for this call beside the ones at the upstream.
    // Without their holds it may still fit, since they can settle lower: that
    // is worth a retry. A spent ceiling pauses every trial for the month.
    const settledUsd = spendFor(taken.month).usd;
    if (settledUsd + heldUsd + prepared.boundUsd > config.monthlyUsdCap) {
      return fail(settledUsd + prepared.boundUsd > config.monthlyUsdCap ? 'trial_paused' : 'busy');
    }
    taken.holdUsd = prepared.boundUsd;
    heldUsd += taken.holdUsd;

    // 13. Others from this network may have taken the last place meanwhile.
    if (row === null && ledger.reserveTrialId(db, newcomer) === 'limit') return fail('new_id_limit');

    return Object.assign(taken, prepared);
  }

  function release(taken) {
    heldUsd = Math.max(0, heldUsd - taken.holdUsd);
    taken.holdUsd = 0;
    if (taken.acquired) semaphores[taken.kind].release();
    taken.acquired = false;
    if (taken.counted) {
      const running = (inFlight[taken.kind].get(taken.trialKey) || 1) - 1;
      if (running > 0) inFlight[taken.kind].set(taken.trialKey, running);
      else inFlight[taken.kind].delete(taken.trialKey);
    }
    taken.counted = false;
  }

  /** A failed attempt: counted, and held against the ceiling only when it may have been billed. */
  function settleFailure(res, taken, result, bytes, finishedAt) {
    const reason = result && CONTRACT.GATEWAY_REASONS.includes(result.reason) ? result.reason : 'server_error';
    const capUsd = reason === 'timeout' ? taken.boundUsd : 0;
    accrue(taken.month, capUsd);
    try {
      ledger.recordAttemptFailure(db, { month: taken.month, kind: taken.kind, outcome: reason, bytes, capUsd });
    } catch (_ignored) {
      safeLog('warn', LOG_LEDGER_FAILED);
    }
    safeLog('log', ledger.formatAttemptLog({
      kind: taken.kind,
      outcome: reason,
      bytes,
      upstreamMs: result ? result.upstreamLatencyMs : null,
      upstreamStatus: result ? result.upstreamStatus : null,
    }));
    respond(res, statusFor(reason), refusalBody(reason, finishedAt));
  }

  function meter(taken, entry) {
    accrue(taken.month, entry.costUsd);
    try {
      ledger.meterUse(db, Object.assign({ trialKey: taken.trialKey, month: taken.month, kind: taken.kind, capUsd: entry.costUsd }, entry));
    } catch (_ignored) {
      safeLog('warn', LOG_LEDGER_FAILED);
    }
  }

  // Steps 6 to 15 of a chat completion.
  async function chat(req, res) {
    const startedAt = clock();
    let taken = null;
    const gone = new AbortController();
    const onClose = () => {
      if (!res.writableFinished) gone.abort();
    };
    res.on('close', onClose);
    try {
      taken = await admit('chat', req, res, startedAt, (raw) => {
        if (!Buffer.isBuffer(raw) || raw.length === 0) return 'invalid_request';
        let parsed;
        try {
          parsed = JSON.parse(raw.toString('utf8'));
        } catch (_ignored) {
          return 'invalid_request';
        }
        const body = buildChatBody(parsed, config);
        if (body === null) return 'invalid_request';
        // The most this call may cost: a token for every byte up to the
        // model's window, and every output token it may write.
        const boundUsd = chatUsd(Math.min(raw.length, config.maxContextTokens), body.max_tokens);
        return { body, bytes: raw.length, boundUsd };
      });
      if (taken === null) return;

      // 14. One upstream attempt; the answer goes out as it arrives.
      const sink = {
        start(contentType) {
          if (res.headersSent) return;
          res.status(200);
          res.set('Content-Type', contentType === 'text/event-stream' ? contentType : contentType + '; charset=utf-8');
          res.set('Cache-Control', 'no-store');
          res.set('X-Accel-Buffering', 'no');
          res.flushHeaders();
        },
        write(chunk) {
          if (res.destroyed || res.writableEnded) throw new Error('gone');
          if (res.write(chunk)) return undefined;
          return new Promise((resolve) => {
            const done = () => {
              res.off('drain', done);
              res.off('close', done);
              resolve();
            };
            res.once('drain', done);
            res.once('close', done);
          });
        },
      };
      const result = await callChat({
        config,
        body: taken.body,
        sink,
        sessionId: req.get('x-session-id'),
        signal: gone.signal,
        fetchImpl,
        now: clock,
      });
      const finishedAt = clock();

      // 15. Meter and finish.
      if (result && result.ok === true) {
        const usage = result.usage || {};
        const costKnown = isFiniteNumber(usage.cost);
        const inputTokens = Number.isSafeInteger(usage.inputTokens) ? usage.inputTokens : tokensFor(taken.bytes);
        const outputTokens = Number.isSafeInteger(usage.outputTokens)
          ? usage.outputTokens
          : Math.min(tokensFor(result.outputBytes), taken.body.max_tokens);
        const costUsd = costKnown ? usage.cost : chatUsd(inputTokens, outputTokens);
        const outcome = result.cut === null ? 'ok' : 'cut';
        meter(taken, {
          outcome,
          inputTokens: Math.min(inputTokens, ledger.MAX_METERED_TOKENS),
          outputTokens: Math.min(outputTokens, ledger.MAX_METERED_TOKENS),
          bytes: taken.bytes,
          costUsd,
          costSource: costKnown ? 'provider' : 'estimate',
        });
        safeLog('log', ledger.formatAttemptLog({
          kind: 'chat',
          outcome,
          inputTokens,
          outputTokens,
          costUsd,
          costSource: costKnown ? 'provider' : 'estimate',
          bytes: taken.bytes,
          upstreamMs: result.upstreamLatencyMs,
          upstreamStatus: result.upstreamStatus,
        }));
        if (!res.writableEnded) res.end();
        return;
      }
      settleFailure(res, taken, result, taken.bytes, finishedAt);
    } catch (_ignored) {
      try {
        if (res.headersSent) {
          if (!res.writableEnded) res.end();
        } else {
          refuse(res, 'server_error', startedAt);
        }
      } catch (_swallowed) {
        // Nothing more can be done for this response.
      }
    } finally {
      res.off('close', onClose);
      if (taken !== null) release(taken);
    }
  }

  // Steps 6 to 15 of a transcription.
  async function speech(req, res) {
    const startedAt = clock();
    let taken = null;
    try {
      taken = await admit('speech', req, res, startedAt, (raw) => {
        if (!Buffer.isBuffer(raw) || raw.length === 0) return 'invalid_request';
        const seconds = wavSeconds(raw);
        if (seconds === null) return 'unsupported_media_type';
        return { audio: raw, bytes: raw.length, seconds, boundUsd: seconds * config.usdPerAudioSecondCeiling };
      });
      if (taken === null) return;

      // 14. One upstream attempt.
      const result = await callSpeech({
        config,
        audio: taken.audio,
        format: res.locals.trialFormat,
        fetchImpl,
        now: clock,
      });
      const finishedAt = clock();

      // 15. Meter and answer.
      if (result && result.ok === true) {
        // Never less than the file holds, whatever the upstream reports.
        const seconds = Math.min(ledger.MAX_METERED_SECONDS,
          isFiniteNumber(result.seconds) ? Math.max(result.seconds, taken.seconds) : taken.seconds);
        const costKnown = isFiniteNumber(result.cost);
        const costUsd = costKnown ? result.cost : seconds * config.usdPerAudioSecondCeiling;
        meter(taken, {
          outcome: 'ok',
          seconds,
          bytes: taken.bytes,
          costUsd,
          costSource: costKnown ? 'provider' : 'estimate',
        });
        safeLog('log', ledger.formatAttemptLog({
          kind: 'speech',
          outcome: 'ok',
          seconds,
          costUsd,
          costSource: costKnown ? 'provider' : 'estimate',
          bytes: taken.bytes,
          upstreamMs: result.upstreamLatencyMs,
          upstreamStatus: result.upstreamStatus,
        }));
        respond(res, 200, result.body);
        return;
      }
      settleFailure(res, taken, result, taken.bytes, finishedAt);
    } catch (_ignored) {
      try {
        refuse(res, 'server_error', startedAt);
      } catch (_swallowed) {
        // Nothing more can be done for this response.
      }
    } finally {
      if (taken !== null) release(taken);
    }
  }

  const status = guarded((req, res) => {
    const nowMs = clock();
    const { row, endsAtMs, state } = standing(res.locals.trialKey, nowMs);
    respond(res, 200, {
      ok: true,
      state,
      usedUsd: row === null ? 0 : round6(row.usedUsd),
      limitUsd: config.usdPerId,
      days: config.days,
      startedAt: row === null ? null : new Date(row.startedAt).toISOString(),
      endsAt: endsAtMs === null ? null : new Date(endsAtMs).toISOString(),
      pausedUntil: state === 'paused' ? ledger.nextMonthStart(nowMs) : null,
      chatModel: config.chatModel,
      speechModel: config.speechModel,
    });
  });

  router.post(CONTRACT.PATHS.chat, kindOf('chat'), configGate, idGate(true), ipHashStep, limiters.chat, headerGate('chat'), chat);
  router.post(CONTRACT.PATHS.speech, kindOf('speech'), configGate, idGate(true), ipHashStep, limiters.speech, headerGate('speech'), speech);
  router.get(CONTRACT.PATHS.status, kindOf('status'), configGate, idGate(false), ipHashStep, limiters.status, status);

  // Any other method or path under /api/trial: a typed 404, never the showcase HTML.
  router.all('*', (req, res) => {
    try {
      refuse(res, 'not_found', clock());
    } catch (_swallowed) {
      // Nothing more can be done for this response.
    }
  });

  // Router-local error handler: maps only by type and status and never throws.
  router.use((fault, req, res, _next) => {
    try {
      refuse(res, parserReason(fault), clock());
    } catch (_swallowed) {
      // Nothing more can be done for this response.
    }
  });

  return router;
}

module.exports = createTrialRouter;
module.exports.createTrialRouter = createTrialRouter;
module.exports.buildChatBody = buildChatBody;
module.exports.wavSeconds = wavSeconds;
module.exports.CHAT_PASS_FIELDS = CHAT_PASS_FIELDS;
module.exports.SENTENCES = SENTENCES;
