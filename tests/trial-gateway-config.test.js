/**
 * The FSB free trial -- boot-time configuration and the wire contract.
 *
 * Covers showcase/server/src/trial/config.js and src/trial/contract.js:
 *   - the operator switch TRIAL_ENABLED defaults off;
 *   - one upstream: OpenRouter's base URL by exact match (the default), plus a
 *     loopback URL for tests that is refused in production;
 *   - the chat model defaults to deepseek/deepseek-v4.1-flash-1214 and the speech
 *     model to openai/whisper-large-v3-turbo, and the speech model must stay a
 *     Whisper model ID;
 *   - one trial is $1 of use, with no time limit, and all trials $100 a month,
 *     by default;
 *   - invalid or missing config never throws and logs one line that names
 *     variables only, never a value;
 *   - the credential is a non-enumerable property that JSON.stringify,
 *     util.inspect and Object.keys never reveal;
 *   - numeric limits fall back to their defaults when out of range;
 *   - the contract is deeply frozen, JSON-comparable, and puts every reason in
 *     exactly one class with a status for every gateway reason;
 *   - .env.example documents every TRIAL_* variable with the credential empty,
 *     and fly.toml [env] never carries one.
 *
 * Every case passes a plain env object; process.env is never read or mutated.
 *
 * Run: node tests/trial-gateway-config.test.js
 */

'use strict';

const fs = require('fs');
const path = require('path');
const util = require('util');

const ROOT = path.join(__dirname, '..');
const TRIAL_DIR = path.join(ROOT, 'showcase', 'server', 'src', 'trial');
const CONFIG_PATH = path.join(TRIAL_DIR, 'config.js');
const CONTRACT_PATH = path.join(TRIAL_DIR, 'contract.js');

const {
  loadTrialConfig,
  ALLOWED_UPSTREAMS,
  OPENROUTER_BASE_URL,
  UPSTREAM_PATHS,
  DEFAULT_CHAT_MODEL,
  DEFAULT_SPEECH_MODEL,
  DEFAULTS,
  LIMITS,
} = require(CONFIG_PATH);
const { CONTRACT, REASONS, CLIENT_ONLY_REASONS } = require(CONTRACT_PATH);

let passed = 0;
let failed = 0;
function check(label, cond, detail) {
  if (cond) { passed += 1; console.log(`  PASS: ${label}`); }
  else { failed += 1; console.log(`  FAIL: ${label}${detail === undefined ? '' : ` -- ${detail}`}`); }
}
function show(value) {
  return JSON.stringify(value);
}

