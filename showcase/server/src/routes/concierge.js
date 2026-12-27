'use strict';

/**
 * The website assistant: /api/concierge (PUBLIC, no auth, this website only).
 *
 * POST /ask answers one question as a server-sent event stream. In order:
 *   1. config and knowledge       disabled | not_configured
 *   2. asked from this website    origin_refused
 *   3. IP hash, once, inline      (daily salt)
 *   4. questions a minute per IP  rate_limited
 *   5. JSON body, 16 KB, checked  unsupported_media_type | payload_too_large | invalid_request
 *   6. the day's and the month's spending, with a hold for what this may cost
 *                                 spend_cap_reached | busy
 *   7. bounded concurrency        busy (also a third question at once from one IP)
 *   8. questions a day per IP     daily_limit
 *   9. search, model, tools       events, then `done` or `error`
 * POST /speech turns one clip, a recording of the page's microphone, into words, which the
 * page then asks with. In order: 1 to 3 as above, then
 *   4. clips a minute per IP      rate_limited
 *   5. clips at once, before the body is read, so that they cannot fill the memory
 *                                 busy
 *   6. a WAV file of up to 30 s   unsupported_media_type | payload_too_large
 *   7. the spending as above, and clips a day per IP
 *                                 spend_cap_reached | busy | daily_limit
 *   8. Whisper                    { text, language, segments }, or why not
 * GET /status says whether the assistant can answer and listen, so the page shows no bar,
 * or no microphone, when not.
 *
 * Privacy: the question, the recording, the chat and the answer pass through memory only.
 * Nothing here logs or stores them, or an IP; src/concierge/ledger.js keeps counts and costs.
 */

const express = require('express');
const rateLimit = require('express-rate-limit');
const { ipKeyGenerator } = require('express-rate-limit');
const { CONTRACT } = require('../concierge/contract');
const { answerQuestion, questionBoundUsd } = require('../concierge/agent');
const ledger = require('../concierge/ledger');
const { CONTRACT: TRIAL } = require('../trial/contract');
const { callSpeech } = require('../trial/upstream');
const { wavSeconds } = require('./trial');
const { hashIp } = require('../utils/telemetry-hash');
const { clientIp } = require('../utils/client-ip');

