'use strict';

/**
 * Hosted voice transcription: /api/stt (PUBLIC, no auth).
 *
 * The extension's side panel posts one short recording here; the server
 * forwards it to OpenRouter's Whisper endpoint with its own key and meters the
 * seconds against a free monthly allowance per voice ID. After that, or on any
 * refusal, the extension falls back to the browser's own speech recognition.
 *
 * POST /transcribe, in order (every step before the body read uses headers only):
 *   1. config gate              disabled | not_configured
 *   2. voice ID header shape    invalid_request
 *   3. IP hash, once, inline    (daily salt; never stored next to a voice key)
 *   4. per-IP request limiter   rate_limited
 *   5. Content-Type, Content-Encoding, Content-Length
 *                               unsupported_media_type | payload_too_large
 *   6. per-voice single flight  busy
 *   7. monthly spend ceiling    spend_cap_reached
 *   8. per-voice monthly quota  quota_exhausted
 *   9. a place for a new voice ID in its network's day (looked up only)
 *                               new_id_limit
 *  10. raw body, capped         payload_too_large | invalid_request
 *  11. semaphore, no queue      busy
 *  12. hold the most it may cost
 *                               spend_cap_reached | busy
 *  13. take the new voice ID's place
 *                               new_id_limit
 *  14. one upstream attempt     upstream reasons, timeout
 *  15. meter seconds and spend, let the hold go, then answer
 * GET /quota answers the allowance for an optional voice ID and writes nothing.
 *
 * Privacy: the audio and the transcript pass through memory only. Nothing
 * here logs or stores a voice ID, an IP, audio, text or an error message; the
 * ledger keeps a hash of the voice ID with seconds, and one allowlisted line
 * per upstream attempt is logged. The plaintext client IP is read exactly
 * once, inline, and hashed with the daily salt.
 */

const express = require('express');
const rateLimit = require('express-rate-limit');
const { ipKeyGenerator } = require('express-rate-limit');
const { CONTRACT } = require('../stt/contract');
const { callTranscription } = require('../stt/upstream');
const ledger = require('../stt/ledger');
const { hashIp, isValidUuidV4 } = require('../utils/telemetry-hash');
const { clientIp } = require('../utils/client-ip');

const LOG_LEDGER_FAILED = '[stt] ledger write failed';
const LOG_SPEND_SEED_FAILED = '[stt] spend seed failed';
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

function isServable(config) {
  return config !== null && typeof config === 'object' && config.status === 'ok'
    && typeof config.apiKey === 'string' && config.apiKey.length > 0
    && Number.isSafeInteger(config.freeSecondsPerMonth) && config.freeSecondsPerMonth > 0
    && Number.isSafeInteger(config.maxClipBytes) && config.maxClipBytes > 0
    && Number.isSafeInteger(config.maxConcurrency) && config.maxConcurrency > 0
    && Number.isSafeInteger(config.ipRequestsPerMinute) && config.ipRequestsPerMinute > 0
    && Number.isSafeInteger(config.ipDailyNewIds) && config.ipDailyNewIds > 0
    && isFiniteNumber(config.monthlyUsdCap) && config.monthlyUsdCap > 0
    && isFiniteNumber(config.usdPerSecondCeiling) && config.usdPerSecondCeiling > 0;
}

/** The upstream format for a request Content-Type, or null. Parameters are ignored. */
function formatFor(contentType) {
  if (typeof contentType !== 'string') return null;
  const base = contentType.split(';')[0].trim().toLowerCase();
  return Object.prototype.hasOwnProperty.call(CONTRACT.AUDIO_TYPES, base) ? CONTRACT.AUDIO_TYPES[base] : null;
}

function round2(value) {
  return Math.round(value * 100) / 100;
}

