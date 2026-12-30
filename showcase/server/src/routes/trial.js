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
 *      (and busy, once the server is stopping)
 *   2. trial ID (bearer) shape   invalid_request
 *   3. IP hashes, inline         (daily salt; never stored next to a trial key)
 *   4. per-IP request limiter    rate_limited
 *   5. the caller's origin, then Content-Type, Content-Encoding,
 *      Content-Length, format    invalid_request | unsupported_media_type | payload_too_large
 *   6. calls of this ID in flight
 *                                busy
 *   7. the trial itself          trial_expired | trial_spent
 *   8. the month's and the day's ceiling
 *                                trial_paused
 *   9. a place for a new trial ID in its network's day, in the share of the
 *      wider network around it, and in everyone's (looked up only)
 *                                new_id_limit
 *  10. room in memory for the body, then the raw body: capped, in time, checked
 *      (when the room is full, a network that holds more gives up an upload
 *      still on its way)         busy | payload_too_large | timeout | invalid_request
 *                                | unsupported_media_type
 *  11. semaphore, no queue       busy
 *  12. both ceilings again, then hold the most the call may cost against
 *      them (the call that reaches a ceiling may pass it by its own cost)
 *                                trial_paused | busy
 *  13. the same hold on the trial; a new trial ID takes its place and its days
 *      begin                     new_id_limit | trial_spent | busy
 *  14. one upstream attempt      upstream reasons, timeout
 *  15. meter the cost, let the holds go, then answer (a chat answer is passed
 *      on while it arrives, and metered when it ends)
 * GET /status answers a trial's state for an optional trial ID and writes
 * nothing but a refusal count.
 *
 * What a call is charged, to its trial and to both ceilings alike:
 *   - nothing when it was refused before the upstream, when the upstream
 *     answered with a failure, or when it could not be reached;
 *   - the cost the upstream reports for an answer, whole or not. A caller that
 *     leaves does not end the call: the answer is read to its end, so its cost
 *     is known;
 *   - an estimate from what was read, for an answer the upstream cut or that
 *     came without a cost;
 *   - an estimate of the whole call when no answer came in time, since the
 *     upstream may have run it all the same;
 *   - the hold, at the next start, for a call the server stopped in the middle
 *     of (src/trial/ledger.js, sweepHolds).
 *
 * Privacy: prompts, answers, audio and transcripts pass through memory only.
 * Nothing here logs or stores a trial ID, an IP, a prompt, an answer, audio,
 * text or an error message; the ledger keeps a hash of the trial ID with what
 * it used, and one allowlisted line per upstream attempt is logged. The
 * plaintext client IP is read in one step only, inline, and hashed with the
 * daily salt.
 */

const express = require('express');
const rateLimit = require('express-rate-limit');
const { ipKeyGenerator } = require('express-rate-limit');
const { CONTRACT } = require('../trial/contract');
const { callChat, callSpeech, MAX_REPORTED_COST_USD } = require('../trial/upstream');
const { buildChatBody, scanJson } = require('../trial/chat-request');
const ledger = require('../trial/ledger');
const { trialOriginAllowed, originKind } = require('../middleware/cors-policy');
const { hashIp, isValidUuidV4 } = require('../utils/telemetry-hash');
const { clientIp } = require('../utils/client-ip');

// Fixed log lines. What follows the '=' of the three that have one is a word
// from a fixed list or a count: never anything a caller sent.
const LOG_LEDGER_FAILED = '[trial] ledger write failed';
const LOG_SPEND_SEED_FAILED = '[trial] spend seed failed';
const LOG_BODY_REFUSED = '[trial] chat body refused rule=';
const LOG_ORIGIN_REFUSED = '[trial] origin refused kind=';
const LOG_HOLDS_CHARGED = '[trial] holds of a stopped server charged trials=';
const LOG_COST_HIGH = '[trial] reported cost above what a call can cost';
const ONE_DAY_MS = 24 * 60 * 60 * 1000;
const STATUS_REQUESTS_PER_MINUTE = 60;
// A caller that takes nothing of the answer for this long has left.
const CALLER_STALL_MS = 15000;
const BODY_TIMEOUT = Symbol('body timeout');
const BODY_CUT = Symbol('body cut');
// Whose room a body takes, and whose share of the day's new trials a new one
// takes. One customer is commonly given a whole IPv6 /48, which is 256 of the
// /56 networks the limits count by: enough of them to hold all the room in
// shares too small to be told from anyone's, or to start every new trial of the
// day three at a time. The limits themselves stay at /56, since a phone carrier
// puts many customers in one /48.
const ROOM_IPV6_PREFIX = 48;
// One such network may start this part of the new trials that every network
// together may start in a day: a tenth.
const NEWCOMER_SHARE = 10;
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
// A token is at least a byte, and a model answers about three bytes a token.
const ESTIMATE_BYTES_PER_TOKEN = 3;
// What the server adds to a chat request it rebuilds: its model, its provider
// block, the output limit and the usage switches. Far less than this.
const REBUILT_SLACK_BYTES = 1024;
// How far above its tokens' worth at the upper prices a reported cost may be
// before it is called out: rounding, and nothing else.
const COST_TOLERANCE = 1.05;
const HOLD_REASON = Object.freeze({ limit: 'new_id_limit', spent: 'trial_spent', busy: 'busy' });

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
// The same refusal when the pause may end with the day: the day's ceiling, or
// the upstream key's own limit.
const PAUSED_UNTIL_TOMORROW = 'Complimentary Credits are paused until tomorrow. Add an API key of your own to go on now.';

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