const KEY = 'sk-or-test-SECRET-0123456789abcdef';
// Every numeric variable, the config field it sets, and a value in range.
const NUMERIC = {
  TRIAL_USD_PER_ID: ['usdPerId', '2.5'],
  TRIAL_MONTHLY_USD_CAP: ['monthlyUsdCap', '250'],
  // Four settings added with the limits on farming and on memory: a ceiling
  // for a day, new trials a day across every network, the request bodies held
  // in memory at once, and how long one body may take to arrive.
  TRIAL_DAILY_USD_CAP: ['dailyUsdCap', '25'],
  TRIAL_IP_DAILY_NEW_IDS: ['ipDailyNewIds', '7'],
  TRIAL_DAILY_NEW_IDS: ['dailyNewIds', '900'],
  TRIAL_CHAT_REQUESTS_PER_MINUTE: ['chatRequestsPerMinute', '90'],
  TRIAL_SPEECH_REQUESTS_PER_MINUTE: ['speechRequestsPerMinute', '200'],
  TRIAL_MAX_CHAT_BYTES: ['maxChatBytes', '65536'],
  TRIAL_MAX_AUDIO_BYTES: ['maxAudioBytes', '65536'],
  TRIAL_MAX_INFLIGHT_BYTES: ['maxInflightBytes', '8388608'],
  TRIAL_BODY_READ_TIMEOUT_MS: ['bodyReadTimeoutMs', '20000'],
  TRIAL_MAX_OUTPUT_TOKENS: ['maxOutputTokens', '2048'],
  TRIAL_MAX_CONTEXT_TOKENS: ['maxContextTokens', '100000'],
  TRIAL_MAX_CONCURRENCY: ['maxConcurrency', '5'],
  TRIAL_MAX_PER_ID: ['maxPerId', '2'],
  TRIAL_CHAT_IDLE_TIMEOUT_MS: ['chatIdleTimeoutMs', '5000'],
  TRIAL_CHAT_MAX_MS: ['chatMaxMs', '60000'],
  TRIAL_SPEECH_TIMEOUT_MS: ['speechTimeoutMs', '9000'],
  TRIAL_INPUT_USD_PER_MTOK_CEILING: ['inputUsdPerMtokCeiling', '0.3'],
  TRIAL_OUTPUT_USD_PER_MTOK_CEILING: ['outputUsdPerMtokCeiling', '1.2'],
  TRIAL_USD_PER_AUDIO_SECOND_CEILING: ['usdPerAudioSecondCeiling', '0.00002'],
};
const TRIAL_NAMES = [
  'TRIAL_ENABLED',
  'TRIAL_API_KEY',
  'TRIAL_UPSTREAM_BASE_URL',
  'TRIAL_CHAT_MODEL',
  'TRIAL_SPEECH_MODEL',
  ...Object.keys(NUMERIC),
];

function captureLog() {
  const lines = [];
  return {
    lines,
    log: {
      log(...args) { lines.push({ level: 'log', text: args.map(String).join(' ') }); },
      warn(...args) { lines.push({ level: 'warn', text: args.map(String).join(' ') }); },
      error(...args) { lines.push({ level: 'error', text: args.map(String).join(' ') }); },
      info(...args) { lines.push({ level: 'info', text: args.map(String).join(' ') }); },
    },
  };
}

function load(env) {
  const capture = captureLog();
  let config = null;
  let threw = null;
  try {
    config = loadTrialConfig(env, { log: capture.log });
  } catch (error) {
    threw = error;
  }
  return { config, lines: capture.lines, threw };
}

function enabled(extra) {
  return Object.assign({ TRIAL_ENABLED: 'true', TRIAL_API_KEY: KEY }, extra || {});
}

