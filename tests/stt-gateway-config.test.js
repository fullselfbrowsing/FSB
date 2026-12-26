/**
 * Hosted voice transcription -- boot-time configuration and the wire contract.
 *
 * Covers showcase/server/src/stt/config.js and src/stt/contract.js:
 *   - the operator switch STT_ENABLED defaults off;
 *   - one upstream: OpenRouter's transcription URL by exact match (the
 *     default), plus a loopback URL for tests that is refused in production;
 *   - the model defaults to openai/whisper-large-v3-turbo and must stay a
 *     Whisper model ID;
 *   - invalid or missing config never throws and logs one line that names
 *     variables only, never a value;
 *   - the credential is a non-enumerable property that JSON.stringify,
 *     util.inspect and Object.keys never reveal;
 *   - numeric limits fall back to their defaults when out of range, and the
 *     upstream deadline stays at least 5 s under the client's;
 *   - the contract is deeply frozen, JSON-comparable, and puts every reason in
 *     exactly one class with a status for every gateway reason;
 *   - .env.example documents every STT_* variable with the credential empty,
 *     and fly.toml [env] never carries one.
 *
 * Every case passes a plain env object; process.env is never read or mutated.
 *
 * Run: node tests/stt-gateway-config.test.js
 */

'use strict';

const fs = require('fs');
const path = require('path');
const util = require('util');

const ROOT = path.join(__dirname, '..');
const STT_DIR = path.join(ROOT, 'showcase', 'server', 'src', 'stt');
const CONFIG_PATH = path.join(STT_DIR, 'config.js');
const CONTRACT_PATH = path.join(STT_DIR, 'contract.js');

const {
  loadSttConfig,
  ALLOWED_UPSTREAMS,
  OPENROUTER_URL,
  DEFAULT_MODEL,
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
const STT_NAMES = [
  'STT_ENABLED',
  'STT_API_KEY',
  'STT_UPSTREAM_URL',
  'STT_MODEL',
  'STT_PROVIDER_ROUTING',
  'STT_FREE_SECONDS_PER_MONTH',
  'STT_MONTHLY_USD_CAP',
  'STT_MAX_CLIP_BYTES',
  'STT_MAX_CLIP_SECONDS',
  'STT_MAX_CONCURRENCY',
  'STT_UPSTREAM_TIMEOUT_MS',
  'STT_IP_DAILY_NEW_IDS',
  'STT_IP_REQUESTS_PER_MINUTE',
  'STT_USD_PER_SECOND_CEILING',
];
const NUMERIC_FIELDS = {
  STT_FREE_SECONDS_PER_MONTH: 'freeSecondsPerMonth',
  STT_MONTHLY_USD_CAP: 'monthlyUsdCap',
  STT_MAX_CLIP_BYTES: 'maxClipBytes',
  STT_MAX_CLIP_SECONDS: 'maxClipSeconds',
  STT_MAX_CONCURRENCY: 'maxConcurrency',
  STT_UPSTREAM_TIMEOUT_MS: 'upstreamTimeoutMs',
  STT_IP_DAILY_NEW_IDS: 'ipDailyNewIds',
  STT_IP_REQUESTS_PER_MINUTE: 'ipRequestsPerMinute',
  STT_USD_PER_SECOND_CEILING: 'usdPerSecondCeiling',
};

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
    config = loadSttConfig(env, { log: capture.log });
  } catch (error) {
    threw = error;
  }
  return { config, lines: capture.lines, threw };
}

function enabled(extra) {
  return Object.assign({ STT_ENABLED: 'true', STT_API_KEY: KEY }, extra || {});
}

// ---------------------------------------------------------------------------
function exportsSection() {
  console.log('\n--- exports ---');
  check('loadSttConfig is a function', typeof loadSttConfig === 'function');
  check('one allowed upstream, OpenRouter by exact URL',
    show(ALLOWED_UPSTREAMS) === show({ 'https://openrouter.ai/api/v1/audio/transcriptions': 'openrouter' }));
  check('OPENROUTER_URL is the allowed URL', OPENROUTER_URL === 'https://openrouter.ai/api/v1/audio/transcriptions');
  check('the default model is Whisper Large V3 Turbo', DEFAULT_MODEL === 'openai/whisper-large-v3-turbo');
  check('DEFAULTS and LIMITS are frozen', Object.isFrozen(DEFAULTS) && Object.isFrozen(LIMITS));
  check('DEFAULTS hold one free hour a month and a $10 ceiling',
    DEFAULTS.freeSecondsPerMonth === 3600 && DEFAULTS.monthlyUsdCap === 10, show(DEFAULTS));
}

