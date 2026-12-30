'use strict';

/**
 * Boot-time configuration of the FSB free trial (/api/trial).
 *
 * server.js calls loadTrialConfig with the process environment once, after
 * dotenv, and injects the frozen result into createTrialRouter. Tests pass
 * plain env objects, so this module only ever reads the env object it is given.
 * It follows src/jev/config.js:
 *
 * - The operator switch TRIAL_ENABLED is on only for 'true' or '1'
 *   (case-insensitive, trimmed). Anything else gives 'disabled'.
 * - One upstream exists: OpenRouter, matched as an exact string. A loopback
 *   URL is accepted so tests can reach a fake upstream, and refused in
 *   production. The URL and both models have defaults; only the key must be
 *   set.
 * - Invalid config never throws. It gives 'not_configured' and one log line
 *   that names the failing variables, never their values.
 * - The credential is a non-enumerable property, so JSON.stringify,
 *   util.inspect, Object.keys and object spread never reveal it. It must be
 *   printable ASCII without whitespace (8..512 characters).
 */

const { positiveSafeIntegerEnv, positiveFiniteEnv } = require('../jev/config');
const { CONTRACT, deepFreeze } = require('./contract');

const OPENROUTER_BASE_URL = 'https://openrouter.ai/api/v1';
const ALLOWED_UPSTREAMS = Object.freeze({ [OPENROUTER_BASE_URL]: 'openrouter' });
const UPSTREAM_PATHS = Object.freeze({ chat: '/chat/completions', speech: '/audio/transcriptions' });
const DEFAULT_CHAT_MODEL = CONTRACT.CHAT_MODEL;
const DEFAULT_SPEECH_MODEL = CONTRACT.SPEECH_MODEL;

const DEFAULTS = Object.freeze({
  // One trial: this much use, or this many days from its first call.
  usdPerId: CONTRACT.DEFAULT_LIMIT_USD,
  days: CONTRACT.DEFAULT_DAYS,
  // Every trial together, per UTC month.
  monthlyUsdCap: 100,
  // Every trial together, per UTC day, so a burst cannot use the month up in a
  // day. Counted while the server runs; after a restart it starts from what the
  // trials begun that day have used.
  dailyUsdCap: 10,
  ipDailyNewIds: 3,
  // New trials per UTC day from every network together. One IPv6 /48 may start a
  // tenth of them (routes/trial.js, NEWCOMER_SHARE).
  dailyNewIds: 500,
  chatRequestsPerMinute: 60,
  // Dictation asks for the words so far about every 0.7 s while someone speaks.
  speechRequestsPerMinute: 150,
  maxChatBytes: 2 * 1024 * 1024,
  // 40 s of 16 kHz 16-bit mono; the extension cuts a recording at 26 s.
  maxAudioBytes: 40 * CONTRACT.WAV_BYTES_PER_SECOND + CONTRACT.WAV_HEADER_BYTES,
  // Request bodies held in memory at once, from the first byte of a body to the
  // end of its call: this much for every call together, a third of it for one
  // network. When it is full, a network that holds more gives up an upload that
  // is still on its way. The machine has 256 MB.
  maxInflightBytes: 24 * 1024 * 1024,
  // The longest a request body may take to arrive.
  bodyReadTimeoutMs: 60000,
  maxOutputTokens: 8192,
  maxContextTokens: 262144,
  maxConcurrency: 32,
  maxPerId: 4,
  // The longest wait for the upstream's headers, and between two pieces of a
  // streamed answer; and the longest a whole chat answer may take.
  chatIdleTimeoutMs: 60000,
  chatMaxMs: 600000,
  speechTimeoutMs: 25000,
  // Upper bounds of what the upstream charges. The two for tokens go upstream
  // as the price ceiling of a chat call, so no dearer provider answers it. They
  // add up to 1 USD per million tokens, input and output together; OpenRouter
  // takes no combined ceiling, and providers charge about four times as much
  // for output as for input. A call is held at these before it is sent, and
  // metered at them when the upstream reports no cost.
  inputUsdPerMtokCeiling: 0.2,
  outputUsdPerMtokCeiling: 0.8,
  usdPerAudioSecondCeiling: 0.000011,
});