/**
 * Room for request bodies in memory: so many bytes for every call together, and
 * so many of them for one network. A body takes its place before its first byte
 * is read and keeps it until its call ends, so neither many slow uploads nor
 * many long calls can fill the machine.
 *
 * A place is as large as the upload says it will be, so a few networks that
 * send next to nothing could hold all the room and keep everyone else out. In a
 * full room an upload still on its way therefore loses its place to a network
 * that holds less: the oldest upload of the network that holds the most. That
 * network has to hold more than the asking one would, or two that hold the same
 * would cut each other in turns and neither would ever finish. A body that is
 * here is never cut, since its call may be running.
 */
function createBodyRoom(total, perNetwork) {
  let used = 0;
  // Per network: its bytes, and its places from the oldest to the newest.
  const byNetwork = new Map();

  function leave(network, place) {
    const held = byNetwork.get(network);
    if (held === undefined || !held.places.delete(place)) return;
    held.bytes -= place.bytes;
    used -= place.bytes;
    if (held.places.size === 0) byNetwork.delete(network);
  }

  /**
   * The places to cut so that `needed` bytes come free for a network that would
   * then hold `share`, or null when they would not. Its own are never among
   * them: it holds no more than that itself.
   */
  function placesToCut(share, needed) {
    const others = [];
    for (const held of byNetwork.values()) {
      const arriving = Array.from(held.places).filter((place) => place.cut !== null);
      if (arriving.length > 0) others.push({ bytes: held.bytes, arriving });
    }
    const chosen = [];
    let freed = 0;
    while (freed < needed) {
      let most = null;
      for (const other of others) {
        if (other.arriving.length > 0 && (most === null || other.bytes > most.bytes)) most = other;
      }
      if (most === null || most.bytes <= share) return null;
      const place = most.arriving.shift();
      most.bytes -= place.bytes;
      freed += place.bytes;
      chosen.push(place);
    }
    return chosen;
  }

  return {
    /**
     * A place for a body of so many bytes, or null when there is none. While
     * the body is on its way, `cut` is what ends its upload; it is null before
     * and after. `leave` gives the place back, and may be called again.
     */
    take(network, bytes) {
      const held = byNetwork.get(network) || { bytes: 0, places: new Set() };
      const share = held.bytes + bytes;
      if (share > perNetwork) return null;
      const toCut = placesToCut(share, used + bytes - total);
      if (toCut === null) return null;
      for (const each of toCut) {
        const { cut } = each;
        each.leave();
        cut();
      }
      const place = { bytes, cut: null, leave: () => leave(network, place) };
      if (bytes > 0) {
        held.bytes = share;
        held.places.add(place);
        byNetwork.set(network, held);
        used += bytes;
      }
      return place;
    },
    get used() {
      return used;
    },
    get networks() {
      return byNetwork.size;
    },
  };
}

/**
 * How many new trials each network has begun on a UTC day, so that one of them
 * cannot take every place the day has for all. In memory only: a restart gives
 * each its share again, but not the day more places, since the ledger counts
 * those (src/trial/ledger.js, newIdsOn).
 */
function createNewcomers(perNetwork) {
  const begun = new Map();
  let newest = '';
  const keyOf = (day, network) => day + ' ' + network;
  return {
    full(day, network) {
      return (begun.get(keyOf(day, network)) || 0) >= perNetwork;
    },
    /**
     * Count one more. The first of a later day drops the days before it. One of
     * an earlier day, whose body came across midnight, drops nothing: today's
     * counts would be lost with it.
     */
    add(day, network) {
      if (day > newest) {
        begun.clear();
        newest = day;
      }
      const key = keyOf(day, network);
      begun.set(key, (begun.get(key) || 0) + 1);
    },
    get size() {
      return begun.size;
    },
  };
}

function isFiniteNumber(value) {
  return typeof value === 'number' && Number.isFinite(value);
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
    && isPrice(config.dailyUsdCap)
    && isCount(config.ipDailyNewIds) && isCount(config.dailyNewIds)
    && isCount(config.chatRequestsPerMinute) && isCount(config.speechRequestsPerMinute)
    && isCount(config.maxChatBytes) && isCount(config.maxAudioBytes)
    && isCount(config.maxInflightBytes) && isCount(config.bodyReadTimeoutMs)
    && isCount(config.maxOutputTokens) && isCount(config.maxContextTokens)
    && isCount(config.maxConcurrency) && isCount(config.maxPerId)
    && isPrice(config.inputUsdPerMtokCeiling) && isPrice(config.outputUsdPerMtokCeiling)
    && isPrice(config.usdPerAudioSecondCeiling);
}