function switchSection() {
  console.log('\n--- operator switch ---');
  const none = load({});
  check('an empty env is disabled', none.config && none.config.status === 'disabled');
  check('disabled logs nothing', none.lines.length === 0, show(none.lines));
  check('disabled has no key, route or model',
    none.config.apiKey === null && none.config.route === null && none.config.model === null);

  for (const value of ['true', '1', ' TRUE ', 'True']) {
    const r = load(enabled({ STT_ENABLED: value }));
    check(`STT_ENABLED=${show(value)} turns it on`, r.config.status === 'ok', show(r.config));
  }
  for (const value of ['false', '0', 'yes', 'on', '', ' ']) {
    const r = load(enabled({ STT_ENABLED: value }));
    check(`STT_ENABLED=${show(value)} stays disabled`, r.config.status === 'disabled');
  }
  const off = load({ STT_ENABLED: 'false', STT_API_KEY: 'bad key with spaces', STT_UPSTREAM_URL: 'https://evil.test/' });
  check('a disabled config ignores invalid values and logs nothing',
    off.config.status === 'disabled' && off.lines.length === 0 && off.config.problems.length === 0);
}

function routeSection() {
  console.log('\n--- route and model ---');
  const def = load(enabled());
  check('defaults to the OpenRouter URL and route',
    def.config.upstreamUrl === OPENROUTER_URL && def.config.route === 'openrouter');
  check('defaults to the Whisper Large V3 Turbo model', def.config.model === DEFAULT_MODEL);
  const empty = load(enabled({ STT_UPSTREAM_URL: '', STT_MODEL: '' }));
  check('empty URL and model (as in .env.example) take the defaults',
    empty.config.status === 'ok' && empty.config.upstreamUrl === OPENROUTER_URL && empty.config.model === DEFAULT_MODEL);
  const explicit = load(enabled({ STT_UPSTREAM_URL: OPENROUTER_URL, STT_MODEL: 'openai/whisper-large-v3' }));
  check('another Whisper model ID is accepted', explicit.config.status === 'ok' && explicit.config.model === 'openai/whisper-large-v3');

  const badUrls = [
    'https://openrouter.ai/api/v1/audio/transcriptions/',
    'https://openrouter.ai/api/v1/audio/transcriptions?x=1',
    'http://openrouter.ai/api/v1/audio/transcriptions',
    'https://openrouter.ai/api/v1/chat/completions',
    'https://api.openai.com/v1/audio/transcriptions',
    'https://evil.test/api/v1/audio/transcriptions',
    'ftp://127.0.0.1/x',
    'http://user:pw@127.0.0.1:9/x',
    'http://127.0.0.1:9/x?y=1',
    'not a url',
  ];
  for (const url of badUrls) {
    const r = load(enabled({ STT_UPSTREAM_URL: url }));
    check(`refuses upstream ${show(url)}`,
      r.config.status === 'not_configured' && r.config.problems.includes('STT_UPSTREAM_URL'), show(r.config));
  }

  for (const model of ['openai/gpt-4o', 'whisper-large-v3-turbo', 'openai/whisper-', 'openai/whisper-LARGE',
    'openai/whisper-' + 'a'.repeat(65), 'openai/whisper-large v3']) {
    const r = load(enabled({ STT_MODEL: model }));
    check(`refuses model ${show(model.slice(0, 40))}`, r.config.problems.includes('STT_MODEL'));
  }

  for (const key of [undefined, '', 'short', 'has space inside', 'tab\there12345', 'café-0123456789', 'x'.repeat(513)]) {
    const env = enabled();
    if (key === undefined) delete env.STT_API_KEY; else env.STT_API_KEY = key;
    const r = load(env);
    check(`refuses key ${key === undefined ? '(missing)' : `of length ${key.length}`}`,
      r.config.status === 'not_configured' && show(r.config.problems) === show(['STT_API_KEY']));
  }
}