function createSttRouter({ db, config, fetchImpl, now = Date.now, log = console } = {}) {
  const router = express.Router();
  const servable = isServable(config);
  const semaphore = createSemaphore(servable ? config.maxConcurrency : 1);
  const inFlightVoices = new Set();
  const rawParser = express.raw({
    type: () => true,
    limit: servable ? config.maxClipBytes : 1,
    inflate: false,
  });

  // The month's spend accumulator, seeded from the ledger's cap accrual and
  // moved by every attempt that may have been billed. A failed seed is not
  // cached: the next request retries it, as in the Jev gateway.
  let spend = { month: null, usd: 0, seeded: false };

  // What the recordings at the upstream may still cost, at the upper price
  // bound. Each is counted in `spend` only once its price is known, so without
  // this those side by side could pass the ceiling together.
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

  /** The only code that writes to the response. Sends nothing once headers are out. */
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
    if (reason === 'quota_exhausted' || reason === 'spend_cap_reached') return ledger.resetsAt(nowMs);
    if (reason === 'new_id_limit') return ledger.nextUtcMidnight(nowMs);
    return null;
  }

  /** A typed refusal plus one bounded counter for the month and reason. */
  function refuse(res, reason, nowMs) {
    if (res.headersSent) return false;
    const known = CONTRACT.GATEWAY_REASONS.includes(reason) ? reason : 'server_error';
    const status = statusFor(known);
    let resetsAt = null;
    try {
      resetsAt = resetsAtFor(known, nowMs);
      ledger.recordRefusal(db, { month: ledger.monthKey(nowMs), outcome: known });
    } catch (_ignored) {
      safeLog('warn', LOG_LEDGER_FAILED);
    }
    return respond(res, status, {
      ok: false,
      reason: known,
      httpStatus: status,
      resetsAt,
      retryAfterMs: Object.prototype.hasOwnProperty.call(RETRY_AFTER_MS, known) ? RETRY_AFTER_MS[known] : null,
    });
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

  // 2. The voice ID header: required for /transcribe, optional for /quota.
  function voiceIdGate(required) {
    return guarded((req, res, next) => {
      const value = req.get(CONTRACT.VOICE_ID_HEADER);
      if (value === undefined && !required) {
        res.locals.sttVoiceKey = null;
        next();
        return;
      }
      if (!isValidUuidV4(value)) {
        refuse(res, 'invalid_request', clock());
        return;
      }
      res.locals.sttVoiceKey = ledger.voiceKeyFor(value);
      next();
    });
  }

  // 3. The daily-salted IP hash: the only place this router reads the client IP.
  const ipHashStep = guarded((req, res, next) => {
    res.locals.sttIpHash = hashIp(ipKeyGenerator(clientIp(req)), db);
    next();
  });

  // 4. Per-IP request rate, keyed by the hash from step 3.
  const limiter = rateLimit({
    windowMs: 60 * 1000,
    limit: servable ? config.ipRequestsPerMinute : 1,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    keyGenerator: (req, res) => res.locals.sttIpHash,
    handler: (req, res) => {
      refuse(res, 'rate_limited', clock());
    },
    validate: false,
  });

  // 5. Media checks from headers alone.
  const mediaGate = guarded((req, res, next) => {
    const nowMs = clock();
    const format = formatFor(req.get('Content-Type'));
    if (format === null) {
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
      if (bytes > config.maxClipBytes) {
        refuse(res, 'payload_too_large', nowMs);
        return;
      }
    }
    res.locals.sttFormat = format;
    next();
  });

  function readBody(req, res) {
    return new Promise((resolve, reject) => {
      rawParser(req, res, (error) => (error ? reject(error) : resolve()));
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

  // Steps 6 to 15.
  async function transcribe(req, res) {
    const startedAt = clock();
    const voiceKey = res.locals.sttVoiceKey;
    let locked = false;
    let acquired = false;
    let ownHoldUsd = 0;
    try {
      // 6. One request per voice ID at a time, so parallel uploads cannot all
      // pass the quota check together.
      if (inFlightVoices.has(voiceKey)) {
        refuse(res, 'busy', startedAt);
        return;
      }
      inFlightVoices.add(voiceKey);
      locked = true;

      const month = ledger.monthKey(startedAt);

      // 7. The monthly spend ceiling across every voice ID.
      if (spendFor(month).usd >= config.monthlyUsdCap) {
        refuse(res, 'spend_cap_reached', startedAt);
        return;
      }

      // 8. This voice ID's free allowance.
      const used = ledger.usageSeconds(db, voiceKey, month);
      if (used >= config.freeSecondsPerMonth) {
        refuse(res, 'quota_exhausted', startedAt);
        return;
      }

      // 9. A voice ID not seen this month or last month counts against its
      // network's daily allowance of new IDs. Its place is taken in step 13: an
      // upload refused before the upstream must not keep other installs out.
      const newcomer = {
        voiceKey,
        month,
        previousMonth: ledger.previousMonthKey(startedAt),
        dayUtc: ledger.dayUtcKey(startedAt),
        ipHash: res.locals.sttIpHash,
        maxNewIds: config.ipDailyNewIds,
      };
      if (ledger.peekVoiceId(db, newcomer) === 'limit') {
        refuse(res, 'new_id_limit', startedAt);
        return;
      }

      // 10. The body, capped.
      try {
        await readBody(req, res);
      } catch (fault) {
        refuse(res, parserReason(fault), startedAt);
        return;
      }
      const audio = req.body;
      if (!Buffer.isBuffer(audio) || audio.length === 0) {
        refuse(res, 'invalid_request', startedAt);
        return;
      }

      // 11. Bounded upstream concurrency, no queue.
      if (!semaphore.tryAcquire()) {
        refuse(res, 'busy', startedAt);
        return;
      }
      acquired = true;

      // 12. Room under the ceiling for this recording beside the ones at the
      // upstream. Without their holds it may still fit, since they can settle
      // lower: that is worth a retry. A spent ceiling ends the client's month.
      const boundUsd = (audio.length / CONTRACT.METER_BYTES_PER_SECOND) * config.usdPerSecondCeiling;
      const settledUsd = spendFor(month).usd;
      if (settledUsd + heldUsd + boundUsd > config.monthlyUsdCap) {
        refuse(res, settledUsd + boundUsd > config.monthlyUsdCap ? 'spend_cap_reached' : 'busy', startedAt);
        return;
      }
      ownHoldUsd = boundUsd;
      heldUsd += ownHoldUsd;

      // 13. Others from this network may have taken the last place meanwhile.
      if (ledger.reserveNewVoiceId(db, newcomer) === 'limit') {
        refuse(res, 'new_id_limit', startedAt);
        return;
      }

      // 14. One upstream attempt.
      const result = await callTranscription({
        config,
        audio,
        format: res.locals.sttFormat,
        fetchImpl,
        now: clock,
      });
      const finishedAt = clock();

      // 15. Meter and answer.
      if (result && result.ok === true) {
        const reported = isFiniteNumber(result.seconds);
        const seconds = Math.min(ledger.MAX_METERED_SECONDS,
          reported ? result.seconds : audio.length / CONTRACT.METER_BYTES_PER_SECOND);
        const costKnown = isFiniteNumber(result.cost);
        const costUsd = costKnown ? result.cost : seconds * config.usdPerSecondCeiling;
        accrue(month, costUsd);
        let total = used + seconds;
        try {
          total = ledger.meterTranscription(db, {
            voiceKey,
            month,
            seconds,
            bytes: audio.length,
            costUsd,
            costSource: costKnown ? 'provider' : 'estimate',
            capUsd: costUsd,
          });
        } catch (_ignored) {
          safeLog('warn', LOG_LEDGER_FAILED);
        }
        safeLog('log', ledger.formatAttemptLog({
          outcome: 'ok',
          seconds,
          secondsSource: reported ? 'provider' : 'estimate',
          costUsd,
          costSource: costKnown ? 'provider' : 'estimate',
          bytes: audio.length,
          upstreamMs: result.upstreamLatencyMs,
          upstreamStatus: result.upstreamStatus,
        }));
        respond(res, 200, {
          ok: true,
          text: result.text,
          secondsUsed: round2(seconds),
          secondsLeft: Math.max(0, Math.floor(config.freeSecondsPerMonth - total)),
          secondsPerMonth: config.freeSecondsPerMonth,
          resetsAt: ledger.resetsAt(finishedAt),
          maxClipSeconds: config.maxClipSeconds,
        });
        return;
      }

      const reason = result && CONTRACT.GATEWAY_REASONS.includes(result.reason) ? result.reason : 'server_error';
      // Only an attempt that may have been billed (a timeout) counts toward the
      // ceiling, at the upper price bound; a refused attempt costs nothing.
      const capUsd = reason === 'timeout' ? boundUsd : 0;
      accrue(month, capUsd);
      try {
        ledger.recordAttemptFailure(db, { month, outcome: reason, bytes: audio.length, capUsd });
      } catch (_ignored) {
        safeLog('warn', LOG_LEDGER_FAILED);
      }
      safeLog('log', ledger.formatAttemptLog({
        outcome: reason,
        bytes: audio.length,
        upstreamMs: result ? result.upstreamLatencyMs : null,
        upstreamStatus: result ? result.upstreamStatus : null,
      }));
      const status = statusFor(reason);
      respond(res, status, {
        ok: false,
        reason,
        httpStatus: status,
        resetsAt: resetsAtFor(reason, finishedAt),
        retryAfterMs: null,
      });
    } catch (_ignored) {
      try {
        refuse(res, 'server_error', startedAt);
      } catch (_swallowed) {
        // Nothing more can be done for this response.
      }
    } finally {
      heldUsd = Math.max(0, heldUsd - ownHoldUsd);
      if (acquired) semaphore.release();
      if (locked) inFlightVoices.delete(voiceKey);
    }
  }

  const quota = guarded((req, res) => {
    const nowMs = clock();
    const month = ledger.monthKey(nowMs);
    if (spendFor(month).usd >= config.monthlyUsdCap) {
      refuse(res, 'spend_cap_reached', nowMs);
      return;
    }
    const voiceKey = res.locals.sttVoiceKey;
    const secondsLeft = voiceKey === null
      ? null
      : Math.max(0, Math.floor(config.freeSecondsPerMonth - ledger.usageSeconds(db, voiceKey, month)));
    respond(res, 200, {
      ok: true,
      secondsLeft,
      secondsPerMonth: config.freeSecondsPerMonth,
      resetsAt: ledger.resetsAt(nowMs),
      maxClipSeconds: config.maxClipSeconds,
    });
  });

  router.post(CONTRACT.PATHS.transcribe, configGate, voiceIdGate(true), ipHashStep, limiter, mediaGate, transcribe);
  router.get(CONTRACT.PATHS.quota, configGate, voiceIdGate(false), ipHashStep, limiter, quota);

  // Any other method or path under /api/stt: a typed 404, never the showcase HTML.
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

module.exports = createSttRouter;
module.exports.createSttRouter = createSttRouter;
