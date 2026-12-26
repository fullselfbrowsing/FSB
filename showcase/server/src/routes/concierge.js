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
 * GET /status says whether the assistant can answer, so the page shows no bar when not.
 *
 * Privacy: the question, the chat and the answer pass through memory only. Nothing here
 * logs or stores them, or an IP; src/concierge/ledger.js keeps counts and costs.
 */

const express = require('express');
const rateLimit = require('express-rate-limit');
const { ipKeyGenerator } = require('express-rate-limit');
const { CONTRACT } = require('../concierge/contract');
const { answerQuestion, questionBoundUsd } = require('../concierge/agent');
const ledger = require('../concierge/ledger');
const { hashIp } = require('../utils/telemetry-hash');
const { clientIp } = require('../utils/client-ip');

const { LIMITS } = CONTRACT;
const TEXT_EVERY_MS = 50;
const HEARTBEAT_MS = 10000;
const PER_IP_AT_ONCE = 2;
// Refusals worth a number in the ledger. The others can come without limit, so counting
// them would let anyone write to the database as fast as they can ask.
const COUNTED = new Set(['daily_limit', 'spend_cap_reached', 'busy']);
const LOOPBACK = /^(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/;

const text = (value, max) => (typeof value === 'string' && value.trim() && value.length <= max ? value.trim() : null);

/** The checked request, or null. Unknown keys are refused, so a typo never goes unnoticed. */
function readRequest(body, knowledge) {
  if (body === null || typeof body !== 'object' || Array.isArray(body)) return null;
  if (Object.keys(body).some((key) => !['question', 'history', 'page', 'section'].includes(key))) return null;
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
  // A page or a part of it the index does not know is no reason to refuse an answer.
  const pageId = knowledge.pageIds.includes(page) ? page : null;
  return { question, history: turns, pageId, section: pageId !== null && knowledge.page(pageId).sections[section] ? section : null };
}

function createConciergeRouter({ db, config, knowledge, fetchImpl, now = Date.now, log = console, production = false }) {
  const router = express.Router();
  const servable = config.status === 'ok' && knowledge !== null;
  const boundUsd = servable ? questionBoundUsd(config) : 0;
  const perIp = new Map();
  let running = 0;
  let heldUsd = 0;

  function safeLog(method, line) {
    try { log[method](line); } catch (_ignored) { /* a broken logger never breaks a request */ }
  }

  function count(entry) {
    try {
      ledger.record(db, { day: ledger.dayKey(now()), ...entry });
    } catch (_ignored) {
      safeLog('warn', '[concierge] ledger write failed');
    }
  }

  function refuse(res, reason, retryAfterMs = null) {
    if (res.headersSent) return;
    if (COUNTED.has(reason)) count({ outcome: reason });
    const status = CONTRACT.HTTP_STATUS_BY_REASON[reason];
    res.set('Cache-Control', 'no-store').status(status).json({ ok: false, reason, retryAfterMs });
  }

  const gate = (req, res, next) => {
    if (servable) next();
    else refuse(res, config.status === 'disabled' ? 'disabled' : 'not_configured');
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

  const limiter = rateLimit({
    windowMs: 60 * 1000,
    limit: config.ipPerMinute,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    keyGenerator: (req, res) => res.locals.conciergeIpHash,
    handler: (req, res) => refuse(res, 'rate_limited', 60 * 1000),
    validate: false,
  });

  const isJson = (req, res, next) => (req.is('application/json') ? next() : refuse(res, 'unsupported_media_type'));
  const parser = express.json({ limit: LIMITS.BODY_BYTES, inflate: false });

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

    const spent = ledger.spentUsd(db, now());
    if (spent.day >= config.dailyUsdCap || spent.month >= config.monthlyUsdCap) return refuse(res, 'spend_cap_reached');
    // It may fit once the questions being answered have settled for less than their hold.
    const room = Math.min(config.dailyUsdCap - spent.day, config.monthlyUsdCap - spent.month) - heldUsd;
    const key = res.locals.conciergeIpHash;
    const mine = perIp.get(key) ?? 0;
    if (room < boundUsd || running >= config.maxConcurrency || mine >= PER_IP_AT_ONCE) return refuse(res, 'busy', 3000);
    if (!ledger.takeDailyPlace(db, { day: ledger.dayKey(now()), ipHash: key, max: config.ipPerDay })) {
      return refuse(res, 'daily_limit', ledger.msToMidnight(now()));
    }

    running += 1;
    heldUsd += boundUsd;
    perIp.set(key, mine + 1);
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
    running -= 1;
    heldUsd = Math.max(0, heldUsd - boundUsd);
    if (perIp.get(key) > 1) perIp.set(key, perIp.get(key) - 1);
    else perIp.delete(key);
    count(result);
    safeLog('log', ledger.formatAttemptLog({ ...result, costSource: result.costKnown ? 'provider' : 'estimate', ms: now() - startedAt }));
    if (result.outcome === 'ok') stream.emit('done', {});
    else stream.emit('error', { reason: result.outcome });
    return stream.close();
  }

  router.get(CONTRACT.PATHS.status, (req, res) => {
    let available = servable;
    try {
      const spent = servable ? ledger.spentUsd(db, now()) : null;
      if (spent && (spent.day >= config.dailyUsdCap || spent.month >= config.monthlyUsdCap)) available = false;
    } catch (_ignored) {
      available = false;
    }
    res.set('Cache-Control', 'no-store').json({ ok: true, available });
  });

  router.post(CONTRACT.PATHS.ask, gate, sameOrigin, ipHash, limiter, isJson, parser, (req, res, next) => {
    ask(req, res).catch(next);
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