function loopbackSection() {
  console.log('\n--- loopback upstream ---');
  for (const url of ['http://127.0.0.1:4100/v1/audio', 'http://localhost:4100/x', 'http://[::1]:4100/x']) {
    const r = load(enabled({ STT_UPSTREAM_URL: url }));
    check(`accepts loopback ${url} outside production`, r.config.status === 'ok' && r.config.route === 'loopback');
    const prod = load(enabled({ STT_UPSTREAM_URL: url, NODE_ENV: 'production' }));
    check(`refuses loopback ${url} in production`,
      prod.config.status === 'not_configured' && prod.config.problems.includes('STT_UPSTREAM_URL'));
  }
  const prodDefault = load(enabled({ NODE_ENV: 'production' }));
  check('production with the default URL is ok', prodDefault.config.status === 'ok');
}

function numericSection() {
  console.log('\n--- numeric limits ---');
  const def = load({});
  for (const [name, field] of Object.entries(NUMERIC_FIELDS)) {
    check(`${name} defaults to ${DEFAULTS[field]}`, def.config[field] === DEFAULTS[field]);
  }
  const custom = load({
    STT_FREE_SECONDS_PER_MONTH: '1800',
    STT_MONTHLY_USD_CAP: '2.5',
    STT_MAX_CLIP_BYTES: '524288',
    STT_MAX_CLIP_SECONDS: '60',
    STT_MAX_CONCURRENCY: '4',
    STT_UPSTREAM_TIMEOUT_MS: '30000',
    STT_IP_DAILY_NEW_IDS: '3',
    STT_IP_REQUESTS_PER_MINUTE: '10',
    STT_USD_PER_SECOND_CEILING: '0.00002',
  });
  check('valid overrides are taken',
    custom.config.freeSecondsPerMonth === 1800 && custom.config.monthlyUsdCap === 2.5
      && custom.config.maxClipBytes === 524288 && custom.config.maxClipSeconds === 60
      && custom.config.maxConcurrency === 4 && custom.config.upstreamTimeoutMs === 30000
      && custom.config.ipDailyNewIds === 3 && custom.config.ipRequestsPerMinute === 10
      && custom.config.usdPerSecondCeiling === 0.00002, show(custom.config));

  const bad = {
    STT_FREE_SECONDS_PER_MONTH: ['0', '-1', '1.5', '360001', 'abc', ''],
    STT_MONTHLY_USD_CAP: ['0', '-2', '1001', 'Infinity', 'NaN'],
    STT_MAX_CLIP_BYTES: ['16383', String(8 * 1024 * 1024 + 1), '1e3'],
    STT_MAX_CLIP_SECONDS: ['9', '601'],
    STT_MAX_CONCURRENCY: ['0', '65'],
    STT_UPSTREAM_TIMEOUT_MS: ['999', '55001', '60000'],
    STT_IP_DAILY_NEW_IDS: ['0', '1001'],
    STT_IP_REQUESTS_PER_MINUTE: ['0', '1001'],
    STT_USD_PER_SECOND_CEILING: ['0', '0.02'],
  };
  for (const [name, values] of Object.entries(bad)) {
    for (const value of values) {
      const r = load({ [name]: value });
      const field = NUMERIC_FIELDS[name];
      check(`${name}=${show(value)} falls back to the default`, r.config[field] === DEFAULTS[field], show(r.config[field]));
    }
  }
  check('the upstream deadline cap stays 5 s under the client deadline',
    LIMITS.upstreamTimeoutMsMax === CONTRACT.CLIENT_TIMEOUT_MS - 5000 && LIMITS.upstreamTimeoutMsMax <= 55000);
  check('the default upstream deadline fits under the cap', DEFAULTS.upstreamTimeoutMs <= LIMITS.upstreamTimeoutMsMax);
  const routing = load({ STT_PROVIDER_ROUTING: 'true' });
  check('STT_PROVIDER_ROUTING=true turns provider routing on', routing.config.providerRouting === true);
  check('provider routing is off by default', def.config.providerRouting === false);
}

function secretSection() {
  console.log('\n--- credential ---');
  const r = load(enabled());
  const config = r.config;
  check('the key is readable as config.apiKey', config.apiKey === KEY);
  check('JSON.stringify never shows the key', !JSON.stringify(config).includes(KEY));
  check('util.inspect never shows the key', !util.inspect(config, { depth: 5 }).includes(KEY));
  check('Object.keys never lists apiKey', !Object.keys(config).includes('apiKey'));
  check('object spread drops the key', !Object.prototype.hasOwnProperty.call({ ...config }, 'apiKey'));
  check('String(config) never shows the key', !String(config).includes(KEY));
  check('config is deeply frozen', Object.isFrozen(config) && Object.isFrozen(config.problems));
  let assignThrew = false;
  try {
    'use strict';
    config.apiKey = 'replaced';
  } catch (_error) {
    assignThrew = true;
  }
  check('the key cannot be replaced', config.apiKey === KEY, String(assignThrew));
}