function baseType(contentType) {
  return typeof contentType === 'string' ? contentType.split(';')[0].trim().toLowerCase() : '';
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

/**
 * @param {object} deps
 * @param {object} deps.db - the server's database
 * @param {object} deps.config - the trial config (src/trial/config.js)
 * @param {Function} [deps.fetchImpl] - fetch, for the upstream calls
 * @param {Function} [deps.now] - the clock, in epoch ms
 * @param {object} [deps.log] - where the fixed log lines go
 * @param {number} [deps.callerStallMs] - how long a caller may take nothing of an answer (tests shorten it)
 * @returns the router, with drain(ms) and load() for the server's shutdown and the tests
 */
function createTrialRouter({ db, config, fetchImpl, now = Date.now, log = console, callerStallMs } = {}) {
  const router = express.Router();
  const servable = isServable(config);
  const stallMs = isCount(callerStallMs) ? callerStallMs : CALLER_STALL_MS;
  const semaphores = {
    chat: createSemaphore(servable ? config.maxConcurrency : 1),
    speech: createSemaphore(servable ? config.maxConcurrency : 1),
  };
  // Calls in flight per trial key and kind.
  const inFlight = { chat: new Map(), speech: new Map() };
  const largest = { chat: servable ? config.maxChatBytes : 1, speech: servable ? config.maxAudioBytes : 1 };
  const parsers = {
    chat: express.raw({ type: () => true, limit: largest.chat, inflate: false }),
    speech: express.raw({ type: () => true, limit: largest.speech, inflate: false }),
  };
  // Room for request bodies. Never less than one body of the largest kind, or
  // a setting below it would refuse that kind for good.
  const largestBody = Math.max(largest.chat, largest.speech);
  const bodyRoom = servable ? Math.max(config.maxInflightBytes, largestBody) : largestBody;
  const bodies = createBodyRoom(bodyRoom, Math.max(largestBody, Math.floor(bodyRoom / 3)));
  // One wide network's share of the day's new trials. Never below what the
  // narrow one inside it may start, or this would be the stricter limit.
  const newcomers = createNewcomers(servable
    ? Math.max(config.ipDailyNewIds, Math.floor(config.dailyNewIds / NEWCOMER_SHARE))
    : 1);

  // The month's spend accumulator, seeded from the ledger's cap accrual and
  // moved by every call that may have been billed. A failed seed is not
  // cached: the next request retries it, as in the Jev gateway.
  let spend = { month: null, usd: 0, seeded: false };

  // The UTC day's, moved by the same calls. No daily total is stored: after a
  // restart it is seeded with what the trials begun that day have used, which
  // is all of the day's spend for trials started to use it up.
  let daySpend = { day: null, usd: 0, seeded: false };

  // What the calls at the upstream may still cost, at the upper price bound.
  // Each is counted in `spend` only once its price is known, so without this
  // those side by side could pass a ceiling together.
  let heldUsd = 0;

  // Calls that hold what they may cost and are not yet answered, and who waits
  // for there to be none (drain). A request still being read or checked is not
  // one: nothing is lost with it. Once the server is stopping, no new call is
  // admitted, so there can only be fewer.
  let active = 0;
  let draining = false;
  const idleWaiters = [];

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

  function daySpendFor(nowMs) {
    const day = ledger.dayUtcKey(nowMs);
    if (daySpend.day !== day) daySpend = { day, usd: 0, seeded: false };
    if (!daySpend.seeded) {
      let seeded;
      try {
        seeded = ledger.usedByTrialsSince(db, Date.parse(day + 'T00:00:00.000Z'));
      } catch (_ignored) {
        safeLog('warn', LOG_SPEND_SEED_FAILED);
        return daySpend;
      }
      if (isFiniteNumber(seeded) && seeded > 0) daySpend.usd += seeded;
      daySpend.seeded = true;
    }
    return daySpend;
  }

  /** Count what a call was charged in the month and the day it was admitted in. */
  function accrue(taken, usd) {
    if (!isFiniteNumber(usd) || !(usd > 0)) return;
    if (spend.month === taken.month) spend.usd += usd;
    if (daySpend.day === taken.day) daySpend.usd += usd;
  }

  /** The pause every trial is in, or null: until the next month when the month's ceiling is spent, else the next UTC day. */
  function pauseOf(nowMs) {
    if (spendFor(ledger.monthKey(nowMs)).usd >= config.monthlyUsdCap) {
      return { until: ledger.nextMonthStart(nowMs), daily: false };
    }
    if (daySpendFor(nowMs).usd >= config.dailyUsdCap) return { until: ledger.nextUtcMidnight(nowMs), daily: true };
    return null;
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

  // `pause` is the pause a trial_paused refusal reports (pauseOf). Without one
  // the upstream key's own limit is spent. When that limit resets is not known
  // here, so the pause ends when it can at the earliest, with the UTC day:
  // clients keep the time they are given, and one that is too late would hold
  // them back from a key that works again.
  function resetsAtFor(reason, nowMs, pause) {
    if (reason === 'trial_paused') return pause ? pause.until : ledger.nextUtcMidnight(nowMs);
    if (reason === 'new_id_limit') return ledger.nextUtcMidnight(nowMs);
    return null;
  }

  function refusalBody(reason, nowMs, pause) {
    const status = statusFor(reason);
    const sentence = reason === 'trial_paused' && (!pause || pause.daily) ? PAUSED_UNTIL_TOMORROW : SENTENCES[reason];
    return {
      ok: false,
      reason,
      httpStatus: status,
      resetsAt: resetsAtFor(reason, nowMs, pause),
      retryAfterMs: Object.prototype.hasOwnProperty.call(RETRY_AFTER_MS, reason) ? RETRY_AFTER_MS[reason] : null,
      error: {
        message: CONTRACT.ERROR_PREFIX + reason + ' ' + sentence,
        type: CONTRACT.ERROR_TYPE,
        code: reason,
      },
    };
  }

  /** A typed refusal plus one bounded counter for the month, kind and reason. */
  function refuse(res, reason, nowMs, pause) {
    if (res.headersSent) return false;
    const known = CONTRACT.GATEWAY_REASONS.includes(reason) ? reason : 'server_error';
    let body;
    try {
      body = refusalBody(known, nowMs, pause);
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

  // 1, once the server is stopping: no new call starts, and the caller's
  // connection is let go so its next request finds the new server.
  const openGate = guarded((req, res, next) => {
    if (!draining) {
      next();
      return;
    }
    res.set('Connection', 'close');
    refuse(res, 'busy', clock());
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

  // 3. The daily-salted IP hashes: the only place this router reads the client
  // IP. One is of the network the limits count by, the other of the wider one
  // whose room a body takes and whose share a new trial takes. The second is
  // kept in memory only.
  const ipHashStep = guarded((req, res, next) => {
    res.locals.trialIpHash = hashIp(ipKeyGenerator(clientIp(req)), db);
    res.locals.trialRoomHash = hashIp(ipKeyGenerator(clientIp(req), ROOM_IPV6_PREFIX), db);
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

  // 5. The caller's origin: an extension's pages, or none at all (the Android
  // app). A browser sends its page's origin with every such request, so a web
  // page is refused here as well as by the CORS policy (src/middleware/
  // cors-policy.js), after the limiter so its refusals are bounded too.
  const originGate = guarded((req, res, next) => {
    const origin = req.get('Origin');
    if (trialOriginAllowed(origin)) {
      next();
      return;
    }
    safeLog('warn', LOG_ORIGIN_REFUSED + originKind(origin));
    refuse(res, 'invalid_request', clock());
  });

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

  /**
   * Read the capped raw body into its place. Rejects with BODY_TIMEOUT when it
   * does not arrive in time, and with BODY_CUT when its place went to another
   * network.
   */
  function readBody(kind, req, res, place) {
    return new Promise((resolve, reject) => {
      let settled = false;
      const settle = (error) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        place.cut = null;
        if (error) reject(error);
        else resolve();
      };
      const timer = setTimeout(() => settle(BODY_TIMEOUT), config.bodyReadTimeoutMs);
      place.cut = () => settle(BODY_CUT);
      parsers[kind](req, res, settle);
    });
  }

  /** After the answer the connection is closed: what is left of the body is not waited for. */
  function hangUpAfter(req, res) {
    res.set('Connection', 'close');
    const cut = () => {
      clearTimeout(timer);
      req.destroy();
    };
    const timer = setTimeout(cut, 2000);
    if (typeof timer.unref === 'function') timer.unref();
    res.once('finish', cut);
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
   * it ends, its state, and the pause in force if any. A spent ceiling, the
   * month's or the day's, pauses a trial that could otherwise run; one that is
   * over stays over.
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
    const pause = pauseOf(nowMs);
    if (pause !== null && !CONTRACT.OVER_STATES.includes(state)) state = 'paused';
    return { row, endsAtMs, state, pause };
  }

  const OVER_REASON = Object.freeze({ expired: 'trial_expired', spent: 'trial_spent', paused: 'trial_paused' });

  /** Tokens for a number of bytes when nobody counted them. */
  const tokensFor = (bytes) => Math.ceil(bytes / ESTIMATE_BYTES_PER_TOKEN);

  /** The same for a request: an answer came, so it fitted the model's window. */
  const inputTokensFor = (bytes) => Math.min(tokensFor(bytes), config.maxContextTokens);

  /** USD for tokens at the upper prices. */
  const chatUsd = (inputTokens, outputTokens) => (inputTokens * config.inputUsdPerMtokCeiling
    + outputTokens * config.outputUsdPerMtokCeiling) / 1e6;

  /**
   * Steps 6 to 13, shared by both kinds. Returns what the call holds, for
   * `release` to let go of, or null once a refusal has been sent. `prepare`
   * checks the body and returns { bytes, boundUsd, estimateUsd, ... } or a
   * reason.
   */
  async function admit(kind, req, res, startedAt, prepare) {
    const trialKey = res.locals.trialKey;
    const network = res.locals.trialIpHash;
    const wideNetwork = res.locals.trialRoomHash;
    const taken = {
      kind,
      trialKey,
      res,
      counted: false,
      acquired: false,
      admitted: false,
      place: null,
      holdUsd: 0,
      trialHoldUsd: 0,
      bytes: 0,
      month: ledger.monthKey(startedAt),
      day: ledger.dayUtcKey(startedAt),
    };
    let nowMs = startedAt;
    const fail = (reason, pause) => {
      try {
        refuse(res, reason, nowMs, pause);
      } finally {
        release(taken);
      }
      return null;
    };

    try {
      // 6. A few calls per trial ID at a time: a run, its summary, the words being spoken.
      if (draining) return fail('busy');
      const running = inFlight[kind].get(trialKey) || 0;
      if (running >= config.maxPerId) return fail('busy');
      inFlight[kind].set(trialKey, running + 1);
      taken.counted = true;

      // 7 and 8. The trial itself, then the ceilings across every trial.
      const { row, state, pause } = standing(trialKey, startedAt);
      if (Object.prototype.hasOwnProperty.call(OVER_REASON, state)) return fail(OVER_REASON[state], pause);

      // 9. A trial ID never seen counts against its network's daily allowance of
      // new IDs, against the share of the wider network around it, and against
      // the day's for every network. Its place is taken in step 13: a request
      // refused before the upstream must not keep other installs out, nor start
      // anyone's days.
      const newcomer = {
        trialKey,
        dayUtc: taken.day,
        ipHash: network,
        maxNewIds: config.ipDailyNewIds,
        maxNewIdsAll: config.dailyNewIds,
        nowMs: Math.floor(startedAt),
      };
      if (row === null && (newcomers.full(newcomer.dayUtc, wideNetwork)
        || ledger.peekTrialId(db, newcomer) === 'limit')) return fail('new_id_limit');

      // 10. Room in memory for the body, then the body itself: capped, in time, checked.
      const declared = Number(req.get('Content-Length'));
      const room = Number.isSafeInteger(declared) && declared >= 0 ? declared : largest[kind];
      taken.place = bodies.take(wideNetwork, room);
      if (taken.place === null) return fail('busy');
      try {
        await readBody(kind, req, res, taken.place);
      } catch (fault) {
        if (fault === BODY_TIMEOUT || fault === BODY_CUT) {
          hangUpAfter(req, res);
          return fail(fault === BODY_CUT ? 'busy' : 'timeout');
        }
        return fail(parserReason(fault));
      }
      // The body may have come across a UTC midnight. From here on the call is
      // of the day and the month it is admitted in: with the time it began at,
      // the day's total would go back to yesterday's and lose what today has
      // spent, and a refusal would name a time that has passed.
      nowMs = clock();
      taken.month = ledger.monthKey(nowMs);
      taken.day = ledger.dayUtcKey(nowMs);
      // The server may have begun to stop while the body came. A call that
      // started now could outlast the stop: it would be cut, and charged all it
      // was held for. Its caller is sent to the next server instead.
      if (draining) {
        res.set('Connection', 'close');
        return fail('busy');
      }
      const prepared = prepare(req.body);
      // What goes upstream was built from the body; the body itself is not kept.
      req.body = undefined;
      if (typeof prepared === 'string') return fail(prepared);
      taken.bytes = prepared.bytes;

      // 11. Bounded upstream concurrency, no queue.
      if (!semaphores[kind].tryAcquire()) return fail('busy');
      taken.acquired = true;

      // 12. Both ceilings once more, now that the body is here. One that was
      // spent meanwhile pauses this call as it would any other. One that is
      // not spent may be passed by the last call's own cost, as a trial's
      // allowance may: were a call refused for not fitting under it, the
      // ceiling would never be reached, and a trial that the status calls
      // active would be told it is paused. What the calls at the upstream hold
      // counts as spent until they settle, which they may do lower: that is
      // worth a retry.
      const spent = pauseOf(nowMs);
      if (spent !== null) return fail('trial_paused', spent);
      if (spendFor(taken.month).usd + heldUsd >= config.monthlyUsdCap
        || daySpendFor(nowMs).usd + heldUsd >= config.dailyUsdCap) return fail('busy');
      taken.holdUsd = prepared.boundUsd;
      heldUsd += taken.holdUsd;

      // 13. The same hold on the trial, so its calls side by side cannot pass its
      // allowance together. A new trial ID takes its place here, and others
      // from its network may have taken the last one meanwhile. Its place is one
      // of the day its network's hash is from; its days begin now. Another call
      // of the same ID may have taken it already, so its row is looked up again.
      const begins = row === null && ledger.trialRow(db, trialKey) === null;
      if (begins && newcomers.full(newcomer.dayUtc, wideNetwork)) return fail('new_id_limit');
      const held = ledger.holdForCall(db, Object.assign({ holdUsd: prepared.boundUsd, usdPerId: config.usdPerId },
        newcomer, { nowMs: Math.floor(nowMs) }));
      if (held !== 'held') return fail(Object.prototype.hasOwnProperty.call(HOLD_REASON, held) ? HOLD_REASON[held] : 'server_error');
      if (begins) newcomers.add(newcomer.dayUtc, wideNetwork);
      taken.trialHoldUsd = prepared.boundUsd;
      // From here on the upstream may bill the call, so a stop waits for it.
      taken.admitted = true;
      active += 1;

      return Object.assign(taken, prepared);
    } catch (_ignored) {
      return fail('server_error');
    }
  }

  /**
   * Tell `done` when a connection closes. One listener serves a connection,
   * however many requests were written to it at once. Returns how to stop
   * waiting.
   */
  const closing = new WeakMap();
  function whenClosed(socket, done) {
    let waiting = closing.get(socket);
    if (waiting === undefined) {
      waiting = new Set();
      closing.set(socket, waiting);
      socket.once('close', () => {
        closing.delete(socket);
        for (const each of Array.from(waiting)) each();
      });
    }
    waiting.add(done);
    return () => { waiting.delete(done); };
  }

  /**
   * One call fewer is in flight once its answer has gone out, or cannot. The
   * connection is watched as well as the response: a response that waits its
   * turn behind another on the same connection hears nothing when that
   * connection closes.
   */
  function leave(res) {
    const socket = res.req && res.req.socket ? res.req.socket : null;
    let left = false;
    let forget = null;
    const done = () => {
      if (left) return;
      left = true;
      res.off('finish', done);
      res.off('close', done);
      if (forget !== null) forget();
      active = Math.max(0, active - 1);
      if (active === 0) for (const waiter of idleWaiters.splice(0)) waiter();
    };
    if (!res.writableEnded || res.writableFinished || res.destroyed || (socket !== null && socket.destroyed)) {
      done();
      return;
    }
    res.once('finish', done);
    res.once('close', done);
    if (socket !== null) forget = whenClosed(socket, done);
  }

  function release(taken) {
    // A hold nothing settled: something failed between the hold and the
    // meter. The upstream may have run the call, so it is charged.
    if (taken.trialHoldUsd > 0) {
      settleFailure(null, taken, { reason: 'server_error' }, taken.bytes, null, taken.trialHoldUsd);
    }
    // Sums of fractions leave a remainder; a hold that small is none.
    heldUsd -= taken.holdUsd;
    if (heldUsd < 1e-9) heldUsd = 0;
    taken.holdUsd = 0;
    if (taken.place !== null) taken.place.leave();
    taken.place = null;
    if (taken.acquired) semaphores[taken.kind].release();
    taken.acquired = false;
    if (taken.counted) {
      const running = (inFlight[taken.kind].get(taken.trialKey) || 1) - 1;
      if (running > 0) inFlight[taken.kind].set(taken.trialKey, running);
      else inFlight[taken.kind].delete(taken.trialKey);
    }
    taken.counted = false;
    if (taken.admitted) leave(taken.res);
    taken.admitted = false;
  }

  /**
   * A failed attempt: counted, and charged only when it may have been billed.
   * That is a call this server gave up waiting for (`timedOut`): the upstream
   * may have run it all the same, so the trial and both ceilings are charged an
   * estimate of the whole of it. A timeout the upstream reports, as a 408 or in
   * an error envelope, is a failure like any other. `chargeUsd` says otherwise
   * for a call nothing settled.
   */
  function settleFailure(res, taken, result, bytes, finishedAt, chargeUsd) {
    const reason = result && CONTRACT.GATEWAY_REASONS.includes(result.reason) ? result.reason : 'server_error';
    let capUsd = chargeUsd;
    if (capUsd === undefined) capUsd = result && result.timedOut === true ? taken.estimateUsd : 0;
    const holdUsd = taken.trialHoldUsd;
    taken.trialHoldUsd = 0;
    accrue(taken, capUsd);
    try {
      ledger.recordAttemptFailure(db, {
        month: taken.month, kind: taken.kind, outcome: reason, bytes, capUsd, trialKey: taken.trialKey, holdUsd,
      });
    } catch (_ignored) {
      safeLog('warn', LOG_LEDGER_FAILED);
    }
    safeLog('log', ledger.formatAttemptLog({
      kind: taken.kind,
      outcome: reason,
      bytes,
      costUsd: capUsd > 0 ? capUsd : undefined,
      costSource: capUsd > 0 ? 'estimate' : undefined,
      upstreamMs: result ? result.upstreamLatencyMs : null,
      upstreamStatus: result ? result.upstreamStatus : null,
    }));
    if (res !== null) respond(res, statusFor(reason), refusalBody(reason, finishedAt));
  }

  /**
   * Charge a call that was answered, and let its hold go, in one write. Should
   * that write fail, the hold stays on the trial's row: it counts against the
   * trial until the next start, which charges it (sweepHolds).
   */
  function meter(taken, entry) {
    accrue(taken, entry.costUsd);
    const holdUsd = taken.trialHoldUsd;
    taken.trialHoldUsd = 0;
    try {
      ledger.meterUse(db, Object.assign({
        trialKey: taken.trialKey, month: taken.month, kind: taken.kind, capUsd: entry.costUsd, holdUsd,
      }, entry));
    } catch (_ignored) {
      safeLog('warn', LOG_LEDGER_FAILED);
    }
  }

  // Steps 6 to 15 of a chat completion.
  async function chat(req, res) {
    const startedAt = clock();
    let taken = null;
    // A caller that leaves does not end its call: the upstream bills what it
    // has begun, so the answer is read to its end and metered at its cost.
    let callerGone = false;
    const onClose = () => {
      if (!res.writableFinished) callerGone = true;
    };
    res.on('close', onClose);
    try {
      taken = await admit('chat', req, res, startedAt, (raw) => {
        const refused = (rule) => {
          safeLog('warn', LOG_BODY_REFUSED + rule);
          return 'invalid_request';
        };
        if (!Buffer.isBuffer(raw) || raw.length === 0) return refused('body');
        const tooMuch = scanJson(raw);
        if (tooMuch !== null) return refused(tooMuch);
        let parsed;
        try {
          parsed = JSON.parse(raw.toString('utf8'));
        } catch (_ignored) {
          return refused('json');
        }
        const built = buildChatBody(parsed, config);
        if (typeof built.refused === 'string') return refused(built.refused);
        const maxTokens = built.body.max_tokens;
        // Serialised here, once: the parsed request does not outlive this function.
        const payload = Buffer.from(JSON.stringify(built.body), 'utf8');
        // What is rebuilt is what was sent, less what was dropped, plus the few
        // fields the server sets. A body that comes out larger was written to
        // grow (bytes that are no UTF-8 are three bytes each read and written
        // again, a number written as 1e20 is twenty-one digits), and would
        // take more room than it was given.
        if (payload.length > raw.length + REBUILT_SLACK_BYTES) return refused('size');
        return {
          payload,
          maxTokens,
          bytes: raw.length,
          // The most this call may cost: a token for every byte up to the
          // model's window, and every output token it may write.
          boundUsd: chatUsd(Math.min(raw.length, config.maxContextTokens), maxTokens),
          // What it cost when nobody can say: the request at a token for three
          // bytes, and every output token it may write.
          estimateUsd: chatUsd(inputTokensFor(raw.length), maxTokens),
        };
      });
      if (taken === null) return;

      // 14. One upstream attempt; the answer goes out as it arrives, to a
      // caller that is still there.
      const sink = {
        start(contentType) {
          if (callerGone || res.destroyed || res.headersSent) return;
          res.status(200);
          res.set('Content-Type', contentType === 'text/event-stream' ? contentType : contentType + '; charset=utf-8');
          res.set('Cache-Control', 'no-store');
          res.set('X-Accel-Buffering', 'no');
          res.flushHeaders();
        },
        write(chunk) {
          if (callerGone || res.writableEnded) return undefined;
          if (res.destroyed) {
            callerGone = true;
            return undefined;
          }
          if (res.write(chunk)) return undefined;
          // The caller reads slower than the answer comes. It is waited for,
          // but not for long: one that takes nothing has left.
          return new Promise((resolve) => {
            const done = () => {
              clearTimeout(stall);
              res.off('drain', done);
              res.off('close', done);
              resolve();
            };
            const stall = setTimeout(() => {
              callerGone = true;
              res.destroy();
              done();
            }, stallMs);
            res.once('drain', done);
            res.once('close', done);
          });
        },
      };
      const call = callChat({
        config,
        payload: taken.payload,
        stream: true,
        sink,
        sessionId: req.get('x-session-id'),
        fetchImpl,
        now: clock,
      });
      // The request is the upstream call's now, and is not kept here while the
      // answer comes. Its room stays taken until the call ends.
      taken.payload = null;
      const result = await call;
      const finishedAt = clock();

      // 15. Meter and finish.
      if (result && result.ok === true) {
        const usage = result.usage || {};
        const costKnown = isFiniteNumber(usage.cost);
        // The price ceiling that went upstream bounds what a token costs, so a
        // cost above its own tokens' worth is a charge for something else: the
        // sign of a paid feature the allowlist let through. Without the token
        // counts, the most the call was held for is the measure.
        if (costKnown) {
          const counted = Number.isSafeInteger(usage.inputTokens) && Number.isSafeInteger(usage.outputTokens);
          const most = counted ? chatUsd(usage.inputTokens, usage.outputTokens) * COST_TOLERANCE : taken.boundUsd;
          if (usage.cost > most) safeLog('warn', LOG_COST_HIGH);
        }
        const inputTokens = Number.isSafeInteger(usage.inputTokens) ? usage.inputTokens : inputTokensFor(taken.bytes);
        const outputTokens = Number.isSafeInteger(usage.outputTokens)
          ? usage.outputTokens
          : Math.min(tokensFor(result.outputBytes), taken.maxTokens);
        const costUsd = costKnown ? usage.cost : chatUsd(inputTokens, outputTokens);
        const outcome = result.cut === null && !callerGone ? 'ok' : 'cut';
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
        // A recording costs by its length, so the most it may cost is also the
        // estimate when no answer says.
        const boundUsd = seconds * config.usdPerAudioSecondCeiling;
        return { audio: raw, bytes: raw.length, seconds, boundUsd, estimateUsd: boundUsd };
      });
      if (taken === null) return;

      // 14. One upstream attempt.
      const call = callSpeech({
        config,
        audio: taken.audio,
        format: res.locals.trialFormat,
        fetchImpl,
        now: clock,
      });
      // As for a chat request: the recording is the upstream call's now.
      taken.audio = null;
      const result = await call;
      const finishedAt = clock();

      // 15. Meter and answer.
      if (result && result.ok === true) {
        // Never less than the file holds, whatever the upstream reports.
        const seconds = Math.min(ledger.MAX_METERED_SECONDS,
          isFiniteNumber(result.seconds) ? Math.max(result.seconds, taken.seconds) : taken.seconds);
        const costKnown = isFiniteNumber(result.cost);
        if (costKnown && result.cost > MAX_REPORTED_COST_USD) safeLog('warn', LOG_COST_HIGH);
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
    const { row, endsAtMs, state, pause } = standing(res.locals.trialKey, nowMs);
    respond(res, 200, {
      ok: true,
      state,
      usedUsd: row === null ? 0 : round6(row.usedUsd),
      limitUsd: config.usdPerId,
      days: config.days,
      startedAt: row === null ? null : new Date(row.startedAt).toISOString(),
      endsAt: endsAtMs === null ? null : new Date(endsAtMs).toISOString(),
      pausedUntil: state === 'paused' ? pause.until : null,
      chatModel: config.chatModel,
      speechModel: config.speechModel,
    });
  });

  // What a server that stopped in the middle of its calls left held is charged
  // now, before any call is admitted.
  if (servable) {
    try {
      const swept = ledger.sweepHolds(db, ledger.monthKey(clock()));
      if (swept.trials > 0) safeLog('warn', LOG_HOLDS_CHARGED + swept.trials);
    } catch (_ignored) {
      safeLog('warn', LOG_LEDGER_FAILED);
    }
  }

  router.post(CONTRACT.PATHS.chat, kindOf('chat'), configGate, openGate, idGate(true), ipHashStep, limiters.chat,
    originGate, headerGate('chat'), chat);
  router.post(CONTRACT.PATHS.speech, kindOf('speech'), configGate, openGate, idGate(true), ipHashStep, limiters.speech,
    originGate, headerGate('speech'), speech);
  router.get(CONTRACT.PATHS.status, kindOf('status'), configGate, idGate(false), ipHashStep, limiters.status,
    originGate, status);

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

  /**
   * For the server's shutdown: admit no more calls, and wait for the admitted
   * ones to be answered and metered. A request whose body is still coming is
   * not waited for: it would be refused once it is here, and a slow one could
   * use up all the time there is. Resolves true once there are none, or false
   * when `ms` passed first; what those still hold is charged at the next start.
   */
  router.drain = (ms) => {
    draining = true;
    if (active === 0) return Promise.resolve(true);
    return new Promise((resolve) => {
      const idle = () => {
        clearTimeout(timer);
        resolve(true);
      };
      const timer = setTimeout(() => {
        const at = idleWaiters.indexOf(idle);
        if (at >= 0) idleWaiters.splice(at, 1);
        resolve(false);
      }, ms);
      idleWaiters.push(idle);
    });
  };

  /** What the router holds right now: calls admitted and not yet answered, the bytes of every request's body, the calls' holds. */
  router.load = () => ({ calls: active, bodyBytes: bodies.used, networks: bodies.networks, heldUsd });

  return router;
}

module.exports = createTrialRouter;
module.exports.createTrialRouter = createTrialRouter;
module.exports.buildChatBody = buildChatBody;
module.exports.createBodyRoom = createBodyRoom;
module.exports.createNewcomers = createNewcomers;
module.exports.wavSeconds = wavSeconds;
module.exports.SENTENCES = SENTENCES;
module.exports.PAUSED_UNTIL_TOMORROW = PAUSED_UNTIL_TOMORROW;