// Numeric bounds. Out-of-range or unparsable values fall back to DEFAULTS.
const LIMITS = Object.freeze({
  usdPerIdMax: 100,
  daysMin: 1,
  daysMax: 366,
  monthlyUsdCapMax: 100000,
  ipDailyNewIdsMin: 1,
  ipDailyNewIdsMax: 1000,
  dailyNewIdsMin: 1,
  dailyNewIdsMax: 10000000,
  maxInflightBytesMin: 1024 * 1024,
  maxInflightBytesMax: 1024 * 1024 * 1024,
  bodyReadTimeoutMsMin: 1000,
  bodyReadTimeoutMsMax: 300000,
  requestsPerMinuteMin: 1,
  requestsPerMinuteMax: 10000,
  maxChatBytesMin: 16 * 1024,
  maxChatBytesMax: 16 * 1024 * 1024,
  maxAudioBytesMin: 16 * 1024,
  maxAudioBytesMax: 8 * 1024 * 1024,
  maxOutputTokensMin: 16,
  maxOutputTokensMax: 262144,
  maxContextTokensMin: 1024,
  maxContextTokensMax: 4194304,
  maxConcurrencyMin: 1,
  maxConcurrencyMax: 512,
  maxPerIdMin: 1,
  maxPerIdMax: 64,
  chatIdleTimeoutMsMin: 1000,
  chatIdleTimeoutMsMax: 300000,
  chatMaxMsMin: 5000,
  chatMaxMsMax: 3600000,
  speechTimeoutMsMin: 1000,
  speechTimeoutMsMax: 120000,
  usdPerMtokCeilingMax: 1000,
  usdPerAudioSecondCeilingMax: 0.01,
});

const LOOPBACK_HOSTNAMES = ['127.0.0.1', 'localhost', '[::1]'];

function chatModelPattern() {
  return /^[a-z0-9][a-z0-9-]{0,48}\/[a-z0-9][a-z0-9._:-]{0,80}$/;
}

