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

function isSttPath(reqPath) {
  const p = String(reqPath).toLowerCase();
  return p === '/api/stt' || p.startsWith('/api/stt/');
}

function isConciergePath(reqPath) {
  const p = String(reqPath).toLowerCase();
  return p === '/api/concierge' || p.startsWith('/api/concierge/');
}

/**
 * Apply the general 1 MB JSON limit everywhere except telemetry, Jev, voice
 * transcription and the website assistant. Those routers own stricter
 * route-local parsers (telemetry 32 KB, Jev 48 KB, transcription a capped raw
 * body, the assistant 16 KB) and their own error handlers; parsing here first
 * would consume the stream and silently bypass those route-specific limits, and
 * a parse error here would reach the generic error handler instead of the
 * route's own.
 */
function createGlobalJsonParser() {
  const parser = express.json({ limit: '1mb' });
  return (req, res, next) => (isTelemetryPath(req.path) || isJevPath(req.path) || isSttPath(req.path)
    || isConciergePath(req.path)
    ? next()
    : parser(req, res, next));
}

module.exports = { createGlobalJsonParser, isTelemetryPath, isJevPath, isSttPath, isConciergePath };
