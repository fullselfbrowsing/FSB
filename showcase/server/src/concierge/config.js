'use strict';

/**
 * Boot-time configuration of the website assistant (/api/concierge).
 *
 * It follows src/trial/config.js: read once after dotenv, frozen, never throws, one log
 * line that names failing variables but never their values, and the key kept as a
 * non-enumerable property.
 *
 * The assistant has its own key, budget and switch, apart from the free trial and Jev
 * gateways: CONCIERGE_API_KEY may be the same OpenRouter account, but give it a key of
 * its own with a credit limit, so nothing a visitor does here can use up the others.
 */

const { positiveSafeIntegerEnv, positiveFiniteEnv } = require('../jev/config');
const { deepFreeze } = require('../trial/contract');

const OPENROUTER_URL = 'https://openrouter.ai/api/v1/chat/completions';
const DEFAULT_MODEL = 'deepseek/deepseek-v4.1-flash-1214';
const DEFAULT_FALLBACK_MODEL = 'nvidia/nemotron-3.5-lightning';

const DEFAULTS = Object.freeze({
  dailyUsdCap: 1,
  monthlyUsdCap: 15,
  ipPerMinute: 8,
  ipPerDay: 40,
  maxConcurrency: 6,
  timeoutMs: 40000,
  maxUsdPerMtokIn: 0.15,
  maxUsdPerMtokOut: 0.6,
});

const LIMITS = Object.freeze({
  dailyUsdCapMax: 100,
  monthlyUsdCapMax: 1000,
  ipPerMinuteMax: 120,
  ipPerDayMax: 10000,
  maxConcurrencyMax: 64,
  timeoutMsMin: 1000,
  timeoutMsMax: 120000,
  usdPerMtokMax: 20,
});

const LOOPBACK_HOSTNAMES = ['127.0.0.1', 'localhost', '[::1]'];
const MODEL_PATTERN = /^[a-z0-9][a-z0-9._-]{0,63}\/[a-z0-9][a-z0-9._:-]{0,95}$/;
const CREDENTIAL_PATTERN = /^[\x21-\x7E]{8,512}$/;

function readString(env, name) {
  try {
    if (env === null || typeof env !== 'object' || !Object.prototype.hasOwnProperty.call(env, name)) return '';
    return typeof env[name] === 'string' ? env[name].trim() : '';
  } catch (_error) {
    return '';
  }
}

/** 'openrouter' for the one upstream, 'loopback' for a test's fake, else null. */
function routeFor(url, production) {
  if (url === OPENROUTER_URL) return 'openrouter';
  if (production) return null;
  try {
    const parsed = new URL(url);
    const plain = parsed.username === '' && parsed.password === '' && parsed.search === '' && parsed.hash === '';
    return plain && /^https?:$/.test(parsed.protocol) && LOOPBACK_HOSTNAMES.includes(parsed.hostname) ? 'loopback' : null;
  } catch (_error) {
    return null;
  }
}

/**
 * @param {object} env the process environment in server.js; a plain object in tests.
 * @param {{log?: {log: Function, warn: Function}}} [options]
 * @returns {Readonly<object>} status 'ok'|'disabled'|'not_configured', the route, the
 *   models, the limits and `problems`, plus a non-enumerable `apiKey`.
 */
function loadConciergeConfig(env, { log = console } = {}) {
  const integer = (name, key, min, max) => positiveSafeIntegerEnv(env, name, DEFAULTS[key], min, max);
  const amount = (name, key, max) => positiveFiniteEnv(env, name, DEFAULTS[key], max);
  const numbers = {
    dailyUsdCap: amount('CONCIERGE_DAILY_USD_CAP', 'dailyUsdCap', LIMITS.dailyUsdCapMax),
    monthlyUsdCap: amount('CONCIERGE_MONTHLY_USD_CAP', 'monthlyUsdCap', LIMITS.monthlyUsdCapMax),
    ipPerMinute: integer('CONCIERGE_IP_PER_MINUTE', 'ipPerMinute', 1, LIMITS.ipPerMinuteMax),
    ipPerDay: integer('CONCIERGE_IP_PER_DAY', 'ipPerDay', 1, LIMITS.ipPerDayMax),
    maxConcurrency: integer('CONCIERGE_MAX_CONCURRENCY', 'maxConcurrency', 1, LIMITS.maxConcurrencyMax),
    timeoutMs: integer('CONCIERGE_TIMEOUT_MS', 'timeoutMs', LIMITS.timeoutMsMin, LIMITS.timeoutMsMax),
    // Also sent upstream as the price ceiling, so an answer never costs more than this.
    maxUsdPerMtokIn: amount('CONCIERGE_MAX_USD_PER_MTOK_IN', 'maxUsdPerMtokIn', LIMITS.usdPerMtokMax),
    maxUsdPerMtokOut: amount('CONCIERGE_MAX_USD_PER_MTOK_OUT', 'maxUsdPerMtokOut', LIMITS.usdPerMtokMax),
  };

  const enabled = /^(?:true|1)$/i.test(readString(env, 'CONCIERGE_ENABLED'));
  const url = readString(env, 'CONCIERGE_UPSTREAM_URL') || OPENROUTER_URL;
  const model = readString(env, 'CONCIERGE_MODEL') || DEFAULT_MODEL;
  const fallbackSetting = readString(env, 'CONCIERGE_FALLBACK_MODEL') || DEFAULT_FALLBACK_MODEL;
  const fallbackModel = fallbackSetting.toLowerCase() === 'none' || fallbackSetting === model ? null : fallbackSetting;
  const key = readString(env, 'CONCIERGE_API_KEY');
  const route = routeFor(url, readString(env, 'NODE_ENV') === 'production');

  const problems = [];
  if (enabled) {
    if (route === null) problems.push('CONCIERGE_UPSTREAM_URL');
    if (!MODEL_PATTERN.test(model)) problems.push('CONCIERGE_MODEL');
    if (fallbackModel !== null && !MODEL_PATTERN.test(fallbackModel)) problems.push('CONCIERGE_FALLBACK_MODEL');
    if (!CREDENTIAL_PATTERN.test(key)) problems.push('CONCIERGE_API_KEY');
  }
  const ok = enabled && problems.length === 0;
  const config = {
    status: ok ? 'ok' : enabled ? 'not_configured' : 'disabled',
    route: ok ? route : null,
    upstreamUrl: ok ? url : null,
    model: ok ? model : null,
    fallbackModel: ok ? fallbackModel : null,
    ...numbers,
    problems,
  };
  Object.defineProperty(config, 'apiKey', { value: ok ? key : null, enumerable: false });
  deepFreeze(config);

  try {
    if (ok) log.log(`[concierge] assistant enabled route=${route} model=${model} fallback=${fallbackModel || 'none'}`);
    else if (enabled) log.warn(`[concierge] config invalid: ${problems.join(',')}`);
  } catch (_error) {
    // A broken logger must never break boot.
  }
  return config;
}

module.exports = { loadConciergeConfig, OPENROUTER_URL, DEFAULT_MODEL, DEFAULT_FALLBACK_MODEL, DEFAULTS, LIMITS };