const { LIMITS } = CONTRACT;
const TEXT_EVERY_MS = 50;
const HEARTBEAT_MS = 10000;
const BUSY_MS = 3000;
const PER_IP_AT_ONCE = 2;
const CLIPS_AT_ONCE = 24;
const CLIPS_PER_IP_AT_ONCE = 4;
const CLIP_BYTES = TRIAL.WAV_HEADER_BYTES + LIMITS.SPEECH_SECONDS * TRIAL.WAV_BYTES_PER_SECOND;
// Refusals worth a number in the ledger. The others can come without limit, so counting
// them would let anyone write to the database as fast as they can ask.
const COUNTED = new Set(['daily_limit', 'spend_cap_reached', 'busy']);
const LOOPBACK = /^(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/;

const text = (value, max) => (typeof value === 'string' && value.trim() && value.length <= max ? value.trim() : null);

/** The checked request, or null. Unknown keys are refused, so a typo never goes unnoticed. */
function readRequest(body, knowledge) {
  if (body === null || typeof body !== 'object' || Array.isArray(body)) return null;
  if (Object.keys(body).some((key) => !['question', 'history', 'page', 'section', 'spoken'].includes(key))) return null;
  const question = text(body.question, LIMITS.QUESTION_CHARS);
  if (question === null) return null;
  const history = body.history === undefined ? [] : body.history;
  if (!Array.isArray(history) || history.length > LIMITS.HISTORY_TURNS) return null;
  const turns = [];
  for (const turn of history) {
    const q = text(turn?.q, LIMITS.QUESTION_CHARS);
    const a = text(turn?.a, LIMITS.ANSWER_CHARS);
    if (q === null || a === null) return null;
    turns.push({ q, a: a.slice(0, LIMITS.HISTORY_ANSWER_CHARS) });
  }
  const page = body.page === undefined || body.page === null ? null : body.page;
  if (page !== null && typeof page !== 'string') return null;
  const section = body.section === undefined || body.section === null ? null : body.section;
  if (section !== null && !(Number.isInteger(section) && section >= 0 && section <= LIMITS.SECTION_MAX)) return null;
  if (body.spoken !== undefined && typeof body.spoken !== 'boolean') return null;
  // A page or a part of it the index does not know is no reason to refuse an answer.
  const pageId = knowledge.pageIds.includes(page) ? page : null;
  return {
    question, history: turns, pageId, spoken: body.spoken === true,
    section: pageId !== null && knowledge.page(pageId).sections[section] ? section : null,
  };
}

/** Room for a number of things at once, and for a few of them from one address. */
function createPlaces(max, maxPerIp) {
  const perIp = new Map();
  let all = 0;
  return {
    take(ipHash) {
      const mine = perIp.get(ipHash) ?? 0;
      if (all >= max || mine >= maxPerIp) return false;
      all += 1;
      perIp.set(ipHash, mine + 1);
      return true;
    },
    leave(ipHash) {
      all -= 1;
      if (perIp.get(ipHash) > 1) perIp.set(ipHash, perIp.get(ipHash) - 1);
      else perIp.delete(ipHash);
    },
  };
}

function createConciergeRouter({ db, config, knowledge, fetchImpl, now = Date.now, log = console, production = false }) {
  const router = express.Router();
  const servable = config.status === 'ok' && knowledge !== null;
  const boundUsd = servable ? questionBoundUsd(config) : 0;
  const questions = createPlaces(config.maxConcurrency, PER_IP_AT_ONCE);
  const clips = createPlaces(CLIPS_AT_ONCE, CLIPS_PER_IP_AT_ONCE);
  // What the questions and clips under way may still cost.
  let heldUsd = 0;

  function safeLog(method, line) {
    try { log[method](line); } catch (_ignored) { /* a broken logger never breaks a request */ }
  }

  /** Writes to the ledger. One that fails costs its count, never the answer. */
  function book(write, entry) {
    try {
      write(db, { day: ledger.dayKey(now()), ...entry });
    } catch (_ignored) {
      safeLog('warn', '[concierge] ledger write failed');
    }
  }

  function sendRefusal(res, reason, retryAfterMs = null) {
    if (res.headersSent) return;
    const status = CONTRACT.HTTP_STATUS_BY_REASON[reason];
    res.set('Cache-Control', 'no-store').status(status).json({ ok: false, reason, retryAfterMs });
  }

  function refuse(res, reason, retryAfterMs = null) {
    if (COUNTED.has(reason) && !res.headersSent) book(res.locals.clip ? ledger.recordClip : ledger.record, { outcome: reason });
    sendRefusal(res, reason, retryAfterMs);
  }

  /** Takes a place that lasts until the response is over, however it ends. */
  function enter(places, res) {
    const key = res.locals.conciergeIpHash;
    if (!places.take(key)) {
      refuse(res, 'busy', BUSY_MS);
      return false;
    }
    res.on('close', () => places.leave(key));
    return true;
  }

  const overCeiling = (spent) => spent.day >= config.dailyUsdCap || spent.month >= config.monthlyUsdCap;

  /** Refuses when the money for one more question or clip is not there, or not there yet. */
  function noMoney(res, usd) {
    const spent = ledger.spentUsd(db, now());
    if (overCeiling(spent)) {
      refuse(res, 'spend_cap_reached');
      return true;
    }
    // It may fit once what is under way has settled for less than its hold.
    if (Math.min(config.dailyUsdCap - spent.day, config.monthlyUsdCap - spent.month) - heldUsd >= usd) return false;
    refuse(res, 'busy', BUSY_MS);
    return true;
  }

  const gate = (req, res, next) => {
    if (servable) next();
    else refuse(res, config.status === 'disabled' ? 'disabled' : 'not_configured');
  };

  const speechGate = (req, res, next) => {
    res.locals.clip = true;
    if (servable && config.speechModel === null) refuse(res, 'disabled');
    else gate(req, res, next);
  };

  // A browser always sends Origin with a POST. Other websites must not run on this budget.
  const sameOrigin = (req, res, next) => {
    let host = null;
    try { host = new URL(req.get('Origin')).host; } catch (_ignored) { /* missing or "null" */ }
    if (host !== null && (host === req.get('Host') || (!production && LOOPBACK.test(host)))) next();
    else refuse(res, 'origin_refused');
  };

  // The only place this router reads the client IP.
  const ipHash = (req, res, next) => {
    res.locals.conciergeIpHash = hashIp(ipKeyGenerator(clientIp(req)), db);
    next();
  };

  const perMinute = (limit) => rateLimit({
    windowMs: 60 * 1000,
    limit,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    keyGenerator: (req, res) => res.locals.conciergeIpHash,
    handler: (req, res) => refuse(res, 'rate_limited', 60 * 1000),
    validate: false,
  });

  const isJson = (req, res, next) => (req.is('application/json') ? next() : refuse(res, 'unsupported_media_type'));
  const parser = express.json({ limit: LIMITS.BODY_BYTES, inflate: false });

  const isWav = (req, res, next) => (req.is(TRIAL.AUDIO_TYPE) ? next() : refuse(res, 'unsupported_media_type'));
  const clipParser = express.raw({ type: TRIAL.AUDIO_TYPE, limit: CLIP_BYTES, inflate: false });
  const clipPlace = (req, res, next) => {
    if (enter(clips, res)) next();
  };

  /** Opens the event stream. Text is sent as the whole answer so far, at most 20 times a second. */
  function openStream(res) {
    res.status(200).set({
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-store, no-transform',
      'X-Accel-Buffering': 'no',
    });
    res.flushHeaders();
    let pending = null;
    let timer = null;
    const write = (event, data) => {
      if (!res.writableEnded && !res.destroyed) res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    };
    const flush = () => {
      clearTimeout(timer);
      timer = null;
      if (pending !== null) write('text', pending);
      pending = null;
    };
    const heartbeat = setInterval(() => {
      if (!res.writableEnded && !res.destroyed) res.write(': waiting\n\n');
    }, HEARTBEAT_MS);
    return {
      emit(event, data) {
        if (event === 'text') {
          pending = data;
          timer ??= setTimeout(flush, TEXT_EVERY_MS);
          return;
        }
        flush();
        write(event, data);
      },
      close() {
        flush();
        clearInterval(heartbeat);
        if (!res.writableEnded) res.end();
      },
    };
  }

  async function ask(req, res) {
    const request = readRequest(req.body, knowledge);
    if (request === null) return refuse(res, 'invalid_request');

    if (noMoney(res, boundUsd) || !enter(questions, res)) return undefined;
    // Talk in the room takes a place as well: that words were spoken is only what the page says.
    if (!ledger.takeDailyPlace(db, { day: ledger.dayKey(now()), ipHash: res.locals.conciergeIpHash, max: config.ipPerDay })) {
      return refuse(res, 'daily_limit', ledger.msToMidnight(now()));
    }

    heldUsd += boundUsd;
    const startedAt = now();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort('timeout'), config.timeoutMs);
    // The visitor pressed Stop, steered or left: stop paying for the answer.
    res.on('close', () => controller.abort('aborted'));
    const stream = openStream(res);
    let result = { outcome: 'server_error', rounds: 0, promptTokens: 0, completionTokens: 0, costUsd: 0, costKnown: true, capUsd: 0, upstreamStatus: null };
    try {
      result = await answerQuestion({ config, knowledge, ...request, signal: controller.signal, fetchImpl, emit: stream.emit });
    } catch (_ignored) {
      // The outcome stays server_error; the error itself could quote the question.
    }
    clearTimeout(timer);
    heldUsd = Math.max(0, heldUsd - boundUsd);
    book(ledger.record, result);
    safeLog('log', ledger.formatAttemptLog({ ...result, costSource: result.costKnown ? 'provider' : 'estimate', ms: now() - startedAt }));
    if (result.outcome === 'ok') stream.emit('done', result.ignored ? { ignored: true } : {});
    else stream.emit('error', { reason: result.outcome });
    return stream.close();
  }

  async function speech(req, res) {
    // Counted by its size, whatever its header says, so none is longer than it seems.
    const seconds = wavSeconds(req.body);
    if (seconds === null) return refuse(res, 'unsupported_media_type');
    if (noMoney(res, config.maxUsdPerClip)) return undefined;
    if (!ledger.takeDailyPlace(db, { day: ledger.dayKey(now()), ipHash: res.locals.conciergeIpHash, of: 'clips', max: config.clipsPerDay })) {
      return refuse(res, 'daily_limit', ledger.msToMidnight(now()));
    }

    heldUsd += config.maxUsdPerClip;
    const startedAt = now();
    // The free trial's call: one attempt, only with providers that keep nothing. It never rejects.
    const result = await callSpeech({ config, audio: req.body, format: 'verbose_json', fetchImpl, now });
    heldUsd = Math.max(0, heldUsd - config.maxUsdPerClip);
    // The trial's name for a key whose credit limit is spent is not this route's.
    const outcome = result.ok ? 'ok' : result.reason === 'trial_paused' ? 'spend_cap_reached' : result.reason;
    const costKnown = result.ok && result.cost !== null;
    // One that got no answer in time may have been billed all the same.
    const costUsd = costKnown ? result.cost : result.ok || outcome === 'timeout' ? config.maxUsdPerClip : 0;
    book(ledger.recordClip, { outcome, seconds, costUsd, costKnown, capUsd: costUsd });
    safeLog('log', ledger.formatAttemptLog({
      outcome, seconds, costUsd, costSource: costKnown ? 'provider' : 'estimate', ms: now() - startedAt, upstreamStatus: result.upstreamStatus,
    }, 'clip'));
    if (!result.ok) return sendRefusal(res, outcome);
    return res.set('Cache-Control', 'no-store').json(result.body);
  }

  router.get(CONTRACT.PATHS.status, (req, res) => {
    let available = servable;
    try {
      if (servable && overCeiling(ledger.spentUsd(db, now()))) available = false;
    } catch (_ignored) {
      available = false;
    }
    res.set('Cache-Control', 'no-store').json({ ok: true, available, voice: available && config.speechModel !== null });
  });

  router.post(CONTRACT.PATHS.ask, gate, sameOrigin, ipHash, perMinute(config.ipPerMinute), isJson, parser, (req, res, next) => {
    ask(req, res).catch(next);
  });

  router.post(CONTRACT.PATHS.speech, speechGate, sameOrigin, ipHash, perMinute(config.clipsPerMinute), isWav, clipPlace, clipParser, (req, res, next) => {
    speech(req, res).catch(next);
  });

  // Anything else here gets a typed answer, never the showcase's HTML.
  router.all('*', (req, res) => refuse(res, 'not_found'));
  router.use((fault, req, res, _next) => {
    const status = fault && Number.isInteger(fault.status) ? fault.status : 500;
    refuse(res, status === 413 ? 'payload_too_large' : status >= 400 && status < 500 ? 'invalid_request' : 'server_error');
  });

  return router;
}

module.exports = createConciergeRouter;
module.exports.readRequest = readRequest;