function logSection() {
  console.log('\n--- log lines ---');
  const ok = load(enabled());
  check('ok logs exactly one line', ok.lines.length === 1, show(ok.lines));
  check('the ok line names route and model only',
    ok.lines[0] && ok.lines[0].level === 'log'
      && ok.lines[0].text === '[stt] transcription enabled route=openrouter model=openai/whisper-large-v3-turbo');
  const bad = load({ STT_ENABLED: 'true', STT_API_KEY: 'bad key', STT_UPSTREAM_URL: 'https://evil.test/SECRETPATH',
    STT_MODEL: 'MODELSECRET' });
  check('invalid config logs exactly one warn line', bad.lines.length === 1 && bad.lines[0].level === 'warn');
  check('the warn line names variables only',
    /^\[stt\] config invalid: STT_[A-Z_]+(,STT_[A-Z_]+)*$/.test(bad.lines[0].text), bad.lines[0].text);
  check('the warn line never quotes a value',
    !/SECRETPATH|MODELSECRET|bad key|evil/.test(bad.lines[0].text));
  for (const r of [ok, bad]) {
    check('no log line holds the key', r.lines.every((line) => !line.text.includes(KEY)));
  }
  const throwingLog = { log() { throw new Error('boom'); }, warn() { throw new Error('boom'); } };
  let threw = false;
  try {
    loadSttConfig(enabled(), { log: throwingLog });
    loadSttConfig({ STT_ENABLED: '1' }, { log: throwingLog });
  } catch (_error) {
    threw = true;
  }
  check('a throwing logger never breaks boot', !threw);
}

function totalitySection() {
  console.log('\n--- totality ---');
  const odd = [null, undefined, 42, 'env', [], new Proxy({}, { get() { throw new Error('trap'); },
    getOwnPropertyDescriptor() { throw new Error('trap'); } })];
  for (const env of odd) {
    const r = load(env);
    check(`env ${Array.isArray(env) ? '[]' : typeof env} never throws and is disabled`,
      r.threw === null && r.config && r.config.status === 'disabled');
  }
  const inherited = Object.create({ STT_ENABLED: 'true', STT_API_KEY: KEY });
  check('inherited properties are ignored', load(inherited).config.status === 'disabled');
  const numbers = load({ STT_ENABLED: 'true', STT_API_KEY: KEY, STT_MAX_CONCURRENCY: 4 });
  check('a numeric env value is read', numbers.config.maxConcurrency === 4);
  const nonString = load({ STT_ENABLED: true, STT_API_KEY: KEY });
  check('a non-string switch stays disabled', nonString.config.status === 'disabled');
}