// ---------------------------------------------------------------------------
function exportsSection() {
  console.log('\n--- exports ---');
  check('loadTrialConfig is a function', typeof loadTrialConfig === 'function');
  check('one allowed upstream, OpenRouter by exact base URL',
    show(ALLOWED_UPSTREAMS) === show({ 'https://openrouter.ai/api/v1': 'openrouter' }));
  check('OPENROUTER_BASE_URL is the allowed URL', OPENROUTER_BASE_URL === 'https://openrouter.ai/api/v1');
  check('the two upstream paths', show(UPSTREAM_PATHS) === show({ chat: '/chat/completions', speech: '/audio/transcriptions' }));
  check('the default chat model is DeepSeek V4.1 Flash', DEFAULT_CHAT_MODEL === 'deepseek/deepseek-v4.1-flash-1214');
  check('the default speech model is Whisper Large V3 Turbo', DEFAULT_SPEECH_MODEL === 'openai/whisper-large-v3-turbo');
  check('the defaults are the contract\'s models', DEFAULT_CHAT_MODEL === CONTRACT.CHAT_MODEL && DEFAULT_SPEECH_MODEL === CONTRACT.SPEECH_MODEL);
  check('DEFAULTS and LIMITS are frozen', Object.isFrozen(DEFAULTS) && Object.isFrozen(LIMITS));
  check('one trial is $1 of use', DEFAULTS.usdPerId === 1, show(DEFAULTS));
  check('all trials together are $100 a month', DEFAULTS.monthlyUsdCap === 100);
  check('...and $10 a day, less than the month\'s', DEFAULTS.dailyUsdCap === 10 && DEFAULTS.dailyUsdCap < DEFAULTS.monthlyUsdCap);
  check('three new trials per network per day', DEFAULTS.ipDailyNewIds === 3);
  check('...and five hundred for every network together', DEFAULTS.dailyNewIds === 500 && DEFAULTS.dailyNewIds > DEFAULTS.ipDailyNewIds);
  check('request bodies may fill 24 MiB at once', DEFAULTS.maxInflightBytes === 24 * 1024 * 1024);
  check('...so one network\'s third holds a trial ID\'s calls at their largest',
    Math.floor(DEFAULTS.maxInflightBytes / 3) >= DEFAULTS.maxPerId * DEFAULTS.maxChatBytes,
    show([DEFAULTS.maxInflightBytes, DEFAULTS.maxPerId, DEFAULTS.maxChatBytes]));
  check('a body has a minute to arrive', DEFAULTS.bodyReadTimeoutMs === 60000);
  check('the contract\'s default is the config\'s', CONTRACT.DEFAULT_LIMIT_USD === DEFAULTS.usdPerId);
  check('the audio cap holds a 26 s recording with room to spare',
    DEFAULTS.maxAudioBytes >= 30 * CONTRACT.WAV_BYTES_PER_SECOND + CONTRACT.WAV_HEADER_BYTES, DEFAULTS.maxAudioBytes);
  check('every numeric variable has a default', Object.values(NUMERIC).every(([field]) => typeof DEFAULTS[field] === 'number'));
  check('every default has a variable', show(Object.keys(DEFAULTS).sort()) === show(Object.values(NUMERIC).map(([field]) => field).sort()));
}

function switchSection() {
  console.log('\n--- operator switch ---');
  const none = load({});
  check('an empty env is disabled', none.config && none.config.status === 'disabled');
  check('disabled logs nothing', none.lines.length === 0, show(none.lines));
  check('disabled has no key, route, URL or model',
    none.config.apiKey === null && none.config.route === null && none.config.chatUrl === null
      && none.config.speechUrl === null && none.config.chatModel === null && none.config.speechModel === null);
  check('disabled still carries the numeric limits', none.config.usdPerId === 1 && none.config.ipDailyNewIds === 3);

  for (const value of ['true', '1', ' TRUE ', 'True']) {
    const r = load(enabled({ TRIAL_ENABLED: value }));
    check(`TRIAL_ENABLED=${show(value)} turns it on`, r.config.status === 'ok', show(r.config));
  }
  for (const value of ['false', '0', 'yes', 'on', '', ' ']) {
    const r = load(enabled({ TRIAL_ENABLED: value }));
    check(`TRIAL_ENABLED=${show(value)} stays off`, r.config.status === 'disabled' && r.config.apiKey === null);
  }
  check('a non-string switch stays off', load(enabled({ TRIAL_ENABLED: true })).config.status === 'disabled');
  check('an inherited switch stays off', load(Object.create(enabled())).config.status === 'disabled');
  for (const env of [null, undefined, 42, 'TRIAL_ENABLED=true', []]) {
    const r = load(env);
    check(`env ${show(env)} never throws and is disabled`, r.threw === null && r.config.status === 'disabled');
  }
  const trap = new Proxy({}, { getOwnPropertyDescriptor() { throw new Error('trap'); }, has() { throw new Error('trap'); } });
  check('a throwing env never throws', load(trap).threw === null);
}