function speechModelPattern() {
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

/** 'openrouter' by exact string match, 'loopback' for a plain loopback base URL, else null. */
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
  if (url.includes('?') || url.includes('#') || url.endsWith('/')) return null;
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
 * Build the frozen trial config from an env object.
 *
 * @param {object} env - the process environment in server.js; a plain object in tests.
 * @param {{log?: {log: Function, warn: Function}}} [options]
 * @returns {Readonly<object>} status 'ok'|'disabled'|'not_configured', route,
 *   chatUrl, speechUrl, chatModel, speechModel, the numeric limits and
 *   problems, plus a non-enumerable `apiKey` (string when ok, else null).
 */
function loadTrialConfig(env, options) {
  let log = console;
  try {
    if (options && typeof options === 'object' && options.log !== undefined) log = options.log;
  } catch (_error) {
    log = null;
  }

  const int = (name, key, min, max) => positiveSafeIntegerEnv(env, name, DEFAULTS[key], min, max);
  const numbers = {
    usdPerId: positiveFiniteEnv(env, 'TRIAL_USD_PER_ID', DEFAULTS.usdPerId, LIMITS.usdPerIdMax),
    days: int('TRIAL_DAYS', 'days', LIMITS.daysMin, LIMITS.daysMax),
    monthlyUsdCap: positiveFiniteEnv(env, 'TRIAL_MONTHLY_USD_CAP', DEFAULTS.monthlyUsdCap, LIMITS.monthlyUsdCapMax),
    dailyUsdCap: positiveFiniteEnv(env, 'TRIAL_DAILY_USD_CAP', DEFAULTS.dailyUsdCap, LIMITS.monthlyUsdCapMax),
    ipDailyNewIds: int('TRIAL_IP_DAILY_NEW_IDS', 'ipDailyNewIds', LIMITS.ipDailyNewIdsMin, LIMITS.ipDailyNewIdsMax),
    dailyNewIds: int('TRIAL_DAILY_NEW_IDS', 'dailyNewIds', LIMITS.dailyNewIdsMin, LIMITS.dailyNewIdsMax),
    chatRequestsPerMinute: int('TRIAL_CHAT_REQUESTS_PER_MINUTE', 'chatRequestsPerMinute',
      LIMITS.requestsPerMinuteMin, LIMITS.requestsPerMinuteMax),
    speechRequestsPerMinute: int('TRIAL_SPEECH_REQUESTS_PER_MINUTE', 'speechRequestsPerMinute',
      LIMITS.requestsPerMinuteMin, LIMITS.requestsPerMinuteMax),
    maxChatBytes: int('TRIAL_MAX_CHAT_BYTES', 'maxChatBytes', LIMITS.maxChatBytesMin, LIMITS.maxChatBytesMax),
    maxAudioBytes: int('TRIAL_MAX_AUDIO_BYTES', 'maxAudioBytes', LIMITS.maxAudioBytesMin, LIMITS.maxAudioBytesMax),
    maxInflightBytes: int('TRIAL_MAX_INFLIGHT_BYTES', 'maxInflightBytes',
      LIMITS.maxInflightBytesMin, LIMITS.maxInflightBytesMax),
    bodyReadTimeoutMs: int('TRIAL_BODY_READ_TIMEOUT_MS', 'bodyReadTimeoutMs',
      LIMITS.bodyReadTimeoutMsMin, LIMITS.bodyReadTimeoutMsMax),
    maxOutputTokens: int('TRIAL_MAX_OUTPUT_TOKENS', 'maxOutputTokens', LIMITS.maxOutputTokensMin, LIMITS.maxOutputTokensMax),
    maxContextTokens: int('TRIAL_MAX_CONTEXT_TOKENS', 'maxContextTokens', LIMITS.maxContextTokensMin, LIMITS.maxContextTokensMax),
    maxConcurrency: int('TRIAL_MAX_CONCURRENCY', 'maxConcurrency', LIMITS.maxConcurrencyMin, LIMITS.maxConcurrencyMax),
    maxPerId: int('TRIAL_MAX_PER_ID', 'maxPerId', LIMITS.maxPerIdMin, LIMITS.maxPerIdMax),
    chatIdleTimeoutMs: int('TRIAL_CHAT_IDLE_TIMEOUT_MS', 'chatIdleTimeoutMs',
      LIMITS.chatIdleTimeoutMsMin, LIMITS.chatIdleTimeoutMsMax),
    chatMaxMs: int('TRIAL_CHAT_MAX_MS', 'chatMaxMs', LIMITS.chatMaxMsMin, LIMITS.chatMaxMsMax),
    speechTimeoutMs: int('TRIAL_SPEECH_TIMEOUT_MS', 'speechTimeoutMs', LIMITS.speechTimeoutMsMin, LIMITS.speechTimeoutMsMax),
    inputUsdPerMtokCeiling: positiveFiniteEnv(env, 'TRIAL_INPUT_USD_PER_MTOK_CEILING',
      DEFAULTS.inputUsdPerMtokCeiling, LIMITS.usdPerMtokCeilingMax),
    outputUsdPerMtokCeiling: positiveFiniteEnv(env, 'TRIAL_OUTPUT_USD_PER_MTOK_CEILING',
      DEFAULTS.outputUsdPerMtokCeiling, LIMITS.usdPerMtokCeilingMax),
    usdPerAudioSecondCeiling: positiveFiniteEnv(env, 'TRIAL_USD_PER_AUDIO_SECOND_CEILING',
      DEFAULTS.usdPerAudioSecondCeiling, LIMITS.usdPerAudioSecondCeilingMax),
  };

  let status = 'disabled';
  let route = null;
  let chatUrl = null;
  let speechUrl = null;
  let chatModel = null;
  let speechModel = null;
  let apiKey = null;
  const problems = [];

  if (readSwitch(env, 'TRIAL_ENABLED')) {
    const or = (name, fallback) => {
      const value = readString(env, name);
      return value === undefined || value === '' ? fallback : value;
    };
    const base = or('TRIAL_UPSTREAM_BASE_URL', OPENROUTER_BASE_URL);
    const chat = or('TRIAL_CHAT_MODEL', DEFAULT_CHAT_MODEL);
    const speech = or('TRIAL_SPEECH_MODEL', DEFAULT_SPEECH_MODEL);
    const keyValue = readString(env, 'TRIAL_API_KEY');

    let candidateRoute = routeFor(base);
    if (candidateRoute === 'loopback' && readString(env, 'NODE_ENV') === 'production') candidateRoute = null;
    if (candidateRoute === null) problems.push('TRIAL_UPSTREAM_BASE_URL');
    if (!chatModelPattern().test(chat)) problems.push('TRIAL_CHAT_MODEL');
    if (!speechModelPattern().test(speech)) problems.push('TRIAL_SPEECH_MODEL');
    if (typeof keyValue !== 'string' || !credentialPattern().test(keyValue)) problems.push('TRIAL_API_KEY');

    if (problems.length === 0) {
      status = 'ok';
      route = candidateRoute;
      chatUrl = base + UPSTREAM_PATHS.chat;
      speechUrl = base + UPSTREAM_PATHS.speech;
      chatModel = chat;
      speechModel = speech;
      apiKey = keyValue;
    } else {
      status = 'not_configured';
    }
  }

  const config = { status, route, chatUrl, speechUrl, chatModel, speechModel, ...numbers, problems };
  Object.defineProperty(config, 'apiKey', { value: apiKey, enumerable: false, writable: false, configurable: false });
  deepFreeze(config);

  // Fixed strings only: variable names, the route and the validated models.
  if (status === 'not_configured') safeLog(log, 'warn', '[trial] config invalid: ' + problems.join(','));
  else if (status === 'ok') {
    safeLog(log, 'log', '[trial] free trial enabled route=' + route + ' chat=' + chatModel + ' speech=' + speechModel);
  }

  return config;
}

module.exports = {
  loadTrialConfig,
  ALLOWED_UPSTREAMS,
  OPENROUTER_BASE_URL,
  UPSTREAM_PATHS,
  DEFAULT_CHAT_MODEL,
  DEFAULT_SPEECH_MODEL,
  DEFAULTS,
  LIMITS,
};
