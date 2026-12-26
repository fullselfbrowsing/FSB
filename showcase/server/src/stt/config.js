'use strict';

/**
 * Boot-time configuration of the hosted transcription route (/api/stt).
 *
 * server.js calls loadSttConfig with the process environment once, after
 * dotenv, and injects the frozen result into createSttRouter. Tests pass plain
 * env objects, so this module only ever reads the env object it is given.
 * It follows src/jev/config.js:
 *
 * - The operator switch STT_ENABLED is on only for 'true' or '1'
 *   (case-insensitive, trimmed). Anything else gives 'disabled'.
 * - One upstream exists: OpenRouter's transcription endpoint, matched as an
 *   exact string. A loopback URL is accepted so tests can reach a fake
 *   upstream, and refused in production. STT_UPSTREAM_URL and STT_MODEL have
 *   defaults; only the key must be set.
 * - Invalid config never throws. It gives 'not_configured' and one log line
 *   that names the failing variables, never their values.
 * - The credential is a non-enumerable property, so JSON.stringify,
 *   util.inspect, Object.keys and object spread never reveal it. It must be
 *   printable ASCII without whitespace (8..512 characters).
 */

const { positiveSafeIntegerEnv, positiveFiniteEnv } = require('../jev/config');
const { CONTRACT, deepFreeze } = require('./contract');

const OPENROUTER_URL = 'https://openrouter.ai/api/v1/audio/transcriptions';
const ALLOWED_UPSTREAMS = Object.freeze({ [OPENROUTER_URL]: 'openrouter' });
const DEFAULT_MODEL = 'openai/whisper-large-v3-turbo';

const DEFAULTS = Object.freeze({
  freeSecondsPerMonth: 3600,
  monthlyUsdCap: 10,
  maxClipBytes: 1024 * 1024,
  maxClipSeconds: 120,
  maxConcurrency: 8,
  upstreamTimeoutMs: 45000,
  ipDailyNewIds: 5,
  ipRequestsPerMinute: 20,
  usdPerSecondCeiling: 0.000011,
});

// Numeric bounds. Out-of-range or unparsable values fall back to DEFAULTS.
const LIMITS = Object.freeze({
  freeSecondsPerMonthMin: 1,
  freeSecondsPerMonthMax: 360000,
  monthlyUsdCapMax: 1000,
  maxClipBytesMin: 16 * 1024,
  maxClipBytesMax: 8 * 1024 * 1024,
  maxClipSecondsMin: 10,
  maxClipSecondsMax: 600,
  maxConcurrencyMin: 1,
  maxConcurrencyMax: 64,
  upstreamTimeoutMsMin: 1000,
  // At least 5 s under the client's deadline (CONTRACT.CLIENT_TIMEOUT_MS), and
  // under the providers' own 60 s limit.
  upstreamTimeoutMsMax: CONTRACT.CLIENT_TIMEOUT_MS - 5000,
  ipDailyNewIdsMin: 1,
  ipDailyNewIdsMax: 1000,
  ipRequestsPerMinuteMin: 1,
  ipRequestsPerMinuteMax: 1000,
  usdPerSecondCeilingMax: 0.01,
});

const LOOPBACK_HOSTNAMES = ['127.0.0.1', 'localhost', '[::1]'];

function modelPattern() {
  return /^openai\/whisper-[a-z0-9.-]{1,64}$/;
}

function credentialPattern() {
  return /^[\x21-\x7E]{8,512}$/;
}

/**
 * Read one own property of an env object. Anything unusual (a non-object, an
 * inherited property, a throwing Proxy trap) reads as undefined.
 */
function readEnv(env, name) {
  if (env === null || (typeof env !== 'object' && typeof env !== 'function')) return undefined;
  try {
    if (!Object.prototype.hasOwnProperty.call(env, name)) return undefined;
    return env[name];
  } catch (_error) {
    return undefined;
  }
}

function readString(env, name) {
  const value = readEnv(env, name);
  return typeof value === 'string' ? value : undefined;
}

function readSwitch(env, name) {
  const value = readString(env, name);
  if (value === undefined) return false;
  const normalized = value.trim().toLowerCase();
  return normalized === 'true' || normalized === '1';
}