function okSection() {
  console.log('\n--- a valid config ---');
  const r = load(enabled());
  const c = r.config;
  check('status ok on the OpenRouter route', c.status === 'ok' && c.route === 'openrouter');
  check('the chat URL', c.chatUrl === 'https://openrouter.ai/api/v1/chat/completions');
  check('the speech URL', c.speechUrl === 'https://openrouter.ai/api/v1/audio/transcriptions');
  check('the default models', c.chatModel === DEFAULT_CHAT_MODEL && c.speechModel === DEFAULT_SPEECH_MODEL);
  check('no problems', Array.isArray(c.problems) && c.problems.length === 0);
  check('one boot line that names route and models only',
    r.lines.length === 1 && r.lines[0].level === 'log'
      && r.lines[0].text === '[trial] free trial enabled route=openrouter chat=deepseek/deepseek-v4.1-flash-1214 speech=openai/whisper-large-v3-turbo',
    show(r.lines));
  check('the config is deeply frozen', Object.isFrozen(c) && Object.isFrozen(c.problems));

  const blanks = load(enabled({ TRIAL_UPSTREAM_BASE_URL: '', TRIAL_CHAT_MODEL: '', TRIAL_SPEECH_MODEL: '' })).config;
  check('blank URL and models mean the defaults', blanks.status === 'ok' && blanks.chatModel === DEFAULT_CHAT_MODEL);

  const other = load(enabled({ TRIAL_CHAT_MODEL: 'nvidia/nemotron-3-ultra-550b-a55b:free', TRIAL_SPEECH_MODEL: 'openai/whisper-large-v3' })).config;
  check('other well-formed models are accepted',
    other.status === 'ok' && other.chatModel === 'nvidia/nemotron-3-ultra-550b-a55b:free' && other.speechModel === 'openai/whisper-large-v3');
}

function credentialSection() {
  console.log('\n--- the credential ---');
  const c = load(enabled()).config;
  check('apiKey is readable', c.apiKey === KEY);
  check('apiKey is not enumerable', !Object.keys(c).includes('apiKey') && !Object.prototype.propertyIsEnumerable.call(c, 'apiKey'));
  check('JSON.stringify never reveals it', !JSON.stringify(c).includes(KEY));
  check('util.inspect never reveals it', !util.inspect(c, { depth: 5 }).includes(KEY));
  check('object spread never copies it', !('apiKey' in { ...c }));
  let written = false;
  try { c.apiKey = 'other'; written = c.apiKey === 'other'; } catch (_e) { written = false; }
  check('apiKey cannot be overwritten', written === false && c.apiKey === KEY);

  for (const [label, value] of [
    ['missing', undefined], ['empty', ''], ['too short', 'short'], ['with a space', 'sk-or abc-12345'],
    ['with a newline', 'sk-or-abc\n12345'], ['non-ASCII', 'sk-or-ключ-12345'], ['too long', 'k'.repeat(513)], ['a number', 12345678],
  ]) {
    const env = enabled();
    if (value === undefined) delete env.TRIAL_API_KEY; else env.TRIAL_API_KEY = value;
    const r = load(env);
    check(`a ${label} key is not_configured`,
      r.config.status === 'not_configured' && r.config.apiKey === null && show(r.config.problems) === show(['TRIAL_API_KEY']),
      show(r.config.problems));
    check(`a ${label} key logs the variable name only`,
      r.lines.length === 1 && r.lines[0].level === 'warn' && r.lines[0].text === '[trial] config invalid: TRIAL_API_KEY', show(r.lines));
  }
}

