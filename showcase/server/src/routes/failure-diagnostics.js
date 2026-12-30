'use strict';

const express = require('express');
const rateLimit = require('express-rate-limit');
const { batchFault } = require('../../../../extension/shared/failure-diagnostics-schema');
const { createFailureRecorder } = require('../telemetry/failure-diagnostics');

const PARSER_FAULTS = { 400: 'unreadable_body', 413: 'body_too_large', 415: 'wrong_content_type' };

// This router runs before the request logger, so a batch it refuses leaves no
// trace, and the sender has already dropped that batch. Count the refusals and
// write the counts at most once a window. A line holds fixed words and numbers
// only: nothing from a request, and no line per request.
function createRefusalLog({
  write = line => console.warn(line),
  windowMs = 60_000,
  schedule = (flush, delay) => setTimeout(flush, delay).unref(),
} = {}) {
  let counts = new Map();
  return function note(fault) {
    if (counts.size === 0) {
      schedule(() => {
        const parts = [...counts].sort().map(([name, count]) => name + '=' + count);
        counts = new Map();
        write('[failure-diagnostics] refused batches: ' + parts.join(' '));
      }, windowMs);
    }
    counts.set(fault, (counts.get(fault) || 0) + 1);
  };
}

function createFailureDiagnosticsRouter(db, { noteRefusal = createRefusalLog() } = {}) {
  const router = express.Router();
  const record = createFailureRecorder(db);
  // A single process-wide budget bounds parser and database work without a client key.
  const limiter = rateLimit({
    windowMs: 60_000,
    limit: 600,
    keyGenerator: () => 'failure-diagnostics',
    standardHeaders: false,
    legacyHeaders: false,
    handler: (_req, res) => {
      noteRefusal('rate_limited');
      return res.status(429).end();
    },
  });

  router.use((req, res, next) => {
    res.set('Cache-Control', 'no-store');
    if (req.get('Sec-GPC') === '1') return res.status(204).end();
    next();
  });
  router.post('/v1', limiter, express.json({ limit: '32kb', inflate: false }), (req, res) => {
    if (!req.is('application/json')) {
      noteRefusal(PARSER_FAULTS[415]);
      return res.status(415).end();
    }
    const fault = batchFault(req.body);
    if (fault) {
      noteRefusal(fault);
      return res.status(400).json({ error: 'invalid_failure_batch' });
    }
    record(req.body);
    return res.status(204).end();
  });
  router.use((_req, res) => res.status(404).end());
  // Parser errors can carry the rejected body. End them inside this router.
  router.use((err, _req, res, _next) => {
    const fault = Object.hasOwn(PARSER_FAULTS, err.status) ? PARSER_FAULTS[err.status] : 'not_stored';
    noteRefusal(fault);
    return res.status(fault === 'not_stored' ? 500 : err.status).end();
  });
  return router;
}

module.exports = { createFailureDiagnosticsRouter, createRefusalLog };
