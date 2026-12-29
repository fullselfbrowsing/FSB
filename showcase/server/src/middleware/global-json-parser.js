'use strict';

const express = require('express');

// Express mounts routers case-insensitively by default, so /API/JEV/decide
// reaches the Jev router. The skip checks compare case-insensitively too, or
// a case variant would be parsed here first and bypass the route-local cap
// and error handler.
function isTelemetryPath(reqPath) {
  const p = String(reqPath).toLowerCase();
  return p === '/api/telemetry' || p.startsWith('/api/telemetry/');
}

function isJevPath(reqPath) {
  const p = String(reqPath).toLowerCase();
  return p === '/api/jev' || p.startsWith('/api/jev/');
}

function isTrialPath(reqPath) {
  const p = String(reqPath).toLowerCase();
  return p === '/api/trial' || p.startsWith('/api/trial/');
}

function isConciergePath(reqPath) {
  const p = String(reqPath).toLowerCase();
  return p === '/api/concierge' || p.startsWith('/api/concierge/');
}

/**
 * Apply the general 1 MB JSON limit everywhere except telemetry, Jev, the free
 * trial and the website assistant. Those routers own stricter route-local
 * parsers (telemetry 32 KB, Jev 48 KB, the trial a capped raw body per path,
 * the assistant 16 KB) and their own error handlers; parsing here first would
 * consume the stream and silently bypass those route-specific limits, and a
 * parse error here would reach the generic error handler instead of the
 * route's own.
 */
function createGlobalJsonParser() {
  const parser = express.json({ limit: '1mb' });
  return (req, res, next) => (isTelemetryPath(req.path) || isJevPath(req.path) || isTrialPath(req.path)
    || isConciergePath(req.path)
    ? next()
    : parser(req, res, next));
}

module.exports = { createGlobalJsonParser, isTelemetryPath, isJevPath, isTrialPath, isConciergePath };