function upstreamSection() {
  console.log('\n--- the upstream ---');
  for (const url of ['http://127.0.0.1:4010/api/v1', 'http://localhost:4010/api/v1', 'http://[::1]:4010/v1', 'https://127.0.0.1/x']) {
    const c = load(enabled({ TRIAL_UPSTREAM_BASE_URL: url, NODE_ENV: 'test' })).config;
    check(`loopback ${url} is accepted outside production`,
      c.status === 'ok' && c.route === 'loopback' && c.chatUrl === url + '/chat/completions' && c.speechUrl === url + '/audio/transcriptions');
    const prod = load(enabled({ TRIAL_UPSTREAM_BASE_URL: url, NODE_ENV: 'production' }));
    check(`loopback ${url} is refused in production`,
      prod.config.status === 'not_configured' && show(prod.config.problems) === show(['TRIAL_UPSTREAM_BASE_URL']));
    check('the refusal never logs the URL', prod.lines.every((line) => !line.text.includes(url)));
  }
  for (const url of [
    'https://openrouter.ai/api/v1/', 'https://openrouter.ai/api/v2', 'http://openrouter.ai/api/v1', 'https://openrouter.ai.evil.example/api/v1',
    'https://api.openai.com/v1', 'http://127.0.0.1:4010/api/v1/', 'http://127.0.0.1:4010/api?x=1', 'http://127.0.0.1:4010/api#f',
    'http://user:pw@127.0.0.1:4010/api', 'ftp://127.0.0.1/api', 'not a url', 'http://10.0.0.5/api', 'http://127.0.0.1.evil.example/api',
  ]) {
    const r = load(enabled({ TRIAL_UPSTREAM_BASE_URL: url }));
    check(`${url} is refused`, r.config.status === 'not_configured' && r.config.problems.includes('TRIAL_UPSTREAM_BASE_URL'), show(r.config));
    check('and never logged', r.lines.every((line) => !line.text.includes(url)));
  }
  const prodDefault = load(enabled({ NODE_ENV: 'production' })).config;
  check('production with the default upstream is ok', prodDefault.status === 'ok' && prodDefault.route === 'openrouter');
}

function modelSection() {
  console.log('\n--- the models ---');
  for (const model of ['nemotron', 'NVIDIA/Nemotron', 'nvidia/', '/nemotron', 'nvidia/nemotron lightning', 'a/b/c', 'nvidia/nemotron\n', 'x'.repeat(60) + '/y']) {
    const r = load(enabled({ TRIAL_CHAT_MODEL: model }));
    check(`chat model ${show(model)} is refused`, r.config.status === 'not_configured' && r.config.problems.includes('TRIAL_CHAT_MODEL'));
    check('and never logged', r.lines.every((line) => !line.text.includes(model.trim()) || model.trim() === ''));
  }
  for (const model of ['openai/gpt-4o-transcribe', 'whisper-1', 'openai/whisper-', 'openai/whisper-large v3', 'groq/whisper-large-v3']) {
    const r = load(enabled({ TRIAL_SPEECH_MODEL: model }));
    check(`speech model ${show(model)} is refused`, r.config.status === 'not_configured' && r.config.problems.includes('TRIAL_SPEECH_MODEL'));
  }
  const all = load({ TRIAL_ENABLED: 'true', TRIAL_UPSTREAM_BASE_URL: 'x', TRIAL_CHAT_MODEL: 'x', TRIAL_SPEECH_MODEL: 'x' });
  check('every problem is named, in a fixed order',
    show(all.config.problems) === show(['TRIAL_UPSTREAM_BASE_URL', 'TRIAL_CHAT_MODEL', 'TRIAL_SPEECH_MODEL', 'TRIAL_API_KEY']),
    show(all.config.problems));
  check('in one line', all.lines.length === 1
    && all.lines[0].text === '[trial] config invalid: TRIAL_UPSTREAM_BASE_URL,TRIAL_CHAT_MODEL,TRIAL_SPEECH_MODEL,TRIAL_API_KEY');
}