function contractSection() {
  console.log('\n--- contract ---');
  function deepFrozen(value) {
    if (value === null || typeof value !== 'object') return true;
    if (!Object.isFrozen(value)) return false;
    return Object.keys(value).every((key) => deepFrozen(value[key]));
  }
  check('CONTRACT is deeply frozen', deepFrozen(CONTRACT));
  check('CONTRACT survives a JSON round trip', show(JSON.parse(JSON.stringify(CONTRACT))) === show(CONTRACT));
  check('reasons are unique', new Set(REASONS).size === REASONS.length);
  check('client-only reasons are in the reason list', CLIENT_ONLY_REASONS.every((r) => REASONS.includes(r)));
  check('gateway reasons are the reasons minus the client-only ones',
    show(CONTRACT.GATEWAY_REASONS) === show(REASONS.filter((r) => !CLIENT_ONLY_REASONS.includes(r))));
  check('every gateway reason has exactly one HTTP status',
    show(Object.keys(CONTRACT.HTTP_STATUS_BY_REASON).sort()) === show(CONTRACT.GATEWAY_REASONS.slice().sort()));
  check('every status is an HTTP error status',
    Object.values(CONTRACT.HTTP_STATUS_BY_REASON).every((s) => Number.isInteger(s) && s >= 400 && s <= 599));
  const classed = [].concat(...Object.values(CONTRACT.REASON_CLASS));
  check('every reason is in exactly one class',
    classed.length === REASONS.length && show(classed.slice().sort()) === show(REASONS.slice().sort()), show(classed));
  check('classes are the six documented ones',
    show(Object.keys(CONTRACT.REASON_CLASS)) === show(['month', 'day', 'cooldown', 'retry', 'recording', 'silent']));
  check('quota and spend cap reasons block for the month',
    CONTRACT.REASON_CLASS.month.includes('quota_exhausted') && CONTRACT.REASON_CLASS.month.includes('spend_cap_reached'));
  check('a missing route (client-only unavailable) cools down', CONTRACT.REASON_CLASS.cooldown.includes('unavailable'));
  check('audio types map to upstream formats',
    show(CONTRACT.AUDIO_TYPES) === show({ 'audio/webm': 'webm', 'audio/ogg': 'ogg', 'audio/mp4': 'mp4' }));
  check('the voice ID travels in a header', CONTRACT.VOICE_ID_HEADER === 'X-FSB-Voice-Id');
  check('reply key sets start with ok',
    CONTRACT.OK_KEYS[0] === 'ok' && CONTRACT.QUOTA_KEYS[0] === 'ok' && CONTRACT.REFUSAL_KEYS[0] === 'ok');
  check('the metering rate matches a 32 kbps recording', CONTRACT.METER_BYTES_PER_SECOND * 8 === 32000);
  check('cool-downs are 6 h and 15 min',
    CONTRACT.COOLDOWN_MS.unavailable === 21600000 && CONTRACT.COOLDOWN_MS.failures === 900000);
  check('paths sit under /api/stt',
    CONTRACT.BASE_PATH === '/api/stt' && CONTRACT.PATHS.transcribe === '/transcribe' && CONTRACT.PATHS.quota === '/quota');
}

function staticSection() {
  console.log('\n--- static checks ---');
  for (const file of [CONFIG_PATH, CONTRACT_PATH]) {
    const source = fs.readFileSync(file, 'utf8');
    const name = path.basename(file);
    check(`${name} never reads process.env`, !/process\.env/.test(source));
    check(`${name} never logs err.message or a stack`, !/err\.message|\.stack\b/.test(source));
    check(`${name} has no console call`, !/console\.(log|warn|error|info)\s*\(/.test(source));
  }

  const envExample = fs.readFileSync(path.join(ROOT, 'showcase', 'server', '.env.example'), 'utf8');
  const envLines = envExample.split(/\r?\n/);
  for (const name of STT_NAMES) {
    check(`.env.example documents ${name}`, envLines.filter((line) => line.startsWith(`${name}=`)).length === 1);
  }
  check('.env.example has STT_API_KEY= with an empty value', envLines.includes('STT_API_KEY='));
  check('.env.example has STT_ENABLED=false', envLines.includes('STT_ENABLED=false'));
  check('.env.example leaves STT_UPSTREAM_URL and STT_MODEL empty (defaults apply)',
    envLines.includes('STT_UPSTREAM_URL=') && envLines.includes('STT_MODEL='));
  check('.env.example has provider routing off', envLines.includes('STT_PROVIDER_ROUTING=false'));
  for (const [name, field] of Object.entries(NUMERIC_FIELDS)) {
    check(`.env.example ${name} matches DEFAULTS`, envLines.includes(`${name}=${DEFAULTS[field]}`));
  }
  check('.env.example names the upstream and the model',
    envExample.includes(OPENROUTER_URL) && envExample.includes(DEFAULT_MODEL));
  const sttBlock = envExample.slice(envExample.indexOf('# Hosted voice transcription'));
  check('the STT block says the key is set with fly secrets set', sttBlock.includes('fly secrets set'));
  check('.env.example keeps the STT block after the Jev block',
    envExample.indexOf('JEV_ENABLED=') > 0 && envExample.indexOf('JEV_ENABLED=') < envExample.indexOf('STT_ENABLED='));

  const flyToml = fs.readFileSync(path.join(ROOT, 'fly.toml'), 'utf8');
  check('fly.toml carries no STT_ variable', !flyToml.includes('STT_'));
}

const sections = [exportsSection, switchSection, routeSection, loopbackSection, numericSection, secretSection,
  logSection, totalitySection, contractSection, staticSection];

function main() {
  console.log('--- stt-gateway-config ---');
  for (const section of sections) section();
  console.log(`\n=== stt-gateway-config results: ${passed} passed, ${failed} failed ===`);
  process.exit(failed > 0 ? 1 : 0);
}

main();