/** 'openrouter' by exact string match, 'loopback' for a plain loopback URL, else null. */
function routeFor(url) {
  if (typeof url !== 'string' || url.length === 0) return null;
  if (Object.prototype.hasOwnProperty.call(ALLOWED_UPSTREAMS, url)) return ALLOWED_UPSTREAMS[url];
  let parsed;
  try {
    parsed = new URL(url);
  } catch (_error) {
    return null;
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
  if (!LOOPBACK_HOSTNAMES.includes(parsed.hostname)) return null;
  if (parsed.username !== '' || parsed.password !== '' || parsed.search !== '' || parsed.hash !== '') return null;
  if (url.includes('?') || url.includes('#')) return null;
  return 'loopback';
}

function safeLog(log, method, line) {
  try {
    if (log && typeof log[method] === 'function') log[method](line);
  } catch (_error) {
    // A broken logger must never break boot.
  }
}

/**
 * Build the frozen transcription config from an env object.
 *
 * @param {object} env - the process environment in server.js; a plain object in tests.
 * @param {{log?: {log: Function, warn: Function}}} [options]
 * @returns {Readonly<object>} status 'ok'|'disabled'|'not_configured', route,
 *   upstreamUrl, model, providerRouting, the numeric limits and problems, plus
 *   a non-enumerable `apiKey` (string when ok, else null).
 */
function loadSttConfig(env, options) {
  let log = console;
  try {
    if (options && typeof options === 'object' && options.log !== undefined) log = options.log;
  } catch (_error) {
    log = null;
  }

  const numbers = {
    freeSecondsPerMonth: positiveSafeIntegerEnv(env, 'STT_FREE_SECONDS_PER_MONTH', DEFAULTS.freeSecondsPerMonth,
      LIMITS.freeSecondsPerMonthMin, LIMITS.freeSecondsPerMonthMax),
    monthlyUsdCap: positiveFiniteEnv(env, 'STT_MONTHLY_USD_CAP', DEFAULTS.monthlyUsdCap, LIMITS.monthlyUsdCapMax),
    maxClipBytes: positiveSafeIntegerEnv(env, 'STT_MAX_CLIP_BYTES', DEFAULTS.maxClipBytes,
      LIMITS.maxClipBytesMin, LIMITS.maxClipBytesMax),
    maxClipSeconds: positiveSafeIntegerEnv(env, 'STT_MAX_CLIP_SECONDS', DEFAULTS.maxClipSeconds,
      LIMITS.maxClipSecondsMin, LIMITS.maxClipSecondsMax),
    maxConcurrency: positiveSafeIntegerEnv(env, 'STT_MAX_CONCURRENCY', DEFAULTS.maxConcurrency,
      LIMITS.maxConcurrencyMin, LIMITS.maxConcurrencyMax),
    upstreamTimeoutMs: positiveSafeIntegerEnv(env, 'STT_UPSTREAM_TIMEOUT_MS', DEFAULTS.upstreamTimeoutMs,
      LIMITS.upstreamTimeoutMsMin, LIMITS.upstreamTimeoutMsMax),
    ipDailyNewIds: positiveSafeIntegerEnv(env, 'STT_IP_DAILY_NEW_IDS', DEFAULTS.ipDailyNewIds,
      LIMITS.ipDailyNewIdsMin, LIMITS.ipDailyNewIdsMax),
    ipRequestsPerMinute: positiveSafeIntegerEnv(env, 'STT_IP_REQUESTS_PER_MINUTE', DEFAULTS.ipRequestsPerMinute,
      LIMITS.ipRequestsPerMinuteMin, LIMITS.ipRequestsPerMinuteMax),
    usdPerSecondCeiling: positiveFiniteEnv(env, 'STT_USD_PER_SECOND_CEILING', DEFAULTS.usdPerSecondCeiling,
      LIMITS.usdPerSecondCeilingMax),
  };

  let status = 'disabled';
  let route = null;
  let upstreamUrl = null;
  let model = null;
  let apiKey = null;
  const problems = [];

  if (readSwitch(env, 'STT_ENABLED')) {
    const urlValue = readString(env, 'STT_UPSTREAM_URL');
    const url = urlValue === undefined || urlValue === '' ? OPENROUTER_URL : urlValue;
    const modelSetting = readString(env, 'STT_MODEL');
    const modelValue = modelSetting === undefined || modelSetting === '' ? DEFAULT_MODEL : modelSetting;
    const keyValue = readString(env, 'STT_API_KEY');

    let candidateRoute = routeFor(url);
    if (candidateRoute === 'loopback' && readString(env, 'NODE_ENV') === 'production') candidateRoute = null;
    if (candidateRoute === null) problems.push('STT_UPSTREAM_URL');
    if (!modelPattern().test(modelValue)) problems.push('STT_MODEL');
    if (typeof keyValue !== 'string' || !credentialPattern().test(keyValue)) problems.push('STT_API_KEY');

    if (problems.length === 0) {
      status = 'ok';
      route = candidateRoute;
      upstreamUrl = url;
      model = modelValue;
      apiKey = keyValue;
    } else {
      status = 'not_configured';
    }
  }

  const config = {
    status,
    route,
    upstreamUrl,
    model,
    providerRouting: readSwitch(env, 'STT_PROVIDER_ROUTING'),
    ...numbers,
    problems,
  };
  Object.defineProperty(config, 'apiKey', { value: apiKey, enumerable: false, writable: false, configurable: false });
  deepFreeze(config);

  // Fixed strings only: variable names, the route and the validated model.
  if (status === 'not_configured') safeLog(log, 'warn', '[stt] config invalid: ' + problems.join(','));
  else if (status === 'ok') safeLog(log, 'log', '[stt] transcription enabled route=' + route + ' model=' + model);

  return config;
}

module.exports = {
  loadSttConfig,
  ALLOWED_UPSTREAMS,
  OPENROUTER_URL,
  DEFAULT_MODEL,
  DEFAULTS,
  LIMITS,
};
