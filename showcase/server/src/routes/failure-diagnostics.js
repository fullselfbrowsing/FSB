'use strict';

const express = require('express');
const rateLimit = require('express-rate-limit');
const { validateBatch } = require('../../../../extension/shared/failure-diagnostics-schema');
const { createFailureRecorder } = require('../telemetry/failure-diagnostics');

function createFailureDiagnosticsRouter(db) {
  const router = express.Router();
  const record = createFailureRecorder(db);
  // A single process-wide budget bounds parser and database work without a client key.
  const limiter = rateLimit({
    windowMs: 60_000,
    limit: 600,
    keyGenerator: () => 'failure-diagnostics',
    standardHeaders: false,
    legacyHeaders: false,
    handler: (_req, res) => res.status(429).end(),
  });

  router.use((req, res, next) => {
    res.set('Cache-Control', 'no-store');
    if (req.get('Sec-GPC') === '1') return res.status(204).end();
    next();
  });
  router.post('/v1', limiter, express.json({ limit: '32kb', inflate: false }), (req, res) => {
    if (!req.is('application/json')) return res.status(415).end();
    if (!validateBatch(req.body)) return res.status(400).json({ error: 'invalid_failure_batch' });
    record(req.body);
    return res.status(204).end();
  });
  router.use((_req, res) => res.status(404).end());
  // Parser errors can carry the rejected body. End them inside this router.
  router.use((err, _req, res, _next) => {
    const status = err.status;
    return res.status([400, 413, 415].includes(status) ? status : 500).end();
  });
  return router;
}

module.exports = { createFailureDiagnosticsRouter };