function numbersSection() {
  console.log('\n--- numeric limits ---');
  for (const [name, [field, value]] of Object.entries(NUMERIC)) {
    const set = load(enabled({ [name]: value })).config;
    check(`${name}=${value} sets ${field}`, set[field] === Number(value), show(set[field]));
    for (const bad of ['0', '-1', 'abc', '', ' ', 'NaN', 'Infinity', '1e400']) {
      const c = load(enabled({ [name]: bad })).config;
      check(`${name}=${show(bad)} falls back to the default`, c[field] === DEFAULTS[field] && c.status === 'ok', show(c[field]));
    }
  }
  const integers = Object.entries(NUMERIC).filter(([, [field]]) => Number.isInteger(DEFAULTS[field]) && !/Usd/.test(field) && !/usd/.test(field));
  for (const [name, [field]] of integers) {
    check(`${name}=1.5 falls back (whole numbers only)`, load(enabled({ [name]: '1.5' })).config[field] === DEFAULTS[field]);
    check(`${name} far too large falls back`, load(enabled({ [name]: '99999999999' })).config[field] === DEFAULTS[field]);
  }
  check('TRIAL_USD_PER_ID above its bound falls back', load(enabled({ TRIAL_USD_PER_ID: '101' })).config.usdPerId === 1);
  const days = load(enabled({ TRIAL_DAYS: '7' }));
  check('TRIAL_DAYS, from when a trial had a time limit, sets nothing', days.config.status === load(enabled({})).config.status && !('days' in days.config) && days.lines.length === 1, show(days.lines));
  check('TRIAL_MAX_CHAT_BYTES under its floor falls back',
    load(enabled({ TRIAL_MAX_CHAT_BYTES: '1024' })).config.maxChatBytes === DEFAULTS.maxChatBytes);
  check('TRIAL_MAX_INFLIGHT_BYTES under its floor falls back',
    load(enabled({ TRIAL_MAX_INFLIGHT_BYTES: '65536' })).config.maxInflightBytes === DEFAULTS.maxInflightBytes);
  check('TRIAL_BODY_READ_TIMEOUT_MS under its floor falls back',
    load(enabled({ TRIAL_BODY_READ_TIMEOUT_MS: '500' })).config.bodyReadTimeoutMs === DEFAULTS.bodyReadTimeoutMs);
  check('a fractional daily ceiling is accepted', load(enabled({ TRIAL_DAILY_USD_CAP: '0.5' })).config.dailyUsdCap === 0.5);
  check('a numeric value is accepted as a number too', load(enabled({ TRIAL_IP_DAILY_NEW_IDS: 7 })).config.ipDailyNewIds === 7);
  check('a fractional allowance is accepted', load(enabled({ TRIAL_USD_PER_ID: '0.25' })).config.usdPerId === 0.25);
}

