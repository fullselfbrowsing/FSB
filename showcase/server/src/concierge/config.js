'use strict';

/**
 * Boot-time configuration of the website assistant (/api/concierge).
 *
 * It follows src/trial/config.js: read once after dotenv, frozen, never throws, one log
 * line that names failing variables but never their values, and the key kept as a
 * non-enumerable property.
 *
 * The assistant runs on the free trial's models and key: TRIAL_CHAT_MODEL, TRIAL_SPEECH_MODEL
 * and TRIAL_API_KEY stand in for CONCIERGE_MODEL, CONCIERGE_SPEECH_MODEL and
 * CONCIERGE_API_KEY, which are only set to give it others. The speech model 'none' takes the
 * microphone away and leaves the assistant.
 * Its switch, limits and budget stay its own, so visitors here cannot use up the trial's
 * monthly ceiling, and the trial cannot use up theirs. The key's credit limit at OpenRouter
 * is the one stop they share, so it has to hold both ceilings.
 */

const { positiveSafeIntegerEnv, positiveFiniteEnv } = require('../jev/config');
const { CONTRACT: TRIAL_CONTRACT, deepFreeze } = require('../trial/contract');

const OPENROUTER_URL = 'https://openrouter.ai/api/v1/chat/completions';
// The models of the free trial. A second one is asked only when CONCIERGE_FALLBACK_MODEL names it.
const DEFAULT_MODEL = TRIAL_CONTRACT.CHAT_MODEL;
const DEFAULT_SPEECH_MODEL = TRIAL_CONTRACT.SPEECH_MODEL;

const DEFAULTS = Object.freeze({
  dailyUsdCap: 1,
  monthlyUsdCap: 15,
  // Of someone who talks, every sentence is a question.
  ipPerMinute: 20,
  ipPerDay: 100,
  maxConcurrency: 6,
  timeoutMs: 40000,
  maxUsdPerMtokIn: 0.15,
  maxUsdPerMtokOut: 0.6,
  // A sentence is sent again about every 0.7 s while it is spoken, so its words can be shown.
  clipsPerMinute: 100,
  clipsPerDay: 500,
  speechTimeoutMs: 15000,
  // Whisper costs 0.04 USD an hour, and at least 10 s a clip: 0.00011 USD, or 0.00033 for 30 s.
  maxUsdPerClip: 0.0004,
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
  clipsPerMinuteMax: 1000,
  clipsPerDayMax: 100000,
  usdPerClipMax: 0.05,
});

const LOOPBACK_HOSTNAMES = ['127.0.0.1', 'localhost', '[::1]'];
const MODEL_PATTERN = /^[a-z0-9][a-z0-9._-]{0,63}\/[a-z0-9][a-z0-9._:-]{0,95}$/;
// The page reads how sure Whisper was, which no other model says.
const SPEECH_MODEL_PATTERN = /^openai\/whisper-[a-z0-9.-]{1,64}$/;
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
 *   models (speechModel is null without a microphone), the limits and `problems`, plus a
 *   non-enumerable `apiKey`.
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
    clipsPerMinute: integer('CONCIERGE_CLIPS_PER_MINUTE', 'clipsPerMinute', 1, LIMITS.clipsPerMinuteMax),
    clipsPerDay: integer('CONCIERGE_CLIPS_PER_DAY', 'clipsPerDay', 1, LIMITS.clipsPerDayMax),
    speechTimeoutMs: integer('CONCIERGE_SPEECH_TIMEOUT_MS', 'speechTimeoutMs', LIMITS.timeoutMsMin, LIMITS.timeoutMsMax),
    // The upstream takes no price ceiling for speech, so this one is only for our own count.
    maxUsdPerClip: amount('CONCIERGE_MAX_USD_PER_CLIP', 'maxUsdPerClip', LIMITS.usdPerClipMax),
  };

  const enabled = /^(?:true|1)$/i.test(readString(env, 'CONCIERGE_ENABLED'));
  const url = readString(env, 'CONCIERGE_UPSTREAM_URL') || OPENROUTER_URL;
  // The assistant's own setting when there is one, else the trial's. The log names which.
  const own = (name, shared) => (readString(env, name) ? name : shared);
  const modelFrom = own('CONCIERGE_MODEL', 'TRIAL_CHAT_MODEL');
  const keyFrom = own('CONCIERGE_API_KEY', 'TRIAL_API_KEY');
  const speechFrom = own('CONCIERGE_SPEECH_MODEL', 'TRIAL_SPEECH_MODEL');
  const model = readString(env, modelFrom) || DEFAULT_MODEL;
  const speechSetting = readString(env, speechFrom) || DEFAULT_SPEECH_MODEL;
  const speechModel = speechSetting.toLowerCase() === 'none' ? null : speechSetting;
  const fallbackSetting = readString(env, 'CONCIERGE_FALLBACK_MODEL');
  const fallbackModel = ['', 'none', model].includes(fallbackSetting.toLowerCase()) ? null : fallbackSetting;
  const key = readString(env, keyFrom);
  const route = routeFor(url, readString(env, 'NODE_ENV') === 'production');

  const problems = [];
  if (enabled) {
    if (route === null) problems.push('CONCIERGE_UPSTREAM_URL');
    if (!MODEL_PATTERN.test(model)) problems.push(modelFrom);
    if (fallbackModel !== null && !MODEL_PATTERN.test(fallbackModel)) problems.push('CONCIERGE_FALLBACK_MODEL');
    if (speechModel !== null && !SPEECH_MODEL_PATTERN.test(speechModel)) problems.push(speechFrom);
    if (!CREDENTIAL_PATTERN.test(key)) problems.push(keyFrom);
  }
  const ok = enabled && problems.length === 0;
  const config = {
    status: ok ? 'ok' : enabled ? 'not_configured' : 'disabled',
    route: ok ? route : null,
    upstreamUrl: ok ? url : null,
    speechUrl: ok ? `${url.replace(/\/chat\/completions$/, '')}/audio/transcriptions` : null,
    model: ok ? model : null,
    fallbackModel: ok ? fallbackModel : null,
    speechModel: ok ? speechModel : null,
    ...numbers,
    problems,
  };
  Object.defineProperty(config, 'apiKey', { value: ok ? key : null, enumerable: false });
  deepFreeze(config);

  try {
    if (ok) log.log(`[concierge] assistant enabled route=${route} model=${model} fallback=${fallbackModel || 'none'} speech=${speechModel || 'none'} key=${keyFrom}`);
    else if (enabled) log.warn(`[concierge] config invalid: ${problems.join(',')}`);
  } catch (_error) {
    // A broken logger must never break boot.
  }
  return config;
}

module.exports = { loadConciergeConfig, OPENROUTER_URL, DEFAULT_MODEL, DEFAULT_SPEECH_MODEL, DEFAULTS, LIMITS };