function contractSection() {
  console.log('\n--- the contract ---');
  const frozen = (value) => value === null || typeof value !== 'object'
    || (Object.isFrozen(value) && Object.values(value).every(frozen));
  check('deeply frozen', frozen(CONTRACT));
  check('JSON-comparable', show(JSON.parse(JSON.stringify(CONTRACT))) === show(CONTRACT));
  check('the base path and paths', CONTRACT.BASE_PATH === '/api/trial'
    && show(CONTRACT.PATHS) === show({ chat: '/v1/chat/completions', speech: '/v1/audio/transcriptions', status: '/status' }));
  check('chat and speech sit under one /v1, as OpenRouter\'s do',
    CONTRACT.PATHS.chat === '/v1' + UPSTREAM_PATHS.chat && CONTRACT.PATHS.speech === '/v1' + UPSTREAM_PATHS.speech);
  check('the trial ID is the bearer credential', CONTRACT.ID_HEADER === 'Authorization' && CONTRACT.ID_SCHEME === 'Bearer');
  check('REASONS is the exported list', show(CONTRACT.REASONS) === show(REASONS) && new Set(REASONS).size === REASONS.length);
  check('client-only reasons', show(CONTRACT.CLIENT_ONLY_REASONS) === show(CLIENT_ONLY_REASONS)
    && show(CLIENT_ONLY_REASONS) === show(['network_error', 'aborted', 'unavailable']));
  check('gateway reasons are the rest',
    show(CONTRACT.GATEWAY_REASONS) === show(REASONS.filter((reason) => !CLIENT_ONLY_REASONS.includes(reason))));
  check('a status for exactly the gateway reasons',
    show(Object.keys(CONTRACT.HTTP_STATUS_BY_REASON).sort()) === show(CONTRACT.GATEWAY_REASONS.slice().sort()));
  check('every status is a 4xx or 5xx',
    Object.values(CONTRACT.HTTP_STATUS_BY_REASON).every((status) => Number.isInteger(status) && status >= 400 && status <= 599));
  // An OpenAI-style client retries 408, 409, 429 and 5xx by itself; an answer
  // that cannot change must not be one of them.
  for (const reason of ['trial_spent', 'trial_paused', 'new_id_limit']) {
    const status = CONTRACT.HTTP_STATUS_BY_REASON[reason];
    check(`${reason} is a status no client retries`, [402, 403].includes(status), status);
  }
  const classed = Object.values(CONTRACT.REASON_CLASS).flat();
  check('every reason is in exactly one class', show(classed.slice().sort()) === show(REASONS.slice().sort()));
  check('the classes', show(Object.keys(CONTRACT.REASON_CLASS)) === show(['over', 'month', 'day', 'cooldown', 'retry', 'request', 'silent']));
  check('only a spent trial is over', show(CONTRACT.REASON_CLASS.over) === show(['trial_spent']));
  check('the states', show(CONTRACT.STATES) === show(['new', 'active', 'spent', 'paused'])
    && show(CONTRACT.OVER_STATES) === show(['spent']));
  check('the status keys', show(CONTRACT.STATUS_KEYS) === show(['ok', 'state', 'usedUsd', 'limitUsd', 'days', 'startedAt', 'endsAt',
    'pausedUntil', 'chatModel', 'speechModel']));
  check('the refusal keys', show(CONTRACT.REFUSAL_KEYS) === show(['ok', 'reason', 'httpStatus', 'resetsAt', 'retryAfterMs', 'error'])
    && show(CONTRACT.ERROR_KEYS) === show(['message', 'type', 'code']));
  check('the audio format', CONTRACT.AUDIO_TYPE === 'audio/wav' && CONTRACT.WAV_BYTES_PER_SECOND === 32000 && CONTRACT.WAV_HEADER_BYTES === 44);
  check('the response formats', show(CONTRACT.FORMATS) === show(['json', 'verbose_json']) && CONTRACT.FORMAT_HEADER === 'X-FSB-Response-Format');
}

function filesSection() {
  console.log('\n--- .env.example and fly.toml ---');
  const example = fs.readFileSync(path.join(ROOT, 'showcase', 'server', '.env.example'), 'utf8');
  for (const name of TRIAL_NAMES) {
    check(`.env.example documents ${name}`, new RegExp('^' + name + '=', 'm').test(example));
  }
  check('.env.example leaves the credential empty', /^TRIAL_API_KEY=$/m.test(example));
  check('.env.example leaves the trial off', /^TRIAL_ENABLED=false$/m.test(example));
  for (const [name, [field]] of Object.entries(NUMERIC)) {
    const line = new RegExp('^' + name + '=(.*)$', 'm').exec(example);
    check(`.env.example gives ${name} its default`, !!line && Number(line[1]) === DEFAULTS[field], line && line[1]);
  }
  check('.env.example has no variable of the route this one replaced', !/^STT_/m.test(example));
  const names = (example.match(/^TRIAL_[A-Z_]+(?==)/gm) || []);
  check('.env.example has no TRIAL_ variable the config does not read', show(names.slice().sort()) === show(TRIAL_NAMES.slice().sort()), show(names));
  const source = fs.readFileSync(CONFIG_PATH, 'utf8');
  for (const name of TRIAL_NAMES) check(`config.js reads ${name}`, source.includes("'" + name + "'"));
  const fly = fs.readFileSync(path.join(ROOT, 'fly.toml'), 'utf8');
  check('fly.toml never carries a TRIAL_ value', !/TRIAL_/.test(fly));
  check('config.js never reads process.env', !/process\.env/.test(source));
}

exportsSection();
switchSection();
okSection();
credentialSection();
upstreamSection();
modelSection();
numbersSection();
contractSection();
filesSection();

console.log(`\n=== trial-gateway-config results: ${passed} passed, ${failed} failed ===`);
process.exit(failed > 0 ? 1 : 0);
