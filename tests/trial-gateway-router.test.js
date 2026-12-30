/**
 * The FSB free trial -- the /api/trial router.
 *
 * Covers showcase/server/src/routes/trial.js in an in-process app built in the
 * production middleware order (trust proxy, CORS, the global JSON parser, the
 * router, a generic error handler that must never be reached), against the
 * loopback fake upstream:
 *   - every refusal in pipeline order, with the contract's status and keys;
 *   - only what the trial's clients send goes upstream: function tools and
 *     text, built from an allowlist, and a body too wide or too deep to parse
 *     safely is refused before it is parsed;
 *   - only an extension's pages, or a caller with no origin, may call;
 *   - a chat answer is passed on as it arrives, with the model forced, routing
 *     fields dropped and the cost metered to the trial;
 *   - a transcription forwards the audio byte for byte and meters its cost on
 *     the same meter;
 *   - the trial's allowance and its days, the monthly and the daily ceiling
 *     (also after a restart), new trial IDs per network, for one IPv6 /48 and
 *     for every network per day, the per-IP rate, calls per trial ID, and the
 *     no-queue semaphore;
 *   - request bodies in memory at once, for one network and for all, the
 *     time a body has to arrive, and that a call keeps nothing of its request
 *     while it waits for the answer;
 *   - every call is charged: its trial holds what it may cost while it runs,
 *     a caller that leaves or stops reading is metered at the cost the
 *     upstream reports, a call no answer came for in time is charged to its
 *     trial, and so is what a stopped server left held;
 *   - upstream failures meter nothing;
 *   - a server that is stopping finishes its calls and starts no new one;
 *   - GET /status with and without a trial ID;
 *   - the requests of the extension's mic and of the Android app, as they write
 *     them;
 *   - no log line, table cell or refusal carries a trial ID, an IP, the key,
 *     a prompt, an answer, audio or a transcript;
 *   - a static scan of src/trial and routes/trial.js.
 *
 * Needs showcase/server's better-sqlite3: run it on the Node that built it.
 *
 * Run: node tests/trial-gateway-router.test.js
 */

'use strict';

const fs = require('fs');
const http = require('http');
const net = require('net');
const path = require('path');
const v8 = require('v8');
const vm = require('vm');

const ROOT = path.join(__dirname, '..');
const SERVER = path.join(ROOT, 'showcase', 'server');
const SERVER_NM = path.join(SERVER, 'node_modules');
const TRIAL_DIR = path.join(SERVER, 'src', 'trial');
const ROUTE_PATH = path.join(SERVER, 'src', 'routes', 'trial.js');

const Database = require(require.resolve('better-sqlite3', { paths: [SERVER_NM] }));
const express = require(require.resolve('express', { paths: [SERVER_NM] }));
const { initializeDatabase } = require(path.join(SERVER, 'src', 'db', 'schema'));
const { createGlobalJsonParser } = require(path.join(SERVER, 'src', 'middleware', 'global-json-parser'));
const CORS_POLICY_PATH = path.join(SERVER, 'src', 'middleware', 'cors-policy.js');
const { createCorsPolicy } = require(CORS_POLICY_PATH);
const createTrialRouter = require(ROUTE_PATH);
const { loadTrialConfig, DEFAULT_CHAT_MODEL, DEFAULT_SPEECH_MODEL } = require(path.join(TRIAL_DIR, 'config.js'));
const { CONTRACT } = require(path.join(TRIAL_DIR, 'contract.js'));
const ledger = require(path.join(TRIAL_DIR, 'ledger.js'));
const CHAT_REQUEST = require(path.join(TRIAL_DIR, 'chat-request.js'));
const fake = require('./fixtures/trial-fake-upstream');
// The extension's own request and its reading of the reply (micSection).
const VoiceTranscribe = require(path.join(ROOT, 'extension', 'utils', 'voice-transcribe.js'));

let passed = 0;
let failed = 0;
function check(label, cond, detail) {
  if (cond) { passed += 1; console.log(`  PASS: ${label}`); }
  else { failed += 1; console.log(`  FAIL: ${label}${detail === undefined ? '' : ` -- ${detail}`}`); }
}
function show(value) {
  try { return JSON.stringify(value); } catch (_e) { return String(value); }
}
function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

const KEY = 'sk-or-test-ROUTER-SECRET-77aa99bb';
const PROMPT_MARKER = 'SECRET-PROMPT-open-my-bank';
const ANSWER_MARKER = 'SECRET-ANSWER-the-balance';
const TRANSCRIPT_MARKER = 'SECRET-TRANSCRIPT-call-mum';
const UPSTREAM_ERROR_MARKER = 'SECRET-UPSTREAM-ERROR';
const BODY_MARKER = 'SECRET-BODY-what-was-asked';
const WAV = fake.makeWav(2, 0x5a);
const WAV_B64 = WAV.toString('base64');
const NOW = Date.UTC(2026, 11, 16, 12, 0, 0);
const DAY = 24 * 60 * 60 * 1000;
const IP_A = '203.0.113.10';
const IP_B = '198.51.100.20';
const IP_C = '192.0.2.30';
const IP_D = '192.0.2.40';
const EXTENSION_ORIGIN = 'chrome-extension://abcdefghijklmnopabcdefghijklmnop';
// More trial IDs, by number, for the cases that need many.
const MORE_IDS = '00000000-0000-4000-8000-';
const idNo = (n) => MORE_IDS + String(n).padStart(12, '0');
const IDS = [
  '3f2b8c1e-7a4d-4e2f-9b6a-1c2d3e4f5a6b',
  '9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d',
  '11111111-2222-4333-8444-555555555555',
  '66666666-7777-4888-9999-aaaaaaaaaaaa',
  'abcdefab-cdef-4abc-8def-abcdefabcdef',
];
const CHAT = {
  model: 'openai/gpt-5.5',
  stream: true,
  messages: [{ role: 'system', content: 'You drive a browser.' }, { role: 'user', content: PROMPT_MARKER }],
  tools: [{ type: 'function', function: { name: 'click', parameters: { type: 'object', properties: {} } } }],
  temperature: 0.2,
};
const everything = { logs: [], refusals: [], dbs: [] };

function quietly(fn) {
  const originalLog = console.log;
  console.log = () => {};
  try {
    return fn();
  } finally {
    console.log = originalLog;
  }
}

function freshDb() {
  const db = new Database(':memory:');
  quietly(() => initializeDatabase(db));
  everything.dbs.push(db);
  return db;
}

async function makeApp(upstream, envExtra, options = {}) {
  const db = options.db || freshDb();
  const clock = options.clock || { now: NOW };
  const logs = [];
  const keep = (line) => { logs.push(String(line)); everything.logs.push(String(line)); };
  const config = loadTrialConfig(Object.assign({
    TRIAL_ENABLED: 'true',
    TRIAL_API_KEY: KEY,
    TRIAL_UPSTREAM_BASE_URL: upstream ? upstream.baseUrl : 'http://127.0.0.1:9/api/v1',
    TRIAL_SPEECH_TIMEOUT_MS: '5000',
  }, envExtra || {}), { log: null });
  const genericHits = [];
  const router = createTrialRouter({
    db,
    config,
    fetchImpl: options.fetchImpl || ((...args) => globalThis.fetch(...args)),
    now: () => clock.now,
    log: { log: keep, warn: keep, error: keep },
    callerStallMs: options.callerStallMs,
  });
  const app = express();
  app.set('trust proxy', 1);
  app.use(createCorsPolicy());
  app.use(createGlobalJsonParser());
  if (options.before) app.use(options.before);
  app.use(CONTRACT.BASE_PATH, router);
  app.use((err, req, res, _next) => {
    genericHits.push(req.path);
    res.status(500).json({ error: 'generic' });
  });
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}${CONTRACT.BASE_PATH}`;
  return {
    db,
    config,
    clock,
    logs,
    genericHits,
    router,
    server,
    base,
    close: () => new Promise((resolve) => {
      server.close(() => resolve());
      if (typeof server.closeAllConnections === 'function') server.closeAllConnections();
    }),
  };
}

async function send(url, init) {
  const res = await fetch(url, init);
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch (_e) {
    json = null;
  }
  if (res.status !== 200) everything.refusals.push(text);
  return { status: res.status, headers: res.headers, json, text };
}

function headersFor({ id, ip, type, headers }) {
  const h = Object.assign({}, headers || {});
  if (type !== null && type !== undefined) h['Content-Type'] = type;
  if (id !== null) h[CONTRACT.ID_HEADER] = `${CONTRACT.ID_SCHEME} ${id}`;
  if (ip !== null) h['Fly-Client-IP'] = ip;
  return h;
}

function chat(app, { id = IDS[0], ip = IP_A, type = 'application/json', body = CHAT, headers } = {}) {
  return send(app.base + CONTRACT.PATHS.chat, {
    method: 'POST',
    headers: headersFor({ id, ip, type, headers }),
    body: typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body),
  });
}

function speech(app, { id = IDS[0], ip = IP_A, type = CONTRACT.AUDIO_TYPE, body = WAV, format, headers } = {}) {
  const extra = Object.assign({}, headers || {});
  if (format !== undefined) extra[CONTRACT.FORMAT_HEADER] = format;
  return send(app.base + CONTRACT.PATHS.speech, { method: 'POST', headers: headersFor({ id, ip, type, headers: extra }), body });
}

function status(app, { id = IDS[0], ip = IP_A, headers } = {}) {
  return send(app.base + CONTRACT.PATHS.status, { method: 'GET', headers: headersFor({ id, ip, type: null, headers }) });
}

function sameKeys(value, keys) {
  return value !== null && typeof value === 'object' && show(Object.keys(value).sort()) === show(keys.slice().sort());
}

/** A refusal with exactly the contract's keys, its status, and a fixed sentence (the reason's own, unless another is named). */
function isRefusal(r, reason, sentence = createTrialRouter.SENTENCES[reason]) {
  return r.status === CONTRACT.HTTP_STATUS_BY_REASON[reason]
    && sameKeys(r.json, CONTRACT.REFUSAL_KEYS)
    && r.json.ok === false
    && r.json.reason === reason
    && r.json.httpStatus === r.status
    && sameKeys(r.json.error, CONTRACT.ERROR_KEYS)
    && r.json.error.type === CONTRACT.ERROR_TYPE
    && r.json.error.code === reason
    && r.json.error.message.startsWith(`${CONTRACT.ERROR_PREFIX}${reason} `)
    && r.json.error.message === `${CONTRACT.ERROR_PREFIX}${reason} ${sentence}`
    && r.headers.get('cache-control') === 'no-store';
}

/** The same JSON value, whatever the order of its keys. */
function sameJson(a, b) {
  const canon = (value) => {
    if (Array.isArray(value)) return value.map(canon);
    if (value === null || typeof value !== 'object') return value;
    return Object.fromEntries(Object.keys(value).sort().map((key) => [key, canon(value[key])]));
  };
  return show(canon(a)) === show(canon(b));
}

async function until(test, ms = 2000) {
  const end = Date.now() + ms;
  while (!test() && Date.now() < end) await wait(10);
  return test();
}

/**
 * The way to the upstream, with a door. A call that reaches the door while it
 * is shut waits there, so a test can say for certain that calls were in flight
 * together. A delay at the upstream cannot: on a busy machine the first call's
 * delay is over before the last call has been read.
 */
function doorway() {
  let shut = false;
  const waiting = [];
  return {
    fetchImpl: (...args) => (shut
      ? new Promise((resolve) => { waiting.push(resolve); }).then(() => globalThis.fetch(...args))
      : globalThis.fetch(...args)),
    shut() { shut = true; },
    open() { shut = false; for (const go of waiting.splice(0)) go(); },
    waiting: () => waiting.length,
  };
}

/**
 * Calls made at once, and their answers. The door stays shut until each of
 * them has been refused or stands at it, so they are decided against each other.
 */
async function together(door, calls) {
  door.shut();
  let answered = 0;
  const answers = calls.map((call) => call().then((r) => { answered += 1; return r; }));
  await until(() => answered + door.waiting() >= calls.length, 10000);
  door.open();
  return Promise.all(answers);
}

/** How many connections the app's server has open. */
function connections(app) {
  return new Promise((resolve) => app.server.getConnections((_fault, count) => resolve(count)));
}

/** The garbage collector, switched on from inside: the suites run as plain `node file`. */
function collector() {
  v8.setFlagsFromString('--expose-gc');
  return vm.runInNewContext('gc');
}

/**
 * Once a section's calls have ended, none of them holds anything: not on a
 * trial, not under a ceiling, not a place among the calls, not a byte of room.
 */
async function nothingHeld(app, label) {
  const idle = () => {
    const load = app.router.load();
    return load.calls === 0 && load.bodyBytes === 0 && load.networks === 0 && load.heldUsd === 0;
  };
  await until(idle);
  const held = app.db.prepare('SELECT COUNT(*) AS n FROM trial_ids WHERE held_usd <> 0').get().n;
  check(`${label}: no call is left holding anything`, idle() && held === 0, show({ load: app.router.load(), held }));
}

/** A POST as it goes over the wire: its head, then `body`. */
function requestText(app, urlPath, headers, body = '') {
  const url = new URL(app.base + urlPath);
  const lines = [`POST ${url.pathname} HTTP/1.1`, `Host: ${url.host}`];
  for (const [name, value] of Object.entries(headers)) lines.push(`${name}: ${value}`);
  return lines.join('\r\n') + '\r\n\r\n' + body;
}

/**
 * A caller on a bare connection: it sends the head of a POST and `body`, which
 * may be less than the head declares, and reads the answer only if told to.
 */
function rawPost(app, urlPath, headers, body = '', { read = true } = {}) {
  return new Promise((resolve, reject) => {
    const url = new URL(app.base + urlPath);
    const socket = net.connect({ host: url.hostname, port: Number(url.port) });
    const got = [];
    const caller = { socket, closed: false, text: () => Buffer.concat(got).toString('latin1') };
    caller.ended = new Promise((done) => socket.once('close', () => { caller.closed = true; done(); }));
    socket.on('error', () => {});
    socket.once('error', reject);
    socket.once('connect', () => {
      socket.write(requestText(app, urlPath, headers, body));
      if (read) socket.on('data', (chunk) => got.push(chunk));
      resolve(caller);
    });
  });
}

/** The answer a bare connection has read, in the shape `send` gives it, or null while it is not whole. */
function answerOf(caller) {
  const raw = caller.text();
  const at = raw.indexOf('\r\n\r\n');
  if (at < 0) return null;
  const head = raw.slice(0, at).split('\r\n');
  const headers = new Map(head.slice(1).map((line) => [line.slice(0, line.indexOf(':')).toLowerCase(), line.slice(line.indexOf(':') + 1).trim()]));
  const length = Number(headers.get('content-length'));
  const text = raw.slice(at + 4);
  if (!Number.isFinite(length) || text.length < length) return null;
  let json = null;
  try { json = JSON.parse(text.slice(0, length)); } catch (_e) { json = null; }
  return {
    status: Number(head[0].split(' ')[1]),
    headers: { get: (name) => (headers.has(name) ? headers.get(name) : null) },
    text: text.slice(0, length),
    json,
  };
}

function monthly(db, kind, outcome) {
  return db.prepare('SELECT * FROM trial_monthly WHERE kind = ? AND outcome = ?').get(kind, outcome) || null;
}

function trialRow(db, id) {
  return db.prepare('SELECT * FROM trial_ids WHERE trial_key = ?').get(ledger.trialKeyFor(id)) || null;
}

function near(a, b) {
  return typeof a === 'number' && Math.abs(a - b) < 1e-9;
}

async function gateSection(upstream) {
  console.log('\n--- refusals before the upstream ---');
  const before = upstream.requests.length;

  const off = await makeApp(upstream, { TRIAL_ENABLED: 'false' });
  check('a trial that is switched off answers disabled', isRefusal(await chat(off), 'disabled'));
  check('...for a transcription too', isRefusal(await speech(off), 'disabled'));
  check('...and for the status', isRefusal(await status(off), 'disabled'));
  await off.close();

  const broken = await makeApp(upstream, { TRIAL_API_KEY: 'short' });
  check('a config that is not valid answers not_configured', isRefusal(await chat(broken), 'not_configured'));
  await broken.close();

  const app = await makeApp(upstream);
  let r = await chat(app, { id: null });
  check('no trial ID is invalid_request', isRefusal(r, 'invalid_request'), r.text);
  r = await chat(app, { id: 'not-a-uuid' });
  check('a trial ID that is no v4 UUID is invalid_request', isRefusal(r, 'invalid_request'), r.text);
  r = await chat(app, { id: null, headers: { Authorization: `Basic ${IDS[0]}` } });
  check('a trial ID outside the Bearer scheme is invalid_request', isRefusal(r, 'invalid_request'), r.text);
  r = await chat(app, { id: null, headers: { Authorization: `Bearer ${KEY}` } });
  check('an API key in place of a trial ID is invalid_request', isRefusal(r, 'invalid_request'), r.text);

  r = await chat(app, { type: 'text/plain' });
  check('a chat request that is not JSON is unsupported_media_type', isRefusal(r, 'unsupported_media_type'), r.text);
  r = await speech(app, { type: 'audio/webm' });
  check('audio that is not WAV is unsupported_media_type', isRefusal(r, 'unsupported_media_type'), r.text);
  r = await chat(app, { headers: { 'Content-Encoding': 'gzip' } });
  check('a compressed body is unsupported_media_type', isRefusal(r, 'unsupported_media_type'), r.text);
  r = await speech(app, { format: 'srt' });
  check('a transcript format outside the contract is invalid_request', isRefusal(r, 'invalid_request'), r.text);

  r = await chat(app, { body: JSON.stringify({ messages: [{ role: 'user', content: 'x'.repeat(app.config.maxChatBytes) }] }) });
  check('a chat request over the size limit is payload_too_large', isRefusal(r, 'payload_too_large'), r.text.slice(0, 200));
  r = await speech(app, { body: fake.makeWav(41) });
  check('a recording over the size limit is payload_too_large', isRefusal(r, 'payload_too_large'), r.text.slice(0, 200));

  r = await chat(app, { body: '{"messages": [' });
  check('JSON that does not parse is invalid_request', isRefusal(r, 'invalid_request'), r.text);
  r = await chat(app, { body: { stream: true } });
  check('a chat request without messages is invalid_request', isRefusal(r, 'invalid_request'), r.text);
  r = await chat(app, { body: { stream: true, messages: ['hello'] } });
  check('messages that are not objects are invalid_request', isRefusal(r, 'invalid_request'), r.text);
  r = await chat(app, { body: [CHAT] });
  check('a body that is no object is invalid_request', isRefusal(r, 'invalid_request'), r.text);

  const stereo = Buffer.from(WAV);
  stereo.writeUInt16LE(2, 22);
  r = await speech(app, { body: stereo });
  check('a WAV that is not one channel is unsupported_media_type', isRefusal(r, 'unsupported_media_type'), r.text);
  const fast = Buffer.from(WAV);
  fast.writeUInt32LE(48000, 24);
  r = await speech(app, { body: fast });
  check('a WAV at another sample rate is unsupported_media_type', isRefusal(r, 'unsupported_media_type'), r.text);
  r = await speech(app, { body: Buffer.from('RIFF') });
  check('a WAV with no samples is unsupported_media_type', isRefusal(r, 'unsupported_media_type'), r.text);

  r = await send(app.base + '/v1/models', { method: 'GET', headers: headersFor({ id: IDS[0], ip: IP_A }) });
  check('another path is a typed not_found, not the site', isRefusal(r, 'not_found'), r.text);
  r = await send(app.base + CONTRACT.PATHS.chat, { method: 'GET', headers: headersFor({ id: IDS[0], ip: IP_A }) });
  check('another method is a typed not_found', isRefusal(r, 'not_found'), r.text);

  check('none of it reached the upstream', upstream.requests.length === before, String(upstream.requests.length - before));
  check('none of it began a trial', app.db.prepare('SELECT COUNT(*) AS n FROM trial_ids').get().n === 0);
  check('none of it took a place for a new trial ID', app.db.prepare('SELECT COUNT(*) AS n FROM trial_ip_new_ids').get().n === 0);
  check('each refusal was counted by kind and reason',
    monthly(app.db, 'chat', 'invalid_request').requests === 8 && monthly(app.db, 'speech', 'unsupported_media_type').requests === 4
    && monthly(app.db, 'other', 'not_found').requests === 2,
    show(app.db.prepare('SELECT kind, outcome, requests FROM trial_monthly').all()));
  check('the generic error handler was never reached', app.genericHits.length === 0, show(app.genericHits));
  check('a refused chat body leaves one line naming the rule it broke, and no refusal anything else',
    show(app.logs) === show(['json', 'messages', 'messages', 'body'].map((rule) => `[trial] chat body refused rule=${rule}`)), show(app.logs));
  await nothingHeld(app, 'refusals');
  await app.close();
}

async function chatSection(upstream) {
  console.log('\n--- a chat answer ---');
  upstream.setMode({ mode: 'ok', pieces: ['Opening ', ANSWER_MARKER, ' now.'], usage: undefined });
  const app = await makeApp(upstream);
  const body = Object.assign({}, CHAT, {
    max_tokens: 999999,
    models: ['anthropic/claude-opus-5-6'],
    provider: { order: ['expensive'] },
    plugins: [{ id: 'web' }],
    user: 'someone',
    n: 4,
  });
  let before = upstream.requests.length;
  let r = await chat(app, { body, headers: { 'x-session-id': 'run-42', 'X-Title': 'FSB', Cookie: 'a=b' } });
  check('a streamed answer is 200', r.status === 200, r.text.slice(0, 300));
  check('...as an event stream', /^text\/event-stream/.test(r.headers.get('content-type') || ''), r.headers.get('content-type'));
  check('...that no cache keeps', r.headers.get('cache-control') === 'no-store');
  check('...with every piece of the answer', r.text.includes('Opening ') && r.text.includes(ANSWER_MARKER) && r.text.includes(' now.'));
  check('...the usage chunk', r.text.includes('"prompt_tokens":1200'));
  check('...and the end mark', r.text.trimEnd().endsWith('data: [DONE]'));
  check('exactly one request went upstream', upstream.requests.length === before + 1);
  let seen = upstream.requests[upstream.requests.length - 1];
  check('...with the server key', seen.headers.authorization === `Bearer ${KEY}`);
  check('...to the trial model, whatever was asked for', seen.body.model === DEFAULT_CHAT_MODEL, seen.body.model);
  check('...with the messages, tools and temperature as they came',
    show(seen.body.messages) === show(CHAT.messages) && show(seen.body.tools) === show(CHAT.tools) && seen.body.temperature === 0.2);
  check('...the output capped', seen.body.max_tokens === app.config.maxOutputTokens, String(seen.body.max_tokens));
  check('...usage asked for', show(seen.body.usage) === show({ include: true }) && show(seen.body.stream_options) === show({ include_usage: true }));
  check('...only providers that keep nothing, below the price a call is held at, whatever routing was asked for',
    show(seen.body.provider) === show({ zdr: true, data_collection: 'deny', max_price: { prompt: 0.2, completion: 0.8 } }), show(seen.body.provider));
  check('...and no other routing field, plugin or user name',
    !('models' in seen.body) && !('plugins' in seen.body) && !('user' in seen.body) && !('n' in seen.body),
    show(Object.keys(seen.body)));
  check('the session ID is passed on for prompt caching', seen.headers['x-session-id'] === 'run-42');
  check('no other header of the caller goes upstream', !('x-title' in seen.headers) && !('cookie' in seen.headers) && !('fly-client-ip' in seen.headers));
  check('the trial ID never goes upstream', !show(seen.headers).includes(IDS[0]) && !seen.rawBody.includes(IDS[0]));

  let row = trialRow(app.db, IDS[0]);
  check('the trial began at the call', row !== null && row.started_at === NOW, show(row));
  check('...and holds what the provider charged', row !== null && near(row.used_usd, fake.DEFAULT_USAGE.cost) && row.chat_requests === 1, show(row));
  let m = monthly(app.db, 'chat', 'ok');
  check('the month counts the call, its tokens and its cost',
    m !== null && m.requests === 1 && m.input_tokens === 1200 && m.output_tokens === 34
    && near(m.cost_provider_usd, fake.DEFAULT_USAGE.cost) && m.cost_estimate_usd === 0 && near(m.cap_accrued_usd, fake.DEFAULT_USAGE.cost)
    && m.bytes === Buffer.byteLength(JSON.stringify(body)),
    show(m));
  check('one log line tells of the attempt', app.logs.length === 1 && app.logs[0].startsWith('[trial] attempt {'), show(app.logs));
  const line = JSON.parse(app.logs[0].slice('[trial] attempt '.length));
  check('...with only the allowlisted keys', Object.keys(line).every((k) => ledger.LOG_KEYS.includes(k)), show(line));
  check('...and what it cost', line.kind === 'chat' && line.outcome === 'ok' && line.costSource === 'provider' && line.inputTokens === 1200);

  let s = await status(app);
  check('the status has exactly the contract keys', s.status === 200 && sameKeys(s.json, CONTRACT.STATUS_KEYS), s.text);
  check('...says the trial is active', s.json.ok === true && s.json.state === 'active');
  check('...what it used, of how much', s.json.usedUsd === 0.000027 && s.json.limitUsd === 1 && s.json.days === 30, s.text);
  check('...when it began and when it ends',
    s.json.startedAt === new Date(NOW).toISOString() && s.json.endsAt === new Date(NOW + 30 * DAY).toISOString() && s.json.pausedUntil === null, s.text);
  check('...and the two models', s.json.chatModel === DEFAULT_CHAT_MODEL && s.json.speechModel === DEFAULT_SPEECH_MODEL);

  // A call that waits for a whole answer cannot be told from one that hangs,
  // and neither client makes one, so it is refused.
  const whole = Object.assign({}, CHAT, { max_completion_tokens: 64 });
  delete whole.stream;
  before = upstream.requests.length;
  r = await chat(app, { body: whole });
  check('an answer asked for whole is refused', isRefusal(r, 'invalid_request'), r.text.slice(0, 200));
  check('...before anything goes upstream', upstream.requests.length === before);
  r = await chat(app, { body: Object.assign({}, whole, { stream: true }) });
  seen = upstream.requests[upstream.requests.length - 1];
  check('a smaller output limit is kept', r.status === 200 && seen.body.max_tokens === 64, String(seen.body.max_tokens));
  check('...and the call asks for a stream with its usage', seen.body.stream === true && show(seen.body.stream_options) === show({ include_usage: true }));
  row = trialRow(app.db, IDS[0]);
  check('it is metered too', near(row.used_usd, 2 * fake.DEFAULT_USAGE.cost) && row.chat_requests === 2, show(row));

  upstream.setMode({ mode: 'ok-no-usage' });
  r = await chat(app, { id: IDS[1] });
  row = trialRow(app.db, IDS[1]);
  const bytes = Buffer.byteLength(JSON.stringify(CHAT));
  const inputTokens = Math.ceil(bytes / 3);
  check('an answer without a usage chunk is still passed on', r.status === 200 && r.text.includes(ANSWER_MARKER));
  check('...and metered by size at the upper price',
    row !== null && row.used_usd > 0 && row.used_usd >= (inputTokens * app.config.inputUsdPerMtokCeiling) / 1e6, show(row));
  m = monthly(app.db, 'chat', 'ok');
  check('...as an estimate', m.cost_estimate_usd > 0 && near(m.cost_provider_usd, 2 * fake.DEFAULT_USAGE.cost), show(m));
  check('...with the tokens estimated from the bytes', m.input_tokens === 2400 + inputTokens, show(m));

  upstream.setMode({ mode: 'ok', pieces: undefined });
  check('the generic error handler was never reached', app.genericHits.length === 0);
  await nothingHeld(app, 'chat');
  await app.close();
}

async function speechSection(upstream) {
  console.log('\n--- a transcription ---');
  upstream.setMode({ mode: 'ok', text: TRANSCRIPT_MARKER, seconds: undefined, cost: undefined });
  const app = await makeApp(upstream);
  let r = await speech(app, { format: 'verbose_json' });
  check('a transcription is 200', r.status === 200, r.text);
  check('...with the text', r.json && r.json.text === TRANSCRIPT_MARKER);
  check('...only the keys of the contract', Object.keys(r.json).every((k) => CONTRACT.SPEECH_KEYS.includes(k)), show(Object.keys(r.json)));
  check('...segments holding the noise scores only',
    Array.isArray(r.json.segments) && r.json.segments.length === 2 && r.json.segments.every((seg) => sameKeys(seg, CONTRACT.SEGMENT_KEYS)), show(r.json.segments));
  check('...and no cache keeping it', r.headers.get('cache-control') === 'no-store');
  const seen = upstream.requests[upstream.requests.length - 1];
  check('the audio went upstream byte for byte', Buffer.isBuffer(seen.audio) && seen.audio.equals(WAV));
  check('...with the server key', seen.headers.authorization === `Bearer ${KEY}`);
  check('...to the trial speech model', seen.fields.model === DEFAULT_SPEECH_MODEL, show(seen.fields));
  check('...in the format asked for', seen.fields.response_format === 'verbose_json');
  check('...and without the trial ID', !show(seen.headers).includes(IDS[0]) && !show(seen.fields).includes(IDS[0]));
  let row = trialRow(app.db, IDS[0]);
  check('it begins the trial and counts on its one meter',
    row !== null && row.started_at === NOW && near(row.used_usd, fake.DEFAULT_SPEECH_COST) && row.speech_requests === 1 && row.chat_requests === 0, show(row));
  let m = monthly(app.db, 'speech', 'ok');
  check('the month counts the seconds the provider reported, when longer than the file',
    m !== null && m.requests === 1 && near(m.seconds, fake.DEFAULT_SECONDS) && near(m.cost_provider_usd, fake.DEFAULT_SPEECH_COST) && m.bytes === WAV.length, show(m));

  r = await speech(app);
  check('without a format the answer is the text alone', r.status === 200 && show(r.json) === show({ text: TRANSCRIPT_MARKER }), r.text);
  check('...asked for as json', upstream.requests[upstream.requests.length - 1].fields.response_format === 'json');

  upstream.setMode({ seconds: 0.1 });
  await speech(app, { id: IDS[1] });
  m = monthly(app.db, 'speech', 'ok');
  check('a provider that reports less than the file holds is not believed',
    near(m.seconds, 2 * fake.DEFAULT_SECONDS + 2), show(m));

  upstream.setMode({ mode: 'ok-no-usage', seconds: undefined });
  await speech(app, { id: IDS[2] });
  row = trialRow(app.db, IDS[2]);
  check('a transcription without a price is metered by its length at the upper price',
    row !== null && near(row.used_usd, 2 * app.config.usdPerAudioSecondCeiling), show(row));

  upstream.setMode({ mode: 'ok' });
  await chat(app);
  row = trialRow(app.db, IDS[0]);
  check('tasks and voice share the meter',
    near(row.used_usd, 2 * fake.DEFAULT_SPEECH_COST + fake.DEFAULT_USAGE.cost) && row.chat_requests === 1 && row.speech_requests === 2, show(row));
  upstream.setMode({ mode: 'ok', text: undefined });
  check('the generic error handler was never reached', app.genericHits.length === 0);
  await nothingHeld(app, 'speech');
  await app.close();
}

async function allowanceSection(upstream) {
  console.log('\n--- one dollar or thirty days ---');
  upstream.setMode({ mode: 'ok', usage: { cost: 0.6 }, cost: 0.6 });
  const app = await makeApp(upstream);
  check('a first call runs', (await chat(app)).status === 200);
  let s = await status(app);
  check('...and the status shows what is used', s.json.state === 'active' && s.json.usedUsd === 0.6, s.text);
  check('a call below the allowance still runs, and may pass it', (await speech(app)).status === 200);
  s = await status(app);
  check('the trial is then spent', s.json.state === 'spent' && s.json.usedUsd === 1.2, s.text);
  const before = upstream.requests.length;
  let r = await chat(app);
  check('a task is refused as trial_spent', isRefusal(r, 'trial_spent') && r.json.resetsAt === null, r.text);
  r = await speech(app);
  check('...and so is voice', isRefusal(r, 'trial_spent'), r.text);
  check('...before anything reaches the upstream', upstream.requests.length === before);
  check('another trial is not touched', (await chat(app, { id: IDS[1] })).status === 200);

  upstream.setMode({ usage: undefined, cost: undefined });
  app.clock.now = NOW + 30 * DAY - 1;
  check('a trial runs to the end of its last day', (await chat(app, { id: IDS[1] })).status === 200);
  app.clock.now = NOW + 30 * DAY;
  r = await chat(app, { id: IDS[1] });
  check('thirty days after its first call it is trial_expired', isRefusal(r, 'trial_expired'), r.text);
  r = await speech(app, { id: IDS[1] });
  check('...for voice too', isRefusal(r, 'trial_expired'), r.text);
  s = await status(app, { id: IDS[1] });
  check('...and the status says so', s.json.state === 'expired' && s.json.endsAt === new Date(NOW + 30 * DAY).toISOString(), s.text);
  s = await status(app);
  check('a trial that is both spent and past its days is expired', s.json.state === 'expired', s.text);
  app.clock.now = NOW + 399 * DAY;
  quietly(() => ledger.pruneTrialLedger(app.db, app.clock.now));
  r = await chat(app, { id: IDS[1] });
  check('a prune does not hand an old trial ID a second trial', isRefusal(r, 'trial_expired'), r.text);
  check('a trial ID never seen starts fresh at that time', (await chat(app, { id: IDS[2] })).status === 200
    && trialRow(app.db, IDS[2]).started_at === app.clock.now);
  check('the generic error handler was never reached', app.genericHits.length === 0);
  await nothingHeld(app, 'the allowance');
  await app.close();

  const short = await makeApp(upstream, { TRIAL_DAYS: '7', TRIAL_USD_PER_ID: '0.5' });
  await chat(short);
  s = await status(short);
  check('the days and the allowance follow the config', s.json.days === 7 && s.json.limitUsd === 0.5
    && s.json.endsAt === new Date(NOW + 7 * DAY).toISOString(), s.text);
  await short.close();
}

async function ceilingSection(upstream) {
  console.log('\n--- the monthly ceiling ---');
  upstream.setMode({ mode: 'ok', usage: { cost: 0.6 }, cost: undefined });
  const db = freshDb();
  const clock = { now: NOW };
  const app = await makeApp(upstream, { TRIAL_MONTHLY_USD_CAP: '1' }, { db, clock });
  check('trials run below the ceiling', (await chat(app, { id: IDS[0] })).status === 200 && (await chat(app, { id: IDS[1], ip: IP_B })).status === 200);
  const before = upstream.requests.length;
  const nextMonth = new Date(Date.UTC(2027, 0, 1)).toISOString();
  let r = await chat(app, { id: IDS[2] });
  check('at the ceiling a new trial is trial_paused until next month', isRefusal(r, 'trial_paused') && r.json.resetsAt === nextMonth, r.text);
  r = await speech(app, { id: IDS[0] });
  check('...and so is a running one', isRefusal(r, 'trial_paused'), r.text);
  check('...before anything reaches the upstream', upstream.requests.length === before);
  let s = await status(app, { id: IDS[0] });
  check('the status says paused, and until when', s.json.state === 'paused' && s.json.pausedUntil === nextMonth, s.text);
  s = await status(app, { id: null });
  check('...for someone without a trial ID too', s.json.state === 'paused' && s.json.usedUsd === 0 && s.json.startedAt === null, s.text);
  check('a paused trial began nobody\'s days', trialRow(db, IDS[2]) === null);
  await app.close();

  const again = await makeApp(upstream, { TRIAL_MONTHLY_USD_CAP: '1' }, { db, clock });
  r = await chat(again, { id: IDS[0] });
  check('a restart does not forget the month\'s spend', isRefusal(r, 'trial_paused'), r.text);
  clock.now = Date.UTC(2027, 0, 1, 0, 0, 1);
  r = await chat(again, { id: IDS[0] });
  check('the next month the trials run again', r.status === 200, r.text.slice(0, 200));
  s = await status(again, { id: IDS[0] });
  check('...on the meter they had', s.json.state === 'spent' && s.json.usedUsd === 1.2, s.text);
  await again.close();

  upstream.setMode({ usage: undefined });
  // What a call at the upstream holds counts as spent until it settles. With a
  // ceiling that one call's hold fills, the second of two side by side waits.
  const big = JSON.stringify({ stream: true, messages: [{ role: 'user', content: 'y'.repeat(60000) }] });
  const tightPrice = { in: app.config.inputUsdPerMtokCeiling, out: app.config.outputUsdPerMtokCeiling };
  const each = (60000 * tightPrice.in + 8192 * tightPrice.out) / 1e6;
  const tightDoor = doorway();
  const tight = await makeApp(upstream, { TRIAL_MONTHLY_USD_CAP: String(Math.round(each * 0.9 * 1e6) / 1e6) }, { fetchImpl: tightDoor.fetchImpl });
  const pair = await together(tightDoor, [() => chat(tight, { id: IDS[0], body: big }), () => chat(tight, { id: IDS[1], body: big })]);
  check('side by side, the second waits for what the first holds of the ceiling: busy, not paused',
    show(pair.map((x) => x.status).sort()) === show([200, 503]) && pair.some((x) => isRefusal(x, 'busy')), show(pair.map((x) => x.text.slice(0, 120))));
  check('...and runs once the first has settled lower', (await chat(tight, { id: IDS[1], body: big })).status === 200);
  check('the generic error handler was never reached', tight.genericHits.length === 0);
  await nothingHeld(tight, 'the monthly ceiling');
  await tight.close();

  // Holds of many sizes, taken together and let go in another order: sums of
  // fractions leave a remainder, and a remainder would count against a ceiling.
  const mixedDoor = doorway();
  const mixed = await makeApp(upstream, { TRIAL_MAX_PER_ID: '32', TRIAL_MAX_CONCURRENCY: '32', TRIAL_CHAT_REQUESTS_PER_MINUTE: '500' },
    { fetchImpl: mixedDoor.fetchImpl });
  const sized = (chars) => JSON.stringify({ stream: true, messages: [{ role: 'user', content: 'y'.repeat(chars) }] });
  let answeredMixed = 0;
  for (let round = 0; round < 12; round += 1) {
    const calls = await together(mixedDoor,
      Array.from({ length: 7 }, (_, i) => () => chat(mixed, { body: sized(37 + (((round * 7 + i) * 7919) % 5000)) })));
    answeredMixed += calls.filter((x) => x.status === 200).length;
  }
  await until(() => mixed.router.load().calls === 0);
  check('holds of many sizes, taken and let go side by side, leave exactly nothing held',
    answeredMixed === 84 && mixed.router.load().heldUsd === 0, show({ answeredMixed, load: mixed.router.load() }));
  await nothingHeld(mixed, 'holds of many sizes');
  await mixed.close();
}

async function networkSection(upstream) {
  console.log('\n--- new trials per network, rate and concurrency ---');
  upstream.setMode({ mode: 'ok', usage: undefined, delayMs: 0 });
  const app = await makeApp(upstream);
  // A refused request takes no place.
  await chat(app, { id: IDS[4], body: '{' });
  const first = [];
  for (const id of IDS.slice(0, 3)) first.push((await chat(app, { id })).status);
  check('three new trial IDs a day from one network run', show(first) === show([200, 200, 200]), show(first));
  const before = upstream.requests.length;
  const tomorrow = new Date(Date.UTC(2026, 11, 17)).toISOString();
  let r = await chat(app, { id: IDS[3] });
  check('a fourth is new_id_limit until the next UTC day', isRefusal(r, 'new_id_limit') && r.json.resetsAt === tomorrow, r.text);
  r = await speech(app, { id: IDS[3] });
  check('...for voice too', isRefusal(r, 'new_id_limit'), r.text);
  check('...before anything reaches the upstream, and without a trial begun', upstream.requests.length === before && trialRow(app.db, IDS[3]) === null);
  check('a trial ID already known from that network still runs', (await chat(app, { id: IDS[0] })).status === 200);
  check('the same new trial ID from another network runs', (await chat(app, { id: IDS[3], ip: IP_B })).status === 200);
  const s = await status(app, { id: IDS[4] });
  check('asking for the status of a trial ID never seen begins nothing', s.json.state === 'new' && s.json.startedAt === null && trialRow(app.db, IDS[4]) === null, s.text);
  app.clock.now = NOW + DAY;
  check('the next day the network has places again', (await chat(app, { id: IDS[4] })).status === 200);
  const stored = app.db.prepare('SELECT * FROM trial_ip_new_ids').all();
  check('the places are kept by day and salted hash only',
    stored.length >= 2 && stored.every((x) => /^[0-9a-f]{16}$/.test(x.ip_hash) && /^\d{4}-\d{2}-\d{2}$/.test(x.day_utc)), show(stored));
  await app.close();

  const slow = await makeApp(upstream, { TRIAL_CHAT_REQUESTS_PER_MINUTE: '2', TRIAL_SPEECH_REQUESTS_PER_MINUTE: '1' });
  await chat(slow);
  await chat(slow);
  r = await chat(slow);
  check('past the rate a network is rate_limited for a minute', isRefusal(r, 'rate_limited') && r.json.retryAfterMs === 60000, r.text);
  check('...while another network is not', (await chat(slow, { ip: IP_B })).status === 200);
  check('voice has a window of its own', (await speech(slow)).status === 200);
  check('...and its own limit', isRefusal(await speech(slow), 'rate_limited'));
  await slow.close();

  const oneDoor = doorway();
  const one = await makeApp(upstream, { TRIAL_MAX_PER_ID: '1' }, { fetchImpl: oneDoor.fetchImpl });
  let pair = await together(oneDoor, [() => chat(one), () => chat(one)]);
  check('more calls of one trial ID than allowed at a time: the extra one is busy',
    show(pair.map((x) => x.status).sort()) === show([200, 503]) && pair.some((x) => isRefusal(x, 'busy') && x.json.retryAfterMs === 2000),
    show(pair.map((x) => x.text.slice(0, 120))));
  pair = await together(oneDoor, [() => chat(one), () => speech(one)]);
  check('a task and voice of one trial ID run side by side', pair.every((x) => x.status === 200), show(pair.map((x) => x.status)));
  pair = await together(oneDoor, [() => chat(one, { id: IDS[0] }), () => chat(one, { id: IDS[1] })]);
  check('different trial IDs run side by side', pair.every((x) => x.status === 200), show(pair.map((x) => x.status)));
  check('the place is free again afterwards', (await chat(one)).status === 200);
  await one.close();

  const fourDoor = doorway();
  const four = await makeApp(upstream, {}, { fetchImpl: fourDoor.fetchImpl });
  const many = await together(fourDoor, Array.from({ length: 5 }, () => () => chat(four)));
  check('by default four calls of one trial ID run at a time',
    many.filter((x) => x.status === 200).length === 4 && many.filter((x) => x.status === 503).length === 1, show(many.map((x) => x.status)));
  await four.close();

  const singleDoor = doorway();
  const single = await makeApp(upstream, { TRIAL_MAX_CONCURRENCY: '1' }, { fetchImpl: singleDoor.fetchImpl });
  pair = await together(singleDoor, [() => chat(single, { id: IDS[0] }), () => chat(single, { id: IDS[1] })]);
  check('with one slot a second caller is busy, not queued',
    show(pair.map((x) => x.status).sort()) === show([200, 503]), show(pair.map((x) => x.text.slice(0, 120))));
  check('the slot is released afterwards', (await chat(single, { id: IDS[1] })).status === 200);
  check('the generic error handler was never reached', single.genericHits.length === 0);
  await nothingHeld(single, 'concurrency');
  await single.close();

  // Every network together: what stops a caller with many addresses.
  const day = await makeApp(upstream, { TRIAL_DAILY_NEW_IDS: '2' });
  check('the day\'s first new trial IDs run, whatever their networks',
    (await chat(day, { id: IDS[0], ip: IP_A })).status === 200 && (await chat(day, { id: IDS[1], ip: IP_B })).status === 200);
  const sent = upstream.requests.length;
  r = await chat(day, { id: IDS[2], ip: IP_C });
  check('past the day\'s limit for every network a new one is new_id_limit until the next UTC day, from a network that brought none',
    isRefusal(r, 'new_id_limit') && r.json.resetsAt === tomorrow, r.text);
  r = await speech(day, { id: IDS[3], ip: IP_D });
  check('...for voice too', isRefusal(r, 'new_id_limit'), r.text);
  check('...before anything reaches the upstream, and without a trial begun',
    upstream.requests.length === sent && trialRow(day.db, IDS[2]) === null && trialRow(day.db, IDS[3]) === null);
  check('a trial ID already known still runs, from any network', (await chat(day, { id: IDS[0], ip: IP_C })).status === 200);
  day.clock.now = NOW + DAY;
  check('the next day new trial IDs run again', (await chat(day, { id: IDS[2], ip: IP_C })).status === 200);
  await nothingHeld(day, 'new trial IDs for every network');
  await day.close();
  await shareSection(upstream);
}

// One customer's IPv6 addresses are a whole /48, which is 256 of the networks
// the limits count by. It may start a tenth of the day's new trials, so it
// cannot use up the day for everyone else.
async function shareSection(upstream) {
  console.log('\n--- one /48\'s share of the day\'s new trials ---');
  const tomorrow = new Date(Date.UTC(2026, 11, 17)).toISOString();
  const from = (net, block = 1) => `2001:db8:${block}:${net}00::1`;
  const newIds = (app) => app.db.prepare('SELECT COALESCE(SUM(count), 0) AS n FROM trial_ip_new_ids').get().n;
  const twenty = { TRIAL_IP_DAILY_NEW_IDS: '1', TRIAL_DAILY_NEW_IDS: '20' };

  const app = await makeApp(upstream, twenty);
  check('a call refused for its body takes nothing of the share',
    isRefusal(await chat(app, { id: idNo(700), ip: from(9), body: '{' }), 'invalid_request'));
  const first = [];
  for (let i = 1; i <= 2; i += 1) first.push((await chat(app, { id: idNo(700 + i), ip: from(i) })).status);
  check('a /48 starts a tenth of the day\'s new trials, two of twenty', show(first) === show([200, 200]), show(first));
  const sent = upstream.requests.length;
  let r = await chat(app, { id: idNo(703), ip: from(3) });
  check('one more, from a /56 of it that brought none, is new_id_limit until the next UTC day',
    isRefusal(r, 'new_id_limit') && r.json.resetsAt === tomorrow, r.text);
  r = await speech(app, { id: idNo(703), ip: from(3) });
  check('...for voice too', isRefusal(r, 'new_id_limit'), r.text);
  const unsent = await rawPost(app, CONTRACT.PATHS.chat,
    Object.assign(headersFor({ id: idNo(703), ip: from(3), type: 'application/json' }), { 'Content-Length': 5000 }));
  await until(() => unsent.text().includes('"reason"'));
  check('...before a byte of its body has come', /^HTTP\/1\.1 403 /.test(unsent.text()) && unsent.text().includes('"reason":"new_id_limit"'),
    unsent.text().slice(0, 160));
  unsent.socket.destroy();
  check('...before anything reaches the upstream, and without a trial begun or a place taken',
    upstream.requests.length === sent && trialRow(app.db, idNo(703)) === null && newIds(app) === 2);
  check('a trial ID already known still runs from there', (await chat(app, { id: idNo(701), ip: from(3) })).status === 200);
  check('new ones still start from another /48', (await chat(app, { id: idNo(704), ip: from(1, 2) })).status === 200);
  check('...and from an IPv4 address', (await chat(app, { id: idNo(705), ip: IP_A })).status === 200);
  app.clock.now = NOW + DAY;
  check('the next day the /48 has its share again', (await chat(app, { id: idNo(703), ip: from(3) })).status === 200);
  await nothingHeld(app, 'a /48\'s share');
  await app.close();

  // Uploads that were let in together: whether there is a place is decided once
  // more when each has come. Every head is in before any body is sent.
  const body = JSON.stringify(CHAT);
  const size = Buffer.byteLength(body);
  const letIn = async (to, callers) => {
    const uploads = [];
    for (const [id, ip] of callers) {
      uploads.push(await rawPost(to, CONTRACT.PATHS.chat,
        Object.assign(headersFor({ id, ip, type: 'application/json' }), { 'Content-Length': size })));
    }
    await until(() => to.router.load().bodyBytes === callers.length * size);
    const waiting = to.router.load().bodyBytes === callers.length * size && uploads.every((each) => each.text() === '');
    for (const each of uploads) each.socket.write(body);
    await until(() => uploads.every((each) => /\[DONE\]|"reason"/.test(each.text())), 10000);
    const answers = uploads.map((each) => (/"reason":"(\w+)"/.exec(each.text()) || /^HTTP\/1\.1 (\d+) /.exec(each.text()) || [])[1]);
    for (const each of uploads) each.socket.destroy();
    return { waiting, answers: answers.sort() };
  };
  const race = await makeApp(upstream, twenty);
  let all = await letIn(race, [1, 2, 3, 4].map((i) => [idNo(710 + i), from(i)]));
  check('(four uploads of new trials from one /48 were on their way together)', all.waiting);
  check('uploads let in together cannot pass the share together',
    show(all.answers) === show(['200', '200', 'new_id_limit', 'new_id_limit']) && newIds(race) === 2, show({ all, newIds: newIds(race) }));
  await nothingHeld(race, 'uploads of one /48');
  await race.close();

  const twice = await makeApp(upstream, twenty);
  all = await letIn(twice, [[idNo(720), from(1)], [idNo(720), from(1)]]);
  check('(two uploads of one new trial were on their way together)', all.waiting);
  check('two calls that begin one trial together take one place',
    show(all.answers) === show(['200', '200']) && newIds(twice) === 1, show({ all, newIds: newIds(twice) }));
  check('...so the /48 has its second place left', (await chat(twice, { id: idNo(721), ip: from(2) })).status === 200);
  check('...and no third', isRefusal(await chat(twice, { id: idNo(722), ip: from(3) }), 'new_id_limit'));
  await twice.close();

  // A tenth of a small day is less than one network's own limit.
  const small = await makeApp(upstream, { TRIAL_IP_DAILY_NEW_IDS: '3', TRIAL_DAILY_NEW_IDS: '10' });
  const four = [];
  for (let i = 1; i <= 4; i += 1) four.push((await chat(small, { id: idNo(730 + i), ip: IP_A })).status);
  check('the share is never less than what one network may start', show(four) === show([200, 200, 200, 403]), show(four));
  await small.close();

  // The count on its own.
  const { createNewcomers } = createTrialRouter;
  const begun = createNewcomers(2);
  begun.add('2026-12-16', 'a');
  check('a network with a place left is not full', !begun.full('2026-12-16', 'a'));
  begun.add('2026-12-16', 'a');
  check('...and is once its last is taken, while others are not', begun.full('2026-12-16', 'a') && !begun.full('2026-12-16', 'b'));
  check('it has all its places on another day', !begun.full('2026-12-17', 'a'));
  begun.add('2026-12-17', 'a');
  begun.add('2026-12-17', 'a');
  check('a new day drops the counts of the day before', begun.size === 1 && !begun.full('2026-12-16', 'a'), String(begun.size));
  begun.add('2026-12-16', 'b');
  check('a late one of the day before drops nothing of today\'s', begun.full('2026-12-17', 'a'));
}

async function failureSection(upstream) {
  console.log('\n--- upstream failures ---');
  const app = await makeApp(upstream, { TRIAL_CHAT_IDLE_TIMEOUT_MS: '1000', TRIAL_SPEECH_TIMEOUT_MS: '1000' });
  upstream.setMode({ mode: 'status', status: 500, errorBody: { error: { message: UPSTREAM_ERROR_MARKER } } });
  let r = await chat(app);
  check('an upstream 500 is upstream_unavailable or upstream_error, typed',
    isRefusal(r, 'upstream_unavailable') || isRefusal(r, 'upstream_error'), r.text);
  check('...without the upstream\'s words', !r.text.includes(UPSTREAM_ERROR_MARKER));
  let row = trialRow(app.db, IDS[0]);
  check('it costs the trial nothing', row !== null && row.used_usd === 0 && row.chat_requests === 0, show(row));

  upstream.setMode({ mode: 'status', status: 429, errorBody: { error: { message: UPSTREAM_ERROR_MARKER } } });
  r = await speech(app);
  check('an upstream 429 is upstream_rate_limited', isRefusal(r, 'upstream_rate_limited'), r.text);
  upstream.setMode({ mode: 'status', status: 401, errorBody: { error: { message: UPSTREAM_ERROR_MARKER } } });
  r = await chat(app);
  check('a refused server key is upstream_auth', isRefusal(r, 'upstream_auth'), r.text);
  upstream.setMode({ mode: 'status', status: 402, errorBody: { error: { message: UPSTREAM_ERROR_MARKER } } });
  r = await chat(app);
  check('an empty account is upstream_billing', isRefusal(r, 'upstream_billing'), r.text);
  // The key's own limit may reset daily or monthly, and the gateway cannot see
  // which. A client keeps the time it is given, so it is given the earliest.
  for (const limit of ['daily', 'monthly']) {
    upstream.setMode({ mode: 'status', status: 403, errorBody: { error: { message: `Key limit exceeded (${limit} limit).` } } });
    r = await chat(app);
    check(`the key's own ${limit} limit is trial_paused, until the next UTC day`,
      isRefusal(r, 'trial_paused', createTrialRouter.PAUSED_UNTIL_TOMORROW) && r.json.resetsAt === new Date(Date.UTC(2026, 11, 17)).toISOString(), r.text);
  }
  // The upstream saying it ran out of time: it ran nothing, so nothing is
  // charged, whether it says so with its status or in an answer of 200.
  upstream.setMode({ mode: 'status', status: 408, errorBody: { error: { message: UPSTREAM_ERROR_MARKER } } });
  r = await chat(app);
  check('an upstream 408 is timeout', isRefusal(r, 'timeout'), r.text);
  upstream.setMode({ mode: 'error-200', errorBody: undefined, errorCode: 408, errorMessage: UPSTREAM_ERROR_MARKER });
  r = await chat(app);
  check('...and so is one in an error envelope with 200', isRefusal(r, 'timeout'), r.text);
  r = await speech(app);
  check('...for a transcription too', isRefusal(r, 'timeout'), r.text);
  upstream.setMode({ mode: 'garbage' });
  r = await speech(app);
  check('an answer that is not a transcript is invalid_response', isRefusal(r, 'invalid_response'), r.text);
  upstream.setMode({ mode: 'echo', echoStatus: 401 });
  r = await chat(app);
  check('an upstream that repeats the key never gets it to the caller', r.status === 502 && !r.text.includes(KEY), r.text);
  upstream.setMode({ mode: 'echo', echoStatus: 200, echoAsError: false });
  r = await chat(app);
  check('...nor in a stream', !r.text.includes(KEY), r.text.slice(0, 300));
  r = await speech(app);
  check('...nor in a transcript', r.status === 502 && !r.text.includes(KEY), r.text);

  row = trialRow(app.db, IDS[0]);
  const accrued = app.db.prepare("SELECT COALESCE(SUM(cap_accrued_usd), 0) AS usd FROM trial_monthly WHERE outcome NOT IN ('ok', 'cut')").get().usd;
  check('none of these failures is held against the ceiling', accrued === 0, String(accrued));
  // The stream that repeated the key was an answer: the one call the trial paid for.
  const answers = app.db.prepare("SELECT COALESCE(SUM(requests), 0) AS n, COALESCE(SUM(cost_provider_usd + cost_estimate_usd), 0) AS usd"
    + " FROM trial_monthly WHERE outcome IN ('ok', 'cut')").get();
  check('...nor against the trial, which paid for the one answer among them and nothing else',
    answers.n === 1 && row.chat_requests === 1 && row.speech_requests === 0 && near(row.used_usd, answers.usd) && row.held_usd === 0, show([row, answers]));
  check('each was counted by its reason', monthly(app.db, 'chat', 'upstream_auth').requests === 2 && monthly(app.db, 'speech', 'upstream_rate_limited').requests === 1,
    show(app.db.prepare('SELECT kind, outcome, requests FROM trial_monthly').all()));

  upstream.setMode({ mode: 'hang' });
  const usedBefore = trialRow(app.db, IDS[0]).used_usd;
  r = await speech(app);
  check('an upstream that never answers a transcription is timeout', isRefusal(r, 'timeout'), r.text);
  r = await chat(app);
  check('...and a chat', isRefusal(r, 'timeout'), r.text);
  const speechTimeout = monthly(app.db, 'speech', 'timeout');
  const chatTimeout = monthly(app.db, 'chat', 'timeout');
  // What a call that got no answer may have cost: the recording at the upper
  // price, and for a chat the request at a token for three bytes with every
  // output token it may write.
  const speechCharge = 2 * app.config.usdPerAudioSecondCeiling;
  const chatCharge = (Math.ceil(Buffer.byteLength(JSON.stringify(CHAT)) / 3) * app.config.inputUsdPerMtokCeiling
    + app.config.maxOutputTokens * app.config.outputUsdPerMtokCeiling) / 1e6;
  // The 408s above are in the same rows as the calls that hung, and cost nothing.
  check('a call this server gave up waiting for may have been billed, so it is held against the ceiling',
    speechTimeout !== null && speechTimeout.requests === 2 && near(speechTimeout.cap_accrued_usd, speechCharge)
    && chatTimeout !== null && chatTimeout.requests === 3 && near(chatTimeout.cap_accrued_usd, chatCharge), show([speechTimeout, chatTimeout]));
  // Free for the caller, a timeout would be a way to spend the ceiling at no cost.
  row = trialRow(app.db, IDS[0]);
  check('...and against the trial that made it', near(row.used_usd, usedBefore + speechCharge + chatCharge) && row.held_usd === 0, show(row));
  check('...which its status shows', (await status(app)).json.usedUsd === Math.round((usedBefore + speechCharge + chatCharge) * 1e6) / 1e6);
  check('every attempt left one log line, none with the upstream\'s words',
    app.logs.length >= 10 && app.logs.every((l) => l.startsWith('[trial] attempt {') && !l.includes(UPSTREAM_ERROR_MARKER)), show(app.logs.slice(0, 3)));
  const lastLine = JSON.parse(app.logs[app.logs.length - 1].slice('[trial] attempt '.length));
  check('...and the line of a call that is charged says what, as an estimate',
    lastLine.outcome === 'timeout' && near(lastLine.costUsd, Math.round(chatCharge * 1e6) / 1e6) && lastLine.costSource === 'estimate', show(lastLine));
  check('the generic error handler was never reached', app.genericHits.length === 0);
  await nothingHeld(app, 'failures');
  await app.close();
  upstream.setMode({ mode: 'ok', errorBody: undefined, echoStatus: undefined });
}

/** A chat request whose caller reads the start of the answer and leaves. */
function chatThenLeave(app, id) {
  return new Promise((resolve, reject) => {
    const payload = JSON.stringify(CHAT);
    const req = http.request(app.base + CONTRACT.PATHS.chat, {
      method: 'POST',
      headers: Object.assign(headersFor({ id, ip: IP_A, type: 'application/json' }), { 'Content-Length': Buffer.byteLength(payload) }),
    }, (res) => {
      res.once('data', (chunk) => {
        req.destroy();
        resolve({ status: res.statusCode, first: chunk.toString('utf8') });
      });
    });
    req.on('error', (error) => {
      if (!req.destroyed) reject(error);
    });
    req.end(payload);
  });
}

async function cutSection(upstream) {
  console.log('\n--- an answer that stops early ---');
  const app = await makeApp(upstream, { TRIAL_MAX_PER_ID: '1', TRIAL_CHAT_IDLE_TIMEOUT_MS: '1000' });
  upstream.setMode({ mode: 'ok', pieces: ['one ', 'two ', 'three ', 'four ', 'five ', 'six '], pieceDelayMs: 80, usage: undefined });
  const left = await chatThenLeave(app, IDS[0]);
  check('the caller got the start of the answer', left.status === 200 && left.first.length > 0);
  // The upstream bills an answer it has begun whoever reads it. Were the call
  // ended here when its caller hangs up, only a small estimate would be metered.
  let r = await chat(app);
  check('a call whose caller left goes on, and keeps its place among the trial ID\'s calls', isRefusal(r, 'busy'), r.text);
  await until(() => monthly(app.db, 'chat', 'cut') !== null, 3000);
  const cut = monthly(app.db, 'chat', 'cut');
  check('a caller that leaves mid-answer is metered as cut', cut !== null && cut.requests === 1, show(cut));
  check('...at the cost the upstream reports for the whole answer',
    cut !== null && near(cut.cost_provider_usd, fake.DEFAULT_USAGE.cost) && cut.cost_estimate_usd === 0
      && cut.input_tokens === fake.DEFAULT_USAGE.prompt_tokens && cut.output_tokens === fake.DEFAULT_USAGE.completion_tokens, show(cut));
  let row = trialRow(app.db, IDS[0]);
  check('...on the trial\'s meter', row !== null && near(row.used_usd, fake.DEFAULT_USAGE.cost) && row.chat_requests === 1 && row.held_usd === 0, show(row));
  let seen = upstream.requests.filter((one) => one.kind === 'chat').pop();
  await until(() => seen.closed);
  check('the upstream\'s answer was read to its end', seen.closed === true && seen.finished === true, show([seen.closed, seen.finished]));
  check('...and logged as cut, with the cost as the provider\'s',
    app.logs.some((l) => l.startsWith('[trial] attempt {') && /"outcome":"cut"/.test(l) && /"costSource":"provider"/.test(l)), show(app.logs));
  upstream.setMode({ pieces: undefined, pieceDelayMs: 0 });
  check('and the trial ID\'s place is free again', (await chat(app)).status === 200);

  upstream.setMode({ mode: 'stall' });
  r = await chat(app, { id: IDS[1] });
  check('an answer that stalls ends the response instead of hanging', r.status === 200 && r.text.includes('Opening '), r.text.slice(0, 200));
  check('...and is metered as cut', monthly(app.db, 'chat', 'cut').requests === 2);
  check('...by an estimate, since no usage chunk came', monthly(app.db, 'chat', 'cut').cost_estimate_usd > 0
    && trialRow(app.db, IDS[1]).used_usd > 0, show(monthly(app.db, 'chat', 'cut')));
  upstream.setMode({ mode: 'break' });
  r = await chat(app, { id: IDS[2] }).catch((error) => ({ status: 0, text: String(error && error.message) }));
  check('an answer the upstream breaks off is metered as cut', monthly(app.db, 'chat', 'cut').requests === 3, show(r));
  check('the generic error handler was never reached', app.genericHits.length === 0);
  await nothingHeld(app, 'answers that stop early');
  await app.close();

  // A caller that keeps its connection and reads nothing. The answer is far
  // larger than the buffers between the two can take, so the writes back up.
  const piece = 'z'.repeat(256 * 1024);
  upstream.setMode({ mode: 'ok', pieces: Array.from({ length: 128 }, () => piece), pieceDelayMs: 0, usage: undefined });
  const slow = await makeApp(upstream, {}, { callerStallMs: 150 });
  const body = JSON.stringify(CHAT);
  const started = Date.now();
  const deaf = await rawPost(slow, CONTRACT.PATHS.chat, Object.assign(headersFor({ id: IDS[0], ip: IP_A, type: 'application/json' }), {
    'Content-Length': Buffer.byteLength(body),
  }), body, { read: false });
  await until(() => monthly(slow.db, 'chat', 'cut') !== null || monthly(slow.db, 'chat', 'ok') !== null, 20000);
  const stalled = monthly(slow.db, 'chat', 'cut');
  check('a caller that takes nothing of the answer is given up on', stalled !== null && stalled.requests === 1 && monthly(slow.db, 'chat', 'ok') === null,
    show(slow.db.prepare('SELECT kind, outcome, requests FROM trial_monthly').all()));
  check('...soon, not when the answer has run out', Date.now() - started < 15000, String(Date.now() - started));
  check('...and its call is metered at the cost the upstream reports', stalled !== null && near(stalled.cost_provider_usd, fake.DEFAULT_USAGE.cost)
    && near(trialRow(slow.db, IDS[0]).used_usd, fake.DEFAULT_USAGE.cost), show(stalled));
  seen = upstream.requests.filter((one) => one.kind === 'chat').pop();
  await until(() => seen.closed);
  check('...with the upstream\'s answer read to its end', seen.finished === true, show([seen.closed, seen.finished]));
  // A socket that reads nothing learns nothing. Once it reads, it finds what
  // was already on its way, and then the end: the server let it go.
  let took = 0;
  deaf.socket.on('data', (chunk) => { took += chunk.length; });
  await Promise.race([deaf.ended, wait(5000)]);
  check('...and its connection closed by the server, with most of the answer never sent',
    deaf.closed === true && took < 128 * piece.length, String(took));
  deaf.socket.destroy();
  await nothingHeld(slow, 'a caller that stops reading');
  await slow.close();
  upstream.setMode({ mode: 'ok', pieces: undefined });
}

// What a chat request may carry upstream. The body that goes there is built
// from an allowlist (src/trial/chat-request.js): OpenRouter runs a tool that is
// no function, and reads a file part with a paid parser, on the account of the
// key that asks, whatever model is named.
async function bodySection(upstream) {
  console.log('\n--- what a chat request may carry ---');
  upstream.setMode({ mode: 'ok', pieces: undefined, usage: undefined, delayMs: 0 });
  const app = await makeApp(upstream, { TRIAL_CHAT_REQUESTS_PER_MINUTE: '500' });
  const tool = CHAT.tools[0];
  const user = { role: 'user', content: BODY_MARKER };
  const base = (extra) => Object.assign({ stream: true, messages: [user] }, extra);
  const withMessage = (message) => base({ messages: [user, message] });
  const call = (extra) => Object.assign({ id: 'call_1', type: 'function', function: { name: 'click', arguments: '{}' } }, extra);
  // A request with `count` numbers written as 1e20, in the one place where any
  // JSON may be: a tool's parameters.
  const shortNumbers = (count) => JSON.stringify(base({ tools: [{ type: 'function', function: { name: 'f', parameters: { enum: '@' } } }] }))
    .replace('"@"', '[' + Array.from({ length: count }, () => '1e20').join(',') + ']');
  // [what, a body that breaks one rule and is otherwise a request the trial takes, the rule]
  const refused = [
    ['a server tool (web search)', base({ tools: [{ type: 'openrouter:web_search' }] }), 'tools'],
    ['a server tool beside a function', base({ tools: [tool, { type: 'web_search_preview' }] }), 'tools'],
    ['a tool that runs code', base({ tools: [{ type: 'openrouter:code_interpreter', parameters: {} }] }), 'tools'],
    ['a custom tool', base({ tools: [{ type: 'custom', custom: { name: 'run' } }] }), 'tools'],
    ['a tool without a function', base({ tools: [{ type: 'function' }] }), 'tools'],
    ['a function without a name', base({ tools: [{ type: 'function', function: { parameters: {} } }] }), 'tools'],
    ['parameters that are no object', base({ tools: [{ type: 'function', function: { name: 'f', parameters: 'x' } }] }), 'tools'],
    ['tools that are no list', base({ tools: { type: 'function' } }), 'tools'],
    ['a file part', withMessage({ role: 'user', content: [{ type: 'file', file: { filename: 'a.pdf', file_data: 'data:application/pdf;base64,AAAA' } }] }), 'part'],
    ['an image part', withMessage({ role: 'user', content: [{ type: 'image_url', image_url: { url: 'https://example.com/a.png' } }] }), 'part'],
    ['an audio part', withMessage({ role: 'user', content: [{ type: 'input_audio', input_audio: { data: 'AAAA', format: 'wav' } }] }), 'part'],
    ['a file part after a text part', withMessage({ role: 'user', content: [{ type: 'text', text: 'read this' }, { type: 'file', file: {} }] }), 'part'],
    ['a text part whose text is no text', withMessage({ role: 'user', content: [{ type: 'text', text: { value: 'x' } }] }), 'part'],
    ['a part that is no object', withMessage({ role: 'user', content: ['plain'] }), 'part'],
    ['content that is a number', withMessage({ role: 'user', content: 42 }), 'content'],
    ['content that is an object', withMessage({ role: 'user', content: { type: 'text', text: 'x' } }), 'content'],
    ['a role nobody sends', withMessage({ role: 'function', name: 'f', content: 'x' }), 'role'],
    ['a message without a role', withMessage({ content: 'x' }), 'role'],
    ['a call of a tool that is no function', withMessage({ role: 'assistant', content: null, tool_calls: [call({ type: 'custom', custom: { name: 'run', input: 'x' } })] }), 'tool_calls'],
    ['calls that are no list', withMessage({ role: 'assistant', content: null, tool_calls: call() }), 'tool_calls'],
    ['a call whose arguments are no text', withMessage({ role: 'assistant', content: null, tool_calls: [call({ function: { name: 'f', arguments: { a: 1 } } })] }), 'tool_calls'],
    ['a call without an ID', withMessage({ role: 'assistant', content: null, tool_calls: [call({ id: 7 })] }), 'tool_calls'],
    ['a call whose name is no text', withMessage({ role: 'assistant', content: null, tool_calls: [call({ function: { name: 7, arguments: '{}' } })] }), 'tool_calls'],
    ['a call with a name longer than a name is', withMessage({ role: 'assistant', content: null, tool_calls: [call({ function: { name: 'n'.repeat(300), arguments: '{}' } })] }), 'tool_calls'],
    ['a choice of a tool that is no function', base({ tools: [tool], tool_choice: { type: 'openrouter:web_search' } }), 'tool_choice'],
    ['a choice that is no known word', base({ tools: [tool], tool_choice: 'web' }), 'tool_choice'],
    ['a temperature that is no number', base({ temperature: 'hot' }), 'field'],
    ['stop words that are no text', base({ stop: ['a', 1] }), 'field'],
    ['reasoning that is no object', base({ reasoning: 'high' }), 'field'],
    ['a reasoning effort that is no word', base({ reasoning: { effort: { level: 9 } } }), 'field'],
    ['an answer format nobody knows', base({ response_format: { type: 'xml' } }), 'field'],
    ['a seed that is no whole number', base({ seed: 1.5 }), 'field'],
    ['a name that is no text', withMessage({ role: 'user', name: { first: 'x' }, content: 'x' }), 'field'],
    ['reasoning details that are no list of objects', withMessage({ role: 'assistant', content: 'x', reasoning_details: ['x'] }), 'field'],
    ['a call that asks for no stream', { messages: [user] }, 'stream'],
    ['stream: false', base({ stream: false }), 'stream'],
    ['a stream asked for with a word', base({ stream: 'true' }), 'stream'],
    ['no messages', base({ messages: [] }), 'messages'],
    ['more messages than a talk has', base({ messages: Array.from({ length: CHAT_REQUEST.MAX_MESSAGES + 1 }, () => user) }), 'messages'],
    // Bounded before JSON.parse runs: two megabytes of brackets parse into
    // hundreds of thousands of objects.
    ['a body nested deeper than a request is', '{"stream":true,"messages":' + '['.repeat(70) + ']'.repeat(70) + '}', 'json_depth'],
    ['a body of more values than a request has',
      '{"stream":true,"messages":[{"role":"user","content":"x"}],"stop":[' + '0,'.repeat(CHAT_REQUEST.MAX_JSON_ITEMS + 1) + '0]}', 'json_items'],
    // Read and written again, these come out larger than they came in, and
    // would take more room than they were given: a byte that is no UTF-8 is
    // read as U+FFFD, which is three bytes, and 1e20 is twenty-one digits.
    ['a text of bytes that are no UTF-8', Buffer.concat([
      Buffer.from('{"stream":true,"messages":[{"role":"user","content":"', 'latin1'), Buffer.alloc(4000, 0xff), Buffer.from('"}]}', 'latin1'),
    ]), 'size'],
    ['numbers written short that are long written out', shortNumbers(400), 'size'],
  ];
  const before = upstream.requests.length;
  for (const [what, body, rule] of refused) {
    const logged = app.logs.length;
    const r = await chat(app, { body });
    check(`${what} is refused`, isRefusal(r, 'invalid_request'), r.text.slice(0, 200));
    check(`...by the rule "${rule}", named in one line`,
      show(app.logs.slice(logged)) === show([`[trial] chat body refused rule=${rule}`]), show(app.logs.slice(logged)));
  }
  check('every rule that can refuse a body is one of the list', refused.every(([, , rule]) => CHAT_REQUEST.RULES.includes(rule)));
  check('none of them went upstream', upstream.requests.length === before, String(upstream.requests.length - before));
  check('...began a trial', app.db.prepare('SELECT COUNT(*) AS n FROM trial_ids').get().n === 0);
  check('...or took a place for a new trial ID', app.db.prepare('SELECT COUNT(*) AS n FROM trial_ip_new_ids').get().n === 0);
  check('each was counted as an invalid request', monthly(app.db, 'chat', 'invalid_request').requests === refused.length,
    show(monthly(app.db, 'chat', 'invalid_request')));

  // What looks like structure inside a text is text, and is not counted.
  const text = '[{,"\\'.repeat(40000);
  let r = await chat(app, { body: base({ messages: [{ role: 'user', content: text }] }) });
  let seen = upstream.requests[upstream.requests.length - 1];
  check('brackets, commas, quotes and backslashes in a text are text', r.status === 200 && seen.body.messages[0].content === text, r.text.slice(0, 200));

  // An honest body is no larger rebuilt than it came, whatever it is written in.
  const words = '\u65e5\u672c\u8a9e\u306e\u30c6\u30ad\u30b9\u30c8 \u00e9\u00e8 \u0440\u0443\u0441\u0441\u043a\u0438\u0439 '.repeat(2000);
  const inWords = JSON.stringify(base({ messages: [{ role: 'user', content: words }] }));
  r = await chat(app, { body: inWords });
  seen = upstream.requests[upstream.requests.length - 1];
  check('a text in letters of several bytes each is passed on as it came',
    r.status === 200 && seen.body.messages[0].content === words && Buffer.byteLength(inWords) > 2 * inWords.length, r.text.slice(0, 200));
  const inEscapes = inWords.replace(/[^\x20-\x7e]/g, (letter) => '\\u' + letter.charCodeAt(0).toString(16).padStart(4, '0'));
  r = await chat(app, { body: inEscapes });
  seen = upstream.requests[upstream.requests.length - 1];
  check('...and so is the same text written in escapes, which is smaller rebuilt',
    r.status === 200 && seen.body.messages[0].content === words && Buffer.byteLength(seen.rawBody) < inEscapes.length, r.text.slice(0, 200));
  r = await chat(app, { body: shortNumbers(20) });
  seen = upstream.requests[upstream.requests.length - 1];
  check('a few numbers written short are within what a rebuilt body may grow by',
    r.status === 200 && seen.body.tools[0].function.parameters.enum.length === 20 && seen.rawBody.includes('[100000000000000000000,'), r.text.slice(0, 200));

  // A long talk as a client may write it, with what clients add over time and
  // with everything a caller could hope would be honoured.
  const asked = {
    model: 'anthropic/claude-opus-5-6',
    stream: true,
    stream_options: { include_usage: false },
    store: false,
    messages: [
      { role: 'system', content: 'You drive a browser.', cache_control: { type: 'ephemeral' } },
      { role: 'developer', content: 'Be brief.' },
      { role: 'user', content: [{ type: 'text', text: 'Open the page.', cache_control: { type: 'ephemeral' }, citations: [] }], name: 'someone', metadata: { a: 1 } },
      {
        role: 'assistant',
        content: null,
        tool_calls: [{ id: 'call_1', type: 'function', function: { name: 'click', arguments: '{"x":1}', extra: true }, index: 0 }],
        reasoning: 'Thinking.',
        reasoning_content: 'More.',
        reasoning_details: [{ type: 'reasoning.encrypted', data: 'AAAA' }],
        refusal: null,
        annotations: [],
      },
      { role: 'tool', tool_call_id: 'call_1', name: 'click', content: 'Clicked.', is_error: false },
      { role: 'assistant', content: 'Done.', tool_calls: null, audio: { id: 'x' } },
    ],
    tools: [{
      type: 'function',
      function: { name: 'click', description: 'Click.', parameters: { type: 'object', properties: {} }, strict: true, hidden: 1 },
      cache_control: { type: 'ephemeral' },
    }],
    tool_choice: { type: 'function', function: { name: 'click', arguments: '{}' } },
    parallel_tool_calls: false,
    temperature: 0.3,
    top_p: 0.9,
    stop: ['END'],
    seed: 7,
    reasoning: { effort: 'low', max_tokens: 256, exclude: false, summary: 'auto' },
    reasoning_effort: 'low',
    response_format: { type: 'json_schema', json_schema: { name: 'r', schema: { type: 'object' } }, extra: 1 },
    prompt_cache_key: 'run-42',
    max_completion_tokens: 300,
    // None of these is the trial's to honour.
    models: ['openai/gpt-5.5'],
    provider: { order: ['expensive'], allow_fallbacks: true },
    plugins: [{ id: 'web' }, { id: 'file-parser' }],
    web_search_options: { search_context_size: 'high' },
    transforms: ['middle-out'],
    modalities: ['text', 'image'],
    user: 'someone',
    n: 4,
    logprobs: true,
    usage: { include: false },
    service_tier: 'priority',
  };
  const built = {
    model: DEFAULT_CHAT_MODEL,
    messages: [
      { role: 'system', content: 'You drive a browser.' },
      { role: 'developer', content: 'Be brief.' },
      { role: 'user', content: [{ type: 'text', text: 'Open the page.', cache_control: { type: 'ephemeral' } }], name: 'someone' },
      {
        role: 'assistant',
        content: null,
        tool_calls: [{ id: 'call_1', type: 'function', function: { name: 'click', arguments: '{"x":1}' } }],
        reasoning: 'Thinking.',
        reasoning_content: 'More.',
        reasoning_details: [{ type: 'reasoning.encrypted', data: 'AAAA' }],
      },
      { role: 'tool', tool_call_id: 'call_1', name: 'click', content: 'Clicked.' },
      { role: 'assistant', content: 'Done.' },
    ],
    tools: [{ type: 'function', function: { name: 'click', description: 'Click.', parameters: { type: 'object', properties: {} }, strict: true } }],
    tool_choice: { type: 'function', function: { name: 'click' } },
    parallel_tool_calls: false,
    temperature: 0.3,
    top_p: 0.9,
    stop: ['END'],
    seed: 7,
    reasoning: { effort: 'low', max_tokens: 256, exclude: false },
    reasoning_effort: 'low',
    response_format: { type: 'json_schema', json_schema: { name: 'r', schema: { type: 'object' } } },
    prompt_cache_key: 'run-42',
    max_tokens: 300,
    usage: { include: true },
    provider: { zdr: true, data_collection: 'deny', max_price: { prompt: 0.2, completion: 0.8 } },
    stream: true,
    stream_options: { include_usage: true },
  };
  r = await chat(app, { body: asked });
  seen = upstream.requests[upstream.requests.length - 1];
  check('a long talk as a client writes it is answered', r.status === 200, r.text.slice(0, 200));
  check('what goes upstream is what the allowlist built from it, and nothing else', sameJson(seen.body, built), show(seen.body));
  check('...as one JSON text', seen.headers['content-type'] === 'application/json' && sameJson(JSON.parse(seen.rawBody), built));

  r = await chat(app, {
    body: base({ tools: null, tool_choice: null, temperature: null, stop: null, reasoning: null, response_format: null, max_tokens: null }),
  });
  seen = upstream.requests[upstream.requests.length - 1];
  check('a field set to null is a field not set', r.status === 200
    && ['tools', 'tool_choice', 'temperature', 'stop', 'reasoning', 'response_format'].every((key) => !(key in seen.body))
    && seen.body.max_tokens === app.config.maxOutputTokens, show(Object.keys(seen.body)));
  // A turn is replayed as the model made it. A model now and then makes a call
  // with no name, which both clients keep as an empty one: refused, that turn
  // would end the run, since every later step sends it again.
  const nameless = [
    user,
    { role: 'assistant', content: null, tool_calls: [{ id: '', type: 'function', function: { name: '', arguments: '' } }] },
    { role: 'tool', tool_call_id: '', content: 'There is no tool of that name.' },
  ];
  r = await chat(app, { body: base({ messages: nameless, tools: [tool] }) });
  seen = upstream.requests[upstream.requests.length - 1];
  check('a call the model made without a name or an ID is replayed as it was',
    r.status === 200 && sameJson(seen.body.messages, nameless), r.status === 200 ? show(seen.body.messages) : r.text.slice(0, 200));
  r = await chat(app, {
    body: base({
      messages: [
        { role: 'user', content: [{ type: 'text', text: 'a', cache_control: { type: 'ephemeral', ttl: '1h', scope: 'everyone', more: { a: 1 } } }] },
        { role: 'user', content: [{ type: 'text', text: 'b', cache_control: { ttl: '1h' } }, { type: 'text', text: 'c', cache_control: 'ephemeral' }] },
      ],
    }),
  });
  seen = upstream.requests[upstream.requests.length - 1];
  check('a cache mark keeps its type and how long it lasts, and nothing else a caller put in it', r.status === 200
    && sameJson(seen.body.messages[0].content, [{ type: 'text', text: 'a', cache_control: { type: 'ephemeral', ttl: '1h' } }]), show(seen.body.messages));
  check('...and one that is no cache mark is dropped, not refused',
    sameJson(seen.body.messages[1].content, [{ type: 'text', text: 'b' }, { type: 'text', text: 'c' }]), show(seen.body.messages));
  // A call is held for the output tokens its answer may have, and the model's
  // reasoning is output too.
  r = await chat(app, { body: base({ reasoning: { max_tokens: 1e12 } }) });
  seen = upstream.requests[upstream.requests.length - 1];
  check('the room asked for reasoning is no more than the answer may be long',
    r.status === 200 && seen.body.reasoning.max_tokens === app.config.maxOutputTokens && seen.body.max_tokens === app.config.maxOutputTokens, show(seen.body.reasoning));
  r = await chat(app, { body: base({ max_tokens: 300, reasoning: { max_tokens: 5000, effort: 'high' } }) });
  seen = upstream.requests[upstream.requests.length - 1];
  check('...nor than the answer a caller asked to be shorter', r.status === 200 && sameJson(seen.body.reasoning, { max_tokens: 300, effort: 'high' }), show(seen.body.reasoning));
  r = await chat(app, { body: base({ tools: [] }) });
  seen = upstream.requests[upstream.requests.length - 1];
  check('an empty list of tools is passed on: a client sends one for a talk that has tool calls',
    r.status === 200 && show(seen.body.tools) === '[]', show(seen.body.tools));
  check('the generic error handler was never reached', app.genericHits.length === 0);
  await nothingHeld(app, 'chat bodies');
  await app.close();
}

// Who may call: an extension's pages, and a caller that names no origin (the
// Android app). A web page that could call would start trials and spend the
// budget from each visitor's address.
async function originSection(upstream) {
  console.log('\n--- who may call ---');
  upstream.setMode({ mode: 'ok', pieces: undefined, usage: undefined, text: undefined, seconds: undefined, cost: undefined, delayMs: 0 });
  const app = await makeApp(upstream);
  const before = upstream.requests.length;
  let r;
  for (const [who, origin, kind] of [
    ['a web page', 'https://evil.example', 'https'],
    ['a page without TLS', 'http://localhost:3000', 'http'],
    ['a sandboxed frame', 'null', 'null'],
    ['an app with a scheme of its own', 'capacitor://localhost', 'other'],
    ['an origin that only begins like an extension\'s', EXTENSION_ORIGIN + '/https://evil.example', 'other'],
  ]) {
    const logged = app.logs.length;
    r = await chat(app, { headers: { Origin: origin } });
    check(`${who} is refused`, isRefusal(r, 'invalid_request'), r.text);
    check('...with no header that lets its script read the answer', r.headers.get('access-control-allow-origin') === null,
      String(r.headers.get('access-control-allow-origin')));
    check('...and one line that names the kind of origin, never the origin',
      show(app.logs.slice(logged)) === show([`[trial] origin refused kind=${kind}`]), show(app.logs.slice(logged)));
  }
  r = await speech(app, { headers: { Origin: 'https://evil.example' } });
  check('voice from a web page is refused too', isRefusal(r, 'invalid_request'), r.text);
  r = await status(app, { headers: { Origin: 'https://evil.example' } });
  check('...and so is the status', isRefusal(r, 'invalid_request') && r.headers.get('access-control-allow-origin') === null, r.text);
  check('none of it reached the upstream or began a trial',
    upstream.requests.length === before && app.db.prepare('SELECT COUNT(*) AS n FROM trial_ids').get().n === 0);

  // A browser asks first (a preflight) before a page's script may send a trial ID.
  const preflight = (origin) => fetch(app.base + CONTRACT.PATHS.chat, {
    method: 'OPTIONS',
    headers: { Origin: origin, 'Access-Control-Request-Method': 'POST', 'Access-Control-Request-Headers': 'authorization,content-type' },
  });
  let asked = await preflight('https://evil.example');
  await asked.text();
  check('a web page\'s preflight gets no leave', asked.status === 404 && asked.headers.get('access-control-allow-origin') === null
    && asked.headers.get('access-control-allow-headers') === null, String(asked.status));
  asked = await preflight(EXTENSION_ORIGIN);
  await asked.text();
  check('an extension\'s preflight is answered', asked.status === 204 && asked.headers.get('access-control-allow-origin') === EXTENSION_ORIGIN
    && /authorization/i.test(asked.headers.get('access-control-allow-headers') || '')
    && /POST/.test(asked.headers.get('access-control-allow-methods') || ''), show([asked.status, [...asked.headers]]));
  check('...without leave to send cookies', asked.headers.get('access-control-allow-credentials') === null);

  for (const [whose, origin] of [
    ['Chrome', EXTENSION_ORIGIN],
    ['Firefox', 'moz-extension://0d3c6a2e-8f4b-4c1d-9e7a-5b6c7d8e9f0a'],
    ['Safari', 'safari-web-extension://2A6F0C4E-91B3-4D7A-8E5F-0C1D2E3F4A5B'],
  ]) {
    r = await chat(app, { headers: { Origin: origin } });
    check(`an extension in ${whose} runs`, r.status === 200 && r.headers.get('access-control-allow-origin') === origin, r.text.slice(0, 200));
  }
  r = await chat(app);
  check('a caller that names no origin runs: the Android app names none', r.status === 200 && r.headers.get('access-control-allow-origin') === null);
  r = await speech(app, { headers: { Origin: EXTENSION_ORIGIN } });
  check('an extension\'s voice runs', r.status === 200, r.text);
  r = await status(app, { headers: { Origin: EXTENSION_ORIGIN } });
  check('...and it reads its status', r.status === 200 && r.json.state === 'active'
    && r.headers.get('access-control-allow-origin') === EXTENSION_ORIGIN && r.headers.get('access-control-allow-credentials') === null, r.text);
  check('the generic error handler was never reached', app.genericHits.length === 0);
  await nothingHeld(app, 'origins');
  await app.close();
}

async function daySection(upstream) {
  console.log('\n--- the daily ceiling ---');
  upstream.setMode({ mode: 'ok', usage: { cost: 0.6 }, cost: undefined, delayMs: 0, pieces: undefined });
  const db = freshDb();
  const clock = { now: NOW };
  const tomorrow = new Date(Date.UTC(2026, 11, 17)).toISOString();
  const untilTomorrow = createTrialRouter.PAUSED_UNTIL_TOMORROW;
  const app = await makeApp(upstream, { TRIAL_DAILY_USD_CAP: '1' }, { db, clock });
  check('trials run below the day\'s ceiling',
    (await chat(app, { id: IDS[0] })).status === 200 && (await chat(app, { id: IDS[1], ip: IP_B })).status === 200);
  const before = upstream.requests.length;
  let r = await chat(app, { id: IDS[2] });
  check('at the day\'s ceiling a new trial is trial_paused until the next UTC day, and is told so',
    isRefusal(r, 'trial_paused', untilTomorrow) && r.json.resetsAt === tomorrow, r.text);
  r = await speech(app, { id: IDS[0] });
  check('...and so is a running one', isRefusal(r, 'trial_paused', untilTomorrow) && r.json.resetsAt === tomorrow, r.text);
  check('...before anything reaches the upstream', upstream.requests.length === before);
  let s = await status(app, { id: IDS[0] });
  check('the status says paused, until tomorrow', s.json.state === 'paused' && s.json.pausedUntil === tomorrow, s.text);
  s = await status(app, { id: null });
  check('...for someone without a trial ID too', s.json.state === 'paused' && s.json.pausedUntil === tomorrow && s.json.startedAt === null, s.text);
  check('a paused day began nobody\'s days', trialRow(db, IDS[2]) === null);
  await nothingHeld(app, 'the daily ceiling');
  await app.close();

  // No daily total is stored. After a restart the day starts from what the
  // trials begun that day have used.
  const again = await makeApp(upstream, { TRIAL_DAILY_USD_CAP: '1' }, { db, clock });
  r = await chat(again, { id: IDS[0] });
  check('a restart does not forget what the day\'s new trials spent', isRefusal(r, 'trial_paused', untilTomorrow), r.text);
  clock.now = Date.UTC(2026, 11, 17, 0, 0, 1);
  r = await chat(again, { id: IDS[0] });
  check('the next day the trials run again', r.status === 200, r.text.slice(0, 200));
  s = await status(again, { id: IDS[0] });
  check('...on the meter they had', s.json.state === 'spent' && s.json.usedUsd === 1.2, s.text);
  s = await status(again, { id: IDS[1] });
  check('...and one that is not over is active, with no pause', s.json.state === 'active' && s.json.pausedUntil === null, s.text);
  await again.close();

  const both = await makeApp(upstream, { TRIAL_DAILY_USD_CAP: '1', TRIAL_MONTHLY_USD_CAP: '1' });
  await chat(both, { id: IDS[0] });
  await chat(both, { id: IDS[1], ip: IP_B });
  r = await chat(both, { id: IDS[2] });
  check('when the month\'s ceiling is spent as well, the pause is the month\'s',
    isRefusal(r, 'trial_paused') && r.json.resetsAt === new Date(Date.UTC(2027, 0, 1)).toISOString(), r.text);
  s = await status(both, { id: IDS[0] });
  check('...in the status too', s.json.state === 'paused' && s.json.pausedUntil === new Date(Date.UTC(2027, 0, 1)).toISOString(), s.text);
  await both.close();

  upstream.setMode({ usage: undefined });
  // What a call at the upstream holds counts as spent until it settles. With a
  // ceiling that one call's hold fills, the second of two side by side waits.
  const big = (chars) => JSON.stringify({ stream: true, messages: [{ role: 'user', content: 'y'.repeat(chars) }] });
  const each = (60000 * app.config.inputUsdPerMtokCeiling + 8192 * app.config.outputUsdPerMtokCeiling) / 1e6;
  const tightDoor = doorway();
  const tight = await makeApp(upstream, { TRIAL_DAILY_USD_CAP: String(Math.round(each * 0.9 * 1e6) / 1e6) }, { fetchImpl: tightDoor.fetchImpl });
  const pair = await together(tightDoor, [() => chat(tight, { id: IDS[0], body: big(60000) }), () => chat(tight, { id: IDS[1], body: big(60000) })]);
  check('side by side, the second waits for what the first holds of the day\'s ceiling: busy, not paused',
    show(pair.map((x) => x.status).sort()) === show([200, 503]) && pair.some((x) => isRefusal(x, 'busy')), show(pair.map((x) => x.text.slice(0, 120))));
  check('...and runs once the first has settled lower', (await chat(tight, { id: IDS[1], body: big(60000) })).status === 200);
  // A ceiling is spent when what was charged has reached it, not when a call
  // would not fit under what is left of it.
  r = await chat(tight, { id: IDS[0], body: big(120000) });
  check('a call that may cost more than the day\'s ceiling has left still runs', r.status === 200, r.text.slice(0, 200));
  s = await status(tight, { id: IDS[0] });
  check('...and the status calls its trial active', s.json.state === 'active' && s.json.pausedUntil === null, s.text);
  check('the generic error handler was never reached', tight.genericHits.length === 0);
  await nothingHeld(tight, 'what is held of the daily ceiling');
  await tight.close();

  // The status and a call never disagree: a trial the status calls active is
  // not told it is paused, and the ceiling is reached, by the cost of the call
  // that reaches it at most. (Were a call refused once it might not fit under
  // what is left, no call could spend the last of a ceiling, the status would
  // never say paused, and a client that asks the status after each refusal
  // would go back and forth all day.)
  const perCall = 0.006;
  upstream.setMode({ usage: { cost: perCall } });
  const edge = await makeApp(upstream, { TRIAL_DAILY_USD_CAP: '0.05', TRIAL_CHAT_REQUESTS_PER_MINUTE: '500' });
  const seen = [];
  for (let i = 0; i < 14; i += 1) {
    const said = (await status(edge, { id: IDS[0] })).json;
    const sent = upstream.requests.length;
    r = await chat(edge, { id: IDS[0] });
    seen.push({
      status: said.state,
      until: said.pausedUntil,
      call: r.status === 200 ? 'answered' : r.json.reason,
      sentence: r.status === 200 || isRefusal(r, 'trial_paused', untilTomorrow),
      upstream: upstream.requests.length - sent,
    });
  }
  const answered = seen.filter((x) => x.call === 'answered').length;
  check('the status and the call that follows it agree, every time: a trial that is new or active is answered, a paused one is told so',
    seen.every((x) => (['new', 'active'].includes(x.status) && x.call === 'answered') || (x.status === 'paused' && x.call === 'trial_paused')), show(seen));
  check('...calls run until what they were charged reaches the day\'s ceiling', answered === Math.ceil(0.05 / perCall), String(answered));
  check('...which is passed by the last call\'s own cost at most',
    near(trialRow(edge.db, IDS[0]).used_usd, answered * perCall) && answered * perCall < 0.05 + perCall, show(trialRow(edge.db, IDS[0])));
  check('...and from then on every call is paused until tomorrow, before anything goes upstream',
    seen.slice(answered).length === 14 - answered
      && seen.slice(answered).every((x) => x.call === 'trial_paused' && x.sentence && x.until === tomorrow && x.upstream === 0), show(seen.slice(answered)));
  await nothingHeld(edge, 'a ceiling that is reached');
  await edge.close();

  // A ceiling that is spent while a call's body is still coming. That call is
  // paused like any other, and told until when: told to try again, it would
  // send its whole body once more to hear the same.
  upstream.setMode({ usage: { cost: 0.6 } });
  const during = await makeApp(upstream, { TRIAL_DAILY_USD_CAP: '0.5' });
  const slowText = JSON.stringify(CHAT);
  const slowHeaders = Object.assign(headersFor({ id: IDS[1], ip: IP_B, type: 'application/json' }), { 'Content-Length': Buffer.byteLength(slowText) });
  const coming = await rawPost(during, CONTRACT.PATHS.chat, slowHeaders, slowText.slice(0, 20));
  await until(() => during.router.load().bodyBytes > 0);
  check('(a call spends the day\'s ceiling while the body of another is still coming)',
    (await chat(during, { id: IDS[0] })).status === 200 && (await status(during, { id: IDS[0] })).json.state === 'paused');
  const sentThen = upstream.requests.length;
  coming.socket.write(slowText.slice(20));
  await until(() => answerOf(coming) !== null, 3000);
  r = answerOf(coming);
  check('...the other is paused until tomorrow like any call, not told to try again',
    r !== null && isRefusal(r, 'trial_paused', untilTomorrow) && r.json.resetsAt === tomorrow && r.json.retryAfterMs === null, coming.text().slice(0, 400));
  check('...with nothing sent upstream and no trial begun', upstream.requests.length === sentThen && trialRow(during.db, IDS[1]) === null);
  coming.socket.destroy();
  upstream.setMode({ usage: undefined });
  await nothingHeld(during, 'a ceiling spent while a body came');
  await during.close();

  // A body that comes across midnight. Its call is one of the new day: it must
  // not take the day's total back to yesterday's, nor be refused until a
  // midnight that has passed (a client reads that as next month).
  const upload = async (to, id) => {
    const headers = Object.assign(headersFor({ id, ip: IP_B, type: 'application/json' }), { 'Content-Length': Buffer.byteLength(slowText) });
    const sent = await rawPost(to, CONTRACT.PATHS.chat, headers, slowText.slice(0, 20));
    await until(() => to.router.load().bodyBytes > 0);
    return sent;
  };
  const night = { now: Date.UTC(2026, 11, 16, 23, 59, 50) };
  const dayAfter = new Date(Date.UTC(2026, 11, 18)).toISOString();
  upstream.setMode({ usage: { cost: 0.1 } });
  const across = await makeApp(upstream, { TRIAL_DAILY_USD_CAP: '1' }, { clock: night });
  await chat(across, { id: IDS[0] });
  await chat(across, { id: IDS[1] });
  const late = await upload(across, IDS[2]);
  night.now = Date.UTC(2026, 11, 17, 0, 0, 10);
  upstream.setMode({ usage: { cost: 0.6 } });
  await chat(across, { id: IDS[0] });
  await chat(across, { id: IDS[1] });
  s = await status(across, { id: IDS[0] });
  check('(trials of the day before spend the new day\'s ceiling while a body comes across midnight)',
    s.json.state === 'paused' && s.json.pausedUntil === dayAfter, s.text);
  late.socket.write(slowText.slice(20));
  await until(() => answerOf(late) !== null, 3000);
  r = answerOf(late);
  check('a call whose body came across midnight is paused by the new day\'s ceiling, until the next midnight',
    r !== null && isRefusal(r, 'trial_paused', untilTomorrow) && r.json.resetsAt === dayAfter, late.text().slice(0, 400));
  s = await status(across, { id: null });
  check('...and what the new day has spent is not forgotten', s.json.state === 'paused' && s.json.pausedUntil === dayAfter, s.text);
  late.socket.destroy();
  await nothingHeld(across, 'a body that came across midnight');
  await across.close();

  // The other way round, at the end of a year: the old day's ceiling is spent,
  // and the new day's is not.
  night.now = Date.UTC(2026, 11, 31, 23, 59, 50);
  const newYear = await makeApp(upstream, { TRIAL_DAILY_USD_CAP: '0.5' }, { clock: night });
  const first = await upload(newYear, IDS[1]);
  check('(a call spends the old day\'s ceiling while a body is still coming)',
    (await chat(newYear, { id: IDS[0] })).status === 200 && (await status(newYear, { id: null })).json.state === 'paused');
  night.now = Date.UTC(2027, 0, 1, 0, 0, 10);
  first.socket.write(slowText.slice(20));
  await until(() => trialRow(newYear.db, IDS[1]) !== null && trialRow(newYear.db, IDS[1]).chat_requests === 1, 3000);
  check('a call whose body came after midnight is not held to the ceiling of the day before', /^HTTP\/1\.1 200 /.test(first.text()), first.text().slice(0, 400));
  check('...its trial begins when it was admitted', trialRow(newYear.db, IDS[1]).started_at === night.now, show(trialRow(newYear.db, IDS[1])));
  check('...and it is charged to the new month', show(newYear.db.prepare("SELECT month, requests FROM trial_monthly WHERE kind = 'chat' AND outcome = 'ok' ORDER BY month").all())
    === show([{ month: '2026-12', requests: 1 }, { month: '2027-01', requests: 1 }]));
  s = await status(newYear, { id: null });
  check('...and to the new day, whose ceiling it spends',
    s.json.state === 'paused' && s.json.pausedUntil === new Date(Date.UTC(2027, 0, 2)).toISOString(), s.text);
  first.socket.destroy();
  await nothingHeld(newYear, 'a body that came across a new year');
  await newYear.close();
  upstream.setMode({ usage: undefined });
}

// Who gives way when the room for request bodies is full: the rule on its own.
function roomSection() {
  console.log('\n--- sharing the room for request bodies ---');
  const { createBodyRoom } = createTrialRouter;
  // An upload on its way: a place, and the names of those that were cut.
  const upload = (room, cuts, network, bytes, name) => {
    const place = room.take(network, bytes);
    if (place !== null) place.cut = () => { cuts.push(name); };
    return place;
  };

  let room = createBodyRoom(12, 6);
  let cuts = [];
  for (const [network, name] of [['a', 'a1'], ['b', 'b1'], ['a', 'a2'], ['b', 'b2']]) upload(room, cuts, network, 3, name);
  check('(two networks hold all the room)', room.used === 12 && room.networks === 2);
  check('a third network gets a place, and the oldest upload of one of them loses its own',
    room.take('c', 1) !== null && show(cuts) === show(['a1']) && room.used === 10 && room.networks === 3, show({ cuts, used: room.used }));

  room = createBodyRoom(12, 6);
  cuts = [];
  upload(room, cuts, 'a', 2, 'a1');
  for (const name of ['b1', 'b2', 'b3']) upload(room, cuts, 'b', 2, name);
  upload(room, cuts, 'c', 4, 'c1');
  upload(room, cuts, 'd', 2, 'd1');
  check('the network that holds the most gives way first', show(cuts) === show(['b1']) && room.used === 12, show(cuts));

  room = createBodyRoom(12, 6);
  cuts = [];
  for (const network of ['a', 'b', 'c']) upload(room, cuts, network, 4, network);
  check('a network that would hold as much as the others is refused, and cuts nobody',
    room.take('d', 4) === null && cuts.length === 0 && room.used === 12 && room.networks === 3, show(cuts));
  check('...and so is one that would hold more', room.take('d', 5) === null && room.take('a', 1) === null && cuts.length === 0, show(cuts));

  room = createBodyRoom(12, 6);
  cuts = [];
  for (const name of ['a1', 'a2', 'a3', 'a4', 'a5', 'a6']) upload(room, cuts, 'a', 1, name);
  room.take('b', 6);
  check('nothing is cut when that would not make enough room', room.take('c', 4) === null && cuts.length === 0 && room.used === 12, show(cuts));
  check('...and as many as it takes when it would', room.take('c', 3) !== null && show(cuts) === show(['a1', 'a2', 'a3']) && room.used === 12, show(cuts));

  room = createBodyRoom(12, 6);
  cuts = [];
  const here = [upload(room, cuts, 'a', 6, 'a1'), upload(room, cuts, 'b', 6, 'b1')];
  for (const place of here) place.cut = null;
  check('a body that is here is never cut', room.take('c', 1) === null && cuts.length === 0 && room.used === 12);
  here[0].leave();
  here[0].leave();
  check('a place is given back once, however often it is left', room.used === 6 && room.networks === 1, show({ used: room.used, networks: room.networks }));
  check('a body of no bytes takes no room', room.take('d', 0) !== null && room.used === 6 && room.networks === 1);

  // Many calls in a fixed pseudo-random order, held against a plain model.
  let seed = 7;
  const random = (n) => { seed = (seed * 48271) % 2147483647; return seed % n; };
  room = createBodyRoom(60, 20);
  let live = [];
  const held = (network) => live.filter((each) => each.network === network).reduce((sum, each) => sum + each.bytes, 0);
  const all = () => live.reduce((sum, each) => sum + each.bytes, 0);
  const wrong = [];
  let cutCount = 0;
  let refused = 0;
  for (let step = 0; step < 20000 && wrong.length === 0; step += 1) {
    const act = random(10);
    if (act < 6) {
      const each = { network: 'n' + random(8), bytes: 1 + random(12), arriving: true };
      const before = live.slice();
      const share = held(each.network) + each.bytes;
      const full = all() + each.bytes > 60;
      const gone = [];
      const cutters = new Map(before.map((one) => [one.network, held(one.network)]));
      for (const one of before) one.told = () => { gone.push(one); };
      each.place = room.take(each.network, each.bytes);
      live = live.filter((one) => !gone.includes(one));
      if (each.place === null) refused += 1;
      else {
        each.place.cut = () => each.told();
        live.push(each);
      }
      cutCount += gone.length;
      if (each.place === null && (gone.length > 0 || (share <= 20 && !full))) wrong.push('refused with room, or after a cut');
      if (gone.length > 0 && !full) wrong.push('cut while there was room');
      for (const one of gone) {
        if (!one.arriving) wrong.push('cut a body that was here');
        if (one.network === each.network) wrong.push('cut its own');
        if (cutters.get(one.network) <= share) wrong.push('cut a network that held no more');
        cutters.set(one.network, cutters.get(one.network) - one.bytes);
      }
    } else if (live.length > 0) {
      const one = live[random(live.length)];
      if (act < 8) {
        one.arriving = false;
        one.place.cut = null;
      } else {
        one.place.leave();
        live = live.filter((each) => each !== one);
      }
    }
    if (room.used !== all() || room.used > 60) wrong.push('bytes');
    if (room.networks !== new Set(live.map((one) => one.network)).size) wrong.push('networks');
    if (live.some((one) => held(one.network) > 20)) wrong.push('share');
  }
  check('in any order of calls, the room is never passed, only an unfinished upload of a network that holds more is cut, and only in a full room',
    wrong.length === 0, show(wrong));
  check('(both a cut and a refusal happened often)', cutCount > 200 && refused > 200, show({ cutCount, refused }));
}

// Request bodies are held in memory, and the machine is small. So many bytes
// may be there at once for every caller together, so many of them for one
// network, and a body has a limited time to arrive.
async function memorySection(upstream) {
  console.log('\n--- request bodies in memory ---');
  upstream.setMode({ mode: 'ok', usage: undefined, pieces: undefined, delayMs: 0 });
  const total = 1024 * 1024;
  const app = await makeApp(upstream, {
    TRIAL_MAX_CHAT_BYTES: '65536', TRIAL_MAX_AUDIO_BYTES: '65536', TRIAL_MAX_INFLIGHT_BYTES: String(total),
  });
  const size = 65000;
  const before = upstream.requests.length;
  let made = 0;
  // An upload that says how large it is and then sends nothing.
  const hold = (ip, headers) => {
    made += 1;
    return rawPost(app, CONTRACT.PATHS.chat,
      Object.assign(headersFor({ id: idNo(made), ip, type: 'application/json' }), headers || { 'Content-Length': size }));
  };
  const isBusy = async (caller) => {
    await until(() => caller.text().includes('"reason"'));
    return /^HTTP\/1\.1 503 /.test(caller.text()) && caller.text().includes('"reason":"busy"');
  };
  const held = [];
  for (let i = 0; i < 5; i += 1) held.push(await hold(IP_A));
  await until(() => app.router.load().bodyBytes === 5 * size);
  check('an upload takes its room before a byte of it has come',
    show(app.router.load()) === show({ calls: 0, bodyBytes: 5 * size, networks: 1, heldUsd: 0 }), show(app.router.load()));
  check('(five of them are what a third of the room holds)', 5 * size <= Math.floor(total / 3) && 6 * size > Math.floor(total / 3));
  let over = await hold(IP_A);
  check('one more from that network is busy at once', await isBusy(over), over.text().slice(0, 160));
  over.socket.destroy();
  for (const ip of [IP_B, IP_C]) {
    for (let i = 0; i < 5; i += 1) held.push(await hold(ip));
  }
  held.push(await hold(IP_D));
  await until(() => app.router.load().bodyBytes === 16 * size);
  check('other networks have shares of their own', app.router.load().bodyBytes === 16 * size && app.router.load().networks === 4, show(app.router.load()));
  check('(sixteen of them are what the whole room holds)', 16 * size <= total && 17 * size > total);
  let r = await chat(app, { id: IDS[0], ip: IP_D });
  check('a call that fits in what is left still runs', r.status === 200, r.text.slice(0, 200));
  check('...and no upload is cut for it', held.every((caller) => caller.text() === '' && !caller.closed));

  // Five uploads each of three networks, and one of a fourth. The fourth is
  // given places until it holds as much as the others.
  const large = JSON.stringify({ stream: true, messages: [{ role: 'user', content: 'y'.repeat(60000) }] });
  held.push(await hold(IP_D));
  check('in a full room, a network that holds less gets the place of an upload that has not come: the oldest of one that holds more',
    await isBusy(held[0]), held[0].text().slice(0, 160));
  await until(() => held[0].closed);
  check('...whose connection is closed, so the rest of it is not waited for',
    held[0].closed && /\r\nconnection: close\r\n/i.test(held[0].text()), held[0].text().slice(0, 300));
  check('...while every other upload goes on', held.slice(1).every((caller) => caller.text() === '' && !caller.closed)
    && app.router.load().bodyBytes === 16 * size, show(app.router.load()));
  for (let i = 0; i < 2; i += 1) held.push(await hold(IP_D));
  await until(() => held.filter((caller) => caller.closed).length === 3);
  check('...until all of them hold the same', held.filter((caller) => caller.closed).length === 3
    && [held[0], held[5], held[10]].every((caller) => caller.closed), show(held.map((caller) => caller.closed)));
  for (const ip of [IP_D, IP_A]) {
    over = await hold(ip);
    check('then one more is busy, whoever asks, so equal networks do not cut each other in turns', await isBusy(over), over.text().slice(0, 160));
    over.socket.destroy();
  }
  check('(no upload was cut for it)', held.filter((caller) => caller.closed).length === 3 && app.router.load().bodyBytes === 16 * size, show(app.router.load()));
  r = await chat(app, { id: IDS[1], ip: '198.51.100.99', body: large });
  check('so uploads that never come do not keep a large request of another network out', r.status === 200, r.text.slice(0, 200));
  check('none of the uploads reached the upstream or began a trial',
    upstream.requests.length === before + 2 && app.db.prepare('SELECT COUNT(*) AS n FROM trial_ids').get().n === 2);
  for (const caller of held) caller.socket.destroy();
  await until(() => app.router.load().bodyBytes === 0);
  check('the room is free again once the uploads end',
    show(app.router.load()) === show({ calls: 0, bodyBytes: 0, networks: 0, heldUsd: 0 }), show(app.router.load()));
  r = await chat(app, { id: IDS[0], ip: IP_A, body: large });
  check('...and a large request runs', r.status === 200, r.text.slice(0, 200));

  const unsized = await hold(IP_B, { 'Transfer-Encoding': 'chunked' });
  await until(() => app.router.load().bodyBytes > 0);
  check('an upload that does not say how large it is takes the room of the largest', app.router.load().bodyBytes === 65536, show(app.router.load()));
  unsized.socket.destroy();
  await until(() => app.router.load().bodyBytes === 0);

  // One customer's IPv6 addresses are a whole /48.
  const wide = [await hold('2001:db8:1:100::1'), await hold('2001:db8:1:200::1')];
  await until(() => app.router.load().bodyBytes === 2 * size);
  check('two /56 networks of one /48 share one network\'s room', app.router.load().networks === 1, show(app.router.load()));
  wide.push(await hold('2001:db8:2:100::1'));
  await until(() => app.router.load().bodyBytes === 3 * size);
  check('...and another /48 has its own', app.router.load().networks === 2, show(app.router.load()));
  for (const caller of wide) caller.socket.destroy();
  check('the generic error handler was never reached', app.genericHits.length === 0);
  await nothingHeld(app, 'request bodies');
  await app.close();

  // The limits count by /56, as before: a phone carrier has many customers in one /48.
  const narrow = await makeApp(upstream, { TRIAL_IP_DAILY_NEW_IDS: '1' });
  const from = async (n, ip) => { const each = await chat(narrow, { id: idNo(900 + n), ip }); return each.json && each.json.reason ? each.json.reason : each.status; };
  const starts = [await from(1, '2001:db8:1:100::1'), await from(2, '2001:db8:1:200::1'), await from(3, '2001:db8:1:1ff::9')];
  check('new trials are counted for a /56, not for the /48 around it', show(starts) === show([200, 200, 'new_id_limit']), show(starts));
  await narrow.close();

  // Calls that run fill the room as well, and they are nobody's to cut.
  const door = doorway();
  const full = await makeApp(upstream, {
    TRIAL_MAX_CHAT_BYTES: '65536', TRIAL_MAX_AUDIO_BYTES: '65536', TRIAL_MAX_INFLIGHT_BYTES: String(total), TRIAL_IP_DAILY_NEW_IDS: '10',
  }, { fetchImpl: door.fetchImpl });
  door.shut();
  const running = [];
  for (const [n, [ip, count]] of [[IP_A, 5], [IP_B, 5], [IP_C, 5], [IP_D, 2]].entries()) {
    for (let i = 0; i < count; i += 1) running.push(chat(full, { id: idNo(100 + n * 10 + i), ip, body: large }));
  }
  await until(() => door.waiting() === 17, 10000);
  const last = await rawPost(full, CONTRACT.PATHS.chat,
    Object.assign(headersFor({ id: idNo(200), ip: IP_C, type: 'application/json' }), { 'Content-Length': 1000 }));
  const taken = 17 * Buffer.byteLength(large) + 1000;
  await until(() => full.router.load().bodyBytes === taken);
  check('(seventeen calls run, one small upload is on its way, and another large request does not fit)',
    full.router.load().calls === 17 && full.router.load().bodyBytes === taken && taken + Buffer.byteLength(large) > total, show(full.router.load()));
  r = await chat(full, { id: idNo(220), ip: '198.51.100.99', body: large });
  check('a request that only a running call could make room for is busy', isRefusal(r, 'busy'), r.text.slice(0, 200));
  check('...and the upload is not cut for nothing', last.text() === '' && !last.closed && full.router.load().bodyBytes === taken, show(full.router.load()));
  door.open();
  const ran = await Promise.all(running);
  check('...while each call that ran is answered in full', ran.every((each) => each.status === 200 && each.text.includes('[DONE]')), show(ran.map((each) => each.status)));
  last.socket.destroy();
  await nothingHeld(full, 'a room full of calls');
  await full.close();

  const slow = await makeApp(upstream, { TRIAL_BODY_READ_TIMEOUT_MS: '1000' });
  const sent = upstream.requests.length;
  const started = Date.now();
  const trickle = await rawPost(slow, CONTRACT.PATHS.chat,
    Object.assign(headersFor({ id: IDS[0], ip: IP_A, type: 'application/json' }), { 'Content-Length': 5000 }), '{"stream":true,');
  await Promise.race([trickle.ended, wait(6000)]);
  const took = Date.now() - started;
  check('a body that does not arrive in time is a timeout',
    /^HTTP\/1\.1 504 /.test(trickle.text()) && trickle.text().includes('"reason":"timeout"'), trickle.text().slice(0, 160));
  check('...once the time a body has is over', took >= 900 && took < 4000, String(took));
  check('...and its connection is closed, so the rest of it is not waited for',
    trickle.closed === true && /\r\nconnection: close\r\n/i.test(trickle.text()), trickle.text().slice(0, 300));
  check('...nothing of it went upstream, and no trial began', upstream.requests.length === sent && trialRow(slow.db, IDS[0]) === null);
  const refusedSlow = monthly(slow.db, 'chat', 'timeout');
  check('...it is counted, and charged to nobody', refusedSlow !== null && refusedSlow.requests === 1 && refusedSlow.cap_accrued_usd === 0, show(refusedSlow));
  await nothingHeld(slow, 'a slow body');
  check('a body that arrives in time runs', (await chat(slow)).status === 200);
  await slow.close();
}

// What a call keeps while it waits for its answer: its room, and nothing of
// its request. An answer can take ten minutes, and twelve requests of two
// megabytes each, kept for that long beside the copy fetch has, were 48 MB of a
// 256 MB machine.
async function letGoSection(upstream) {
  console.log('\n--- the request while its call waits ---');
  const gc = collector();
  const uploads = [];
  const built = [];
  const answers = [];
  // Sees a body the moment it is read, and holds it only weakly.
  const watch = (req, res, next) => {
    let body;
    Object.defineProperty(req, 'body', {
      configurable: true,
      enumerable: true,
      get: () => body,
      set: (value) => {
        if (Buffer.isBuffer(value)) uploads.push(new WeakRef(value));
        body = value;
      },
    });
    next();
  };
  // An upstream that has the request and has not answered yet. `keeps` stands
  // for a fetch that holds on to what it was given.
  const kept = [];
  let keeps = false;
  const fetchImpl = (url, init) => {
    if (Buffer.isBuffer(init.body)) built.push(new WeakRef(init.body));
    if (keeps) kept.push(init.body);
    return new Promise((resolve) => { answers.push(resolve); });
  };
  const app = await makeApp(upstream, { TRIAL_CHAT_IDLE_TIMEOUT_MS: '20000', TRIAL_SPEECH_TIMEOUT_MS: '20000' }, { before: watch, fetchImpl });
  const gone = (refs) => refs.every((ref) => ref.deref() === undefined);
  const collected = (refs, ms) => until(() => { gc(); return gone(refs); }, ms);
  const sse = () => new Response('data: {"choices":[{"delta":{"content":"ok"}}]}\n\ndata: [DONE]\n\n', { status: 200, headers: { 'Content-Type': 'text/event-stream' } });
  const text = JSON.stringify({ stream: true, messages: [{ role: 'user', content: 'y'.repeat(200000) }] });

  const talking = chat(app, { body: text });
  await until(() => answers.length === 1);
  check('(a chat call at the upstream: its upload was read, and a request built from it)', uploads.length === 1 && built.length === 1,
    show({ uploads: uploads.length, built: built.length }));
  await collected(uploads.concat(built), 3000);
  check('while a chat call waits for its answer, its upload is kept by nothing', gone(uploads));
  check('...and neither is the request built from it', gone(built));
  check('...though its room stays taken until the call ends',
    app.router.load().calls === 1 && app.router.load().bodyBytes === Buffer.byteLength(text), show(app.router.load()));
  answers[0](sse());
  let r = await talking;
  check('...and the call ends as any other, and is metered',
    r.status === 200 && r.text.includes('[DONE]') && trialRow(app.db, IDS[0]).chat_requests === 1 && trialRow(app.db, IDS[0]).used_usd > 0, r.text.slice(0, 200));

  const speaking = speech(app, { body: fake.makeWav(3, 0x11) });
  await until(() => answers.length === 2);
  await collected(uploads, 3000);
  check('while a recording waits for its transcript, it is kept by nothing: the form that went upstream has a copy',
    uploads.length === 2 && gone(uploads), show({ uploads: uploads.length }));
  answers[1](new Response(JSON.stringify({ text: 'hello' }), { status: 200, headers: { 'Content-Type': 'application/json' } }));
  r = await speaking;
  check('...and the call ends as any other', r.status === 200 && r.json.text === 'hello', r.text.slice(0, 200));

  // The check can tell: what fetch still holds is not collected.
  keeps = true;
  const holding = chat(app, { body: text });
  await until(() => answers.length === 3);
  await collected(uploads, 3000);
  check('(a request that fetch still holds is not collected, while its upload is)',
    (await collected(built, 300)) === false && gone(uploads) && kept.length === 1, show({ uploads: gone(uploads), built: gone(built) }));
  answers[2](sse());
  check('...and that call ends as any other too', (await holding).status === 200);
  check('the generic error handler was never reached', app.genericHits.length === 0);
  await nothingHeld(app, 'a waiting call');
  await app.close();
}

// Every call is charged, also where that is easy to miss: calls side by side
// past the allowance, a cost too high to be believed, and what a stopped
// server had already sent upstream.
async function chargeSection(upstream) {
  console.log('\n--- every call is charged ---');
  const costHigh = '[trial] reported cost above what a call can cost';
  // An allowance that the hold of one call fills: of four at once, one runs.
  upstream.setMode({ mode: 'ok', usage: { cost: 0.004 }, delayMs: 0, pieces: undefined, pieceDelayMs: 0 });
  const smallDoor = doorway();
  const small = await makeApp(upstream, { TRIAL_USD_PER_ID: '0.005' }, { fetchImpl: smallDoor.fetchImpl });
  const four = await together(smallDoor, Array.from({ length: 4 }, () => () => chat(small)));
  check('calls side by side cannot pass the allowance together: one runs, the others are busy',
    show(four.map((x) => x.status).sort()) === show([200, 503, 503, 503]) && four.filter((x) => isRefusal(x, 'busy')).length === 3,
    show(four.map((x) => x.status)));
  let row = trialRow(small.db, IDS[0]);
  check('...and the trial is charged for the one', near(row.used_usd, 0.004) && row.chat_requests === 1 && row.held_usd === 0, show(row));
  check('the next call runs, and may pass the allowance by its own cost',
    (await chat(small)).status === 200 && near(trialRow(small.db, IDS[0]).used_usd, 0.008));
  check('...after which the trial is spent', isRefusal(await chat(small), 'trial_spent'));
  await nothingHeld(small, 'calls side by side');
  await small.close();

  // Dropped as implausible, such a cost would leave the call metered by a
  // small estimate instead.
  upstream.setMode({ usage: { cost: 10.01 } });
  const dear = await makeApp(upstream);
  let r = await chat(dear);
  check('an answer that cost more than a call can is still passed on', r.status === 200 && r.text.includes('Opening '));
  row = trialRow(dear.db, IDS[0]);
  const dearMonth = monthly(dear.db, 'chat', 'ok');
  check('...and charged in full', near(row.used_usd, 10.01) && near(dearMonth.cost_provider_usd, 10.01) && dearMonth.cost_estimate_usd === 0, show(row));
  check('...with a line that says such a cost was seen', dear.logs.includes(costHigh), show(dear.logs));
  check('...so its trial is spent', (await status(dear)).json.state === 'spent');
  r = await chat(dear, { id: IDS[1], ip: IP_B });
  check('...and the day\'s ceiling is reached for everyone', isRefusal(r, 'trial_paused', createTrialRouter.PAUSED_UNTIL_TOMORROW), r.text);
  upstream.setMode({ usage: undefined });
  await nothingHeld(dear, 'a dear call');
  await dear.close();

  // The price ceiling that goes upstream bounds what a token costs, so the
  // tokens an answer reports say the most it can have cost. More than that is a
  // charge for something the trial does not offer, and the log says so. The
  // fake upstream reports 1200 tokens in and 34 out unless told otherwise.
  const waryDoor = doorway();
  const wary = await makeApp(upstream, {}, { fetchImpl: waryDoor.fetchImpl });
  const tokensWorth = (fake.DEFAULT_USAGE.prompt_tokens * wary.config.inputUsdPerMtokCeiling
    + fake.DEFAULT_USAGE.completion_tokens * wary.config.outputUsdPerMtokCeiling) / 1e6;
  // What a call is held for, read while one stands at the upstream's door.
  upstream.setMode({ mode: 'ok', usage: undefined, delayMs: 0 });
  waryDoor.shut();
  const probe = chat(wary);
  await until(() => waryDoor.waiting() === 1);
  const hold = wary.router.load().heldUsd;
  waryDoor.open();
  check('(a call in flight shows what it is held for)', (await probe).status === 200 && hold > 0, String(hold));
  const uncounted = (cost) => ({ prompt_tokens: undefined, completion_tokens: undefined, cost });
  // [what the upstream reports, its usage, whether the log says the cost is high]
  const costs = [
    ['what an answer costs today, a tenth of its tokens\' worth', undefined, false],
    ['exactly its tokens\' worth', { cost: tokensWorth }, false],
    ['a rounding above its tokens\' worth', { cost: tokensWorth * 1.04 }, false],
    ['a tenth above its tokens\' worth', { cost: tokensWorth * 1.1 }, true],
    ['that cost with ten times the tokens to show for it', { prompt_tokens: 12000, completion_tokens: 340, cost: tokensWorth * 1.1 }, false],
    ['a cost with no tokens to show for it', { prompt_tokens: 0, completion_tokens: 0, cost: 0.0001 }, true],
    ['no token counts, and a cost below what the call was held for', uncounted(hold * 0.99), false],
    ['no token counts, and a cost above what the call was held for', uncounted(hold * 1.01), true],
  ];
  let charged = trialRow(wary.db, IDS[0]).used_usd;
  for (const [what, usage, said] of costs) {
    upstream.setMode({ usage });
    const logged = wary.logs.length;
    r = await chat(wary);
    charged += usage === undefined ? fake.DEFAULT_USAGE.cost : usage.cost;
    check(`${what}: ${said ? 'the log says so, once' : 'the log says nothing of it'}`,
      r.status === 200 && wary.logs.slice(logged).filter((line) => line === costHigh).length === (said ? 1 : 0), show(wary.logs.slice(logged)));
    check('...and the trial is charged what was reported', near(trialRow(wary.db, IDS[0]).used_usd, charged), show(trialRow(wary.db, IDS[0])));
  }
  check('(without token counts the measure is far looser: every output token the call may write)', hold > 10 * tokensWorth, show({ hold, tokensWorth }));
  upstream.setMode({ usage: undefined });
  await nothingHeld(wary, 'a wary meter');
  await wary.close();

  // A server that stopped in the middle of two calls: what they held on their
  // trial is still in the database when the next one starts.
  const db = freshDb();
  const leftBy = (holdUsd) => ledger.holdForCall(db, {
    trialKey: ledger.trialKeyFor(IDS[0]), dayUtc: ledger.dayUtcKey(NOW), ipHash: '0123456789abcdef', maxNewIds: 3, nowMs: NOW, holdUsd, usdPerId: 1,
  });
  leftBy(0.05);
  leftBy(0.02);
  const next = await makeApp(upstream, {}, { db });
  row = trialRow(db, IDS[0]);
  check('what a stopped server left held is charged to its trial at the next start', near(row.used_usd, 0.07) && row.held_usd === 0, show(row));
  check('...and to the month', near(ledger.monthSpendUsd(db, ledger.monthKey(NOW)), 0.07));
  check('...with one line that counts the trials', show(next.logs) === show(['[trial] holds of a stopped server charged trials=1']), show(next.logs));
  check('...which the status shows', (await status(next)).json.usedUsd === 0.07);
  check('...and the trial goes on', (await chat(next)).status === 200);
  await nothingHeld(next, 'a stopped server');
  await next.close();
  const third = await makeApp(upstream, {}, { db });
  check('a start with nothing left held charges nothing and says nothing',
    third.logs.length === 0 && near(trialRow(db, IDS[0]).used_usd, 0.07 + fake.DEFAULT_USAGE.cost), show(third.logs));
  await third.close();
}

// A server that is stopping (a deploy): no new call starts, and the calls in
// flight are answered and metered before it goes.
async function drainSection(upstream) {
  console.log('\n--- a server that is stopping ---');
  upstream.setMode({ mode: 'ok', pieces: ['one ', 'two ', 'three ', 'four '], pieceDelayMs: 20, usage: undefined, delayMs: 0 });
  const quiet = await makeApp(upstream);
  let started = Date.now();
  check('with no call in flight a stop waits for nothing', (await quiet.router.drain(5000)) === true && Date.now() - started < 500);
  await quiet.close();

  // The call in flight stands at the upstream's door until the stop has been
  // looked at from every side, so none of this depends on how long it runs.
  const door = doorway();
  const app = await makeApp(upstream, {}, { fetchImpl: door.fetchImpl });
  const before = upstream.requests.length;
  door.shut();
  const running = chat(app, { id: IDS[0] });
  await until(() => door.waiting() === 1);
  check('a call in flight is counted', app.router.load().calls === 1 && app.router.load().heldUsd > 0, show(app.router.load()));
  let drained = null;
  const stop = app.router.drain(5000).then((value) => { drained = value; return value; });
  let r = await chat(app, { id: IDS[1], ip: IP_B });
  check('a server that is stopping starts no new call: busy', isRefusal(r, 'busy') && r.json.retryAfterMs === 2000, r.text);
  check('...and lets the caller\'s connection go, so its next call finds the next server', r.headers.get('connection') === 'close',
    String(r.headers.get('connection')));
  r = await speech(app, { id: IDS[1], ip: IP_B });
  check('...for voice too', isRefusal(r, 'busy'), r.text);
  const s = await status(app, { id: IDS[0] });
  check('the status still answers', s.status === 200 && s.json.state === 'active', s.text);
  await wait(50);
  check('the stop is still waiting while the call runs', drained === null);
  door.open();
  r = await running;
  check('the call in flight gets its whole answer', r.status === 200 && r.text.includes('four ') && r.text.trimEnd().endsWith('data: [DONE]'), r.text.slice(-120));
  check('...then the stop goes on', (await stop) === true && drained === true);
  const row = trialRow(app.db, IDS[0]);
  check('...with the call metered', row !== null && near(row.used_usd, fake.DEFAULT_USAGE.cost) && row.held_usd === 0, show(row));
  check('nothing new went upstream meanwhile, and no other trial began', upstream.requests.length === before + 1 && trialRow(app.db, IDS[1]) === null);
  await nothingHeld(app, 'a stop');
  await app.close();

  // A call whose body is still coming when the stop begins. Started now, it
  // could outlast the stop, be cut, and be charged all it was held for.
  upstream.setMode({ mode: 'ok', pieces: undefined, pieceDelayMs: 0 });
  const late = await makeApp(upstream);
  const sentBefore = upstream.requests.length;
  const text = JSON.stringify(CHAT);
  const lateHeaders = Object.assign(headersFor({ id: IDS[0], ip: IP_A, type: 'application/json' }), { 'Content-Length': Buffer.byteLength(text) });
  const uploading = await rawPost(late, CONTRACT.PATHS.chat, lateHeaders, text.slice(0, 20));
  await until(() => late.router.load().bodyBytes > 0);
  check('a request whose body is still coming is no call yet', late.router.load().calls === 0, show(late.router.load()));
  started = Date.now();
  check('...so a stop does not wait for it', (await late.router.drain(5000)) === true && Date.now() - started < 500, String(Date.now() - started));
  uploading.socket.write(text.slice(20));
  await Promise.race([uploading.ended, wait(3000)]);
  check('a call whose body arrives after the stop began starts nothing: busy',
    /^HTTP\/1\.1 503 /.test(uploading.text()) && uploading.text().includes('"reason":"busy"'), uploading.text().slice(0, 200));
  check('...its caller\'s connection is let go, for the next server',
    uploading.closed === true && /\r\nconnection: close\r\n/i.test(uploading.text()), uploading.text().slice(0, 300));
  check('...nothing of it went upstream, and no trial began', upstream.requests.length === sentBefore && trialRow(late.db, IDS[0]) === null);
  await nothingHeld(late, 'a body that came too late');
  await late.close();

  // Two requests on one connection, one behind the other, and the connection
  // closes. The second response never had the connection, and hears nothing of
  // its closing: its call must not stay counted, or every later stop waits its
  // whole time for a call that is long over.
  upstream.setMode({ mode: 'ok', delayMs: 0 });
  const pipedDoor = doorway();
  const piped = await makeApp(upstream, {}, { fetchImpl: pipedDoor.fetchImpl });
  const closed = async (app) => { while ((await connections(app)) > 0) await wait(10); return true; };
  const pipedHeaders = Object.assign(headersFor({ id: IDS[0], ip: IP_A, type: 'application/json' }), { 'Content-Length': Buffer.byteLength(text) });
  pipedDoor.shut();
  const twice = await rawPost(piped, CONTRACT.PATHS.chat, pipedHeaders, text + requestText(piped, CONTRACT.PATHS.chat, pipedHeaders, text));
  check('two requests on one connection both run',
    await until(() => pipedDoor.waiting() === 2) && piped.router.load().calls === 2, show(piped.router.load()));
  // The connection closes first, and the answers come after.
  twice.socket.destroy();
  check('(the server has seen their connection close)', await Promise.race([closed(piped), wait(3000).then(() => false)]));
  check('...and both calls are still running', piped.router.load().calls === 2, show(piped.router.load()));
  pipedDoor.open();
  check('once their answers have come, neither is counted any more',
    await until(() => piped.router.load().calls === 0, 5000), show(piped.router.load()));
  check('...so a stop waits for nothing', (await piped.router.drain(3000)) === true);
  check('...and both were charged to the trial', trialRow(piped.db, IDS[0]).chat_requests === 2 && trialRow(piped.db, IDS[0]).held_usd === 0,
    show(trialRow(piped.db, IDS[0])));
  await nothingHeld(piped, 'two requests on one connection');
  await piped.close();

  // The other order: calls are answered while the one before them still runs,
  // their answers wait their turn for the connection, and then the connection
  // closes. More than ten of them, which a connection must take in its stride:
  // Node warns of a leak when one thing is listened to more often than that.
  // Requests that are refused there are no calls, and are never counted.
  const queuedDoor = doorway();
  let sentOn = 0;
  const queued = await makeApp(upstream, { TRIAL_MAX_PER_ID: '16' }, {
    // Only the first call stands at the door.
    fetchImpl: (...args) => { sentOn += 1; return (sentOn === 1 ? queuedDoor.fetchImpl : globalThis.fetch)(...args); },
  });
  const unfit = JSON.stringify({ stream: true });
  const unfitHeaders = Object.assign({}, pipedHeaders, { 'Content-Length': Buffer.byteLength(unfit) });
  const refusals = () => { const row = monthly(queued.db, 'chat', 'invalid_request'); return row === null ? 0 : row.requests; };
  const warned = [];
  const onWarning = (warning) => { warned.push(`${warning.name}: ${warning.message}`); };
  process.on('warning', onWarning);
  queuedDoor.shut();
  const behind = await rawPost(queued, CONTRACT.PATHS.chat, pipedHeaders, text);
  await until(() => queuedDoor.waiting() === 1);
  behind.socket.write(requestText(queued, CONTRACT.PATHS.chat, pipedHeaders, text).repeat(12)
    + requestText(queued, CONTRACT.PATHS.chat, unfitHeaders, unfit).repeat(3));
  const metered = () => trialRow(queued.db, IDS[0]).chat_requests;
  check('calls answered while the one before them on the connection still runs are counted until their answers can go',
    await until(() => refusals() === 3 && metered() === 12) && queuedDoor.waiting() === 1 && queued.router.load().calls === 13,
    show({ load: queued.router.load(), refused: refusals(), metered: metered() }));
  behind.socket.destroy();
  check('...and no longer once the connection has closed, while the first still runs',
    await until(() => queued.router.load().calls === 1, 3000) && queuedDoor.waiting() === 1, show(queued.router.load()));
  await wait(20);
  process.off('warning', onWarning);
  check('...and so many on one connection made Node warn of nothing', warned.length === 0, show(warned));
  queuedDoor.open();
  check('...nor the first, once its answer has come', await until(() => queued.router.load().calls === 0, 5000), show(queued.router.load()));
  check('...so a stop waits for nothing', (await queued.router.drain(3000)) === true);
  check('...and each was charged to the trial', metered() === 13 && trialRow(queued.db, IDS[0]).held_usd === 0,
    show(trialRow(queued.db, IDS[0])));
  await nothingHeld(queued, 'calls and refused requests behind a running one');
  await queued.close();

  upstream.setMode({ mode: 'hang', pieces: undefined, pieceDelayMs: 0 });
  const stuck = await makeApp(upstream, { TRIAL_CHAT_IDLE_TIMEOUT_MS: '1000' });
  const hung = chat(stuck, { id: IDS[0] });
  await until(() => stuck.router.load().calls === 1 && trialRow(stuck.db, IDS[0]) !== null);
  started = Date.now();
  const gaveUp = await stuck.router.drain(100);
  check('a stop does not wait for ever: after its time it says a call is still running',
    gaveUp === false && Date.now() - started >= 90 && Date.now() - started < 900, String(Date.now() - started));
  check('...and that call still holds what it may cost, for the next start to charge', trialRow(stuck.db, IDS[0]).held_usd > 0);
  r = await hung;
  check('(left alone, that call ends as a timeout and is charged to its trial)',
    isRefusal(r, 'timeout') && trialRow(stuck.db, IDS[0]).held_usd === 0 && trialRow(stuck.db, IDS[0]).used_usd > 0, r.text);
  await nothingHeld(stuck, 'a stop that ran out of time');
  await stuck.close();
  upstream.setMode({ mode: 'ok' });
}

async function statusSection(upstream) {
  console.log('\n--- GET /status ---');
  const app = await makeApp(upstream);
  let s = await status(app, { id: null });
  check('without a trial ID the status is that of a new trial', s.status === 200 && sameKeys(s.json, CONTRACT.STATUS_KEYS) && s.json.state === 'new', s.text);
  check('...with the allowance and the days', s.json.usedUsd === 0 && s.json.limitUsd === CONTRACT.DEFAULT_LIMIT_USD && s.json.days === CONTRACT.DEFAULT_DAYS);
  check('...no dates', s.json.startedAt === null && s.json.endsAt === null && s.json.pausedUntil === null);
  check('...and no cache keeping it', s.headers.get('cache-control') === 'no-store');
  check('every state the status may say is in the contract', CONTRACT.STATES.includes(s.json.state));
  s = await status(app, { id: 'nope' });
  check('a malformed trial ID is invalid_request', isRefusal(s, 'invalid_request'), s.text);
  const before = upstream.requests.length;
  await status(app);
  check('a status call never reaches the upstream', upstream.requests.length === before);
  check('...and writes no row', app.db.prepare('SELECT COUNT(*) AS n FROM trial_ids').get().n === 0);
  await app.close();
}

async function faultSection(upstream) {
  console.log('\n--- ledger faults fail closed ---');
  const app = await makeApp(upstream);
  app.db.exec('DROP TABLE trial_ids');
  const before = upstream.requests.length;
  let r = await chat(app);
  check('an unreadable trial is a server_error, not a free pass', isRefusal(r, 'server_error'), r.text);
  r = await speech(app);
  check('...for voice too', isRefusal(r, 'server_error'), r.text);
  r = await status(app);
  check('...and for the status', isRefusal(r, 'server_error'), r.text);
  check('nothing reached the upstream', upstream.requests.length === before);
  check('the generic error handler was never reached', app.genericHits.length === 0);
  check('no log line quotes the SQL error', app.logs.every((l) => !/no such table/i.test(l)), show(app.logs));
  await app.close();
}

function privacySection() {
  console.log('\n--- nothing leaks ---');
  const logs = everything.logs.join('\n');
  check('there are log lines to check', everything.logs.length > 20, String(everything.logs.length));
  // Beside the attempt line: the rule a refused body broke, the kind of origin
  // that was refused, and three lines that say something happened. What
  // follows an '=' is a word from a fixed list or a count.
  const fixed = new RegExp('^\\[trial\\] (attempt \\{.*\\}|ledger write failed|spend seed failed'
    + '|chat body refused rule=(' + CHAT_REQUEST.RULES.join('|') + ')'
    + '|origin refused kind=(none|other|null|https|http|extension)'
    + '|holds of a stopped server charged trials=\\d+'
    + '|reported cost above what a call can cost)$');
  check('every log line is a fixed trial line', everything.logs.every((l) => fixed.test(l)),
    show(everything.logs.filter((l) => !fixed.test(l)).slice(0, 5)));
  const content = [PROMPT_MARKER, ANSWER_MARKER, TRANSCRIPT_MARKER, UPSTREAM_ERROR_MARKER, fake.SEGMENT_TEXT_MARKER, WAV_B64.slice(64, 104),
    BODY_MARKER, 'evil.example', EXTENSION_ORIGIN.slice(-20)];
  const secrets = [KEY, IP_A, IP_B, IP_C, IP_D, ...IDS, MORE_IDS, ...content];
  for (const secret of secrets) {
    check(`no log line carries ${secret.slice(0, 14)}...`, !logs.includes(secret));
  }
  const refusals = everything.refusals.join('\n');
  check('there are refusals to check', everything.refusals.length > 40, String(everything.refusals.length));
  for (const secret of secrets) {
    check(`no refusal carries ${secret.slice(0, 14)}...`, !refusals.includes(secret));
  }
  const cells = [];
  for (const db of everything.dbs) {
    for (const table of ['trial_ids', 'trial_monthly', 'trial_ip_new_ids']) {
      let rows = [];
      try { rows = db.prepare(`SELECT * FROM ${table}`).all(); } catch (_e) { rows = []; }
      for (const row of rows) cells.push(...Object.values(row).map(String));
    }
  }
  const stored = cells.join('\n');
  check('the tables hold some rows to check', cells.length > 100, String(cells.length));
  for (const secret of secrets) {
    check(`no table cell carries ${secret.slice(0, 14)}...`, !stored.includes(secret));
  }
}

function staticSection() {
  console.log('\n--- static checks ---');
  function stripComments(s) {
    return s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/[^\n]*/g, '$1');
  }
  const files = fs.readdirSync(TRIAL_DIR).filter((f) => f.endsWith('.js')).map((f) => path.join(TRIAL_DIR, f));
  files.push(ROUTE_PATH, CORS_POLICY_PATH);
  // Seven since the trial got two more files: chat-request.js, which builds
  // what goes upstream, and the CORS policy that decides who may call.
  check('the scan covers chat-request, config, contract, ledger, upstream, the route and the CORS policy', files.length === 7,
    files.map((f) => path.basename(f)).join(','));
  for (const file of files) {
    const src = stripComments(fs.readFileSync(file, 'utf8'));
    const name = path.relative(SERVER, file);
    for (const [label, re] of [
      ['err.message', /\b(err|error|e|fault)\.message\b/],
      ['a stack', /\.stack\b/],
      ['console.error(err', /console\.error\(\s*(err|error|e)\b/],
      ['req.ip', /req\.ip\b/],
      ['req.body in a log', /log\([^)]*req\.body/],
      ['process.env', /process\.env/],
    ]) {
      check(`${name} never uses ${label}`, !re.test(src));
    }
  }
  const route = stripComments(fs.readFileSync(ROUTE_PATH, 'utf8'));
  // One hash is of the /56 network the limits count by, the other of the /48
  // network whose room a body takes and whose share a new trial takes.
  check('routes/trial.js reads the client IP exactly twice',
    (route.match(/clientIp\(\s*req\s*\)/g) || []).length === 2);
  check('...inline, each time straight into a daily-salted hash',
    /hashIp\(\s*ipKeyGenerator\(\s*clientIp\(\s*req\s*\)\s*\)\s*,\s*db\s*\)/.test(route)
    && /hashIp\(\s*ipKeyGenerator\(\s*clientIp\(\s*req\s*\)\s*,\s*ROOM_IPV6_PREFIX\s*\)\s*,\s*db\s*\)/.test(route));
  check('...and never into an escaping local', !/\b(const|let|var)\s+\w*ip\w*\s*=\s*clientIp\(/i.test(route));
  check('routes/trial.js has no console call', !/console\.(log|warn|error|info)\s*\(/.test(route));
  const builder = stripComments(fs.readFileSync(path.join(TRIAL_DIR, 'chat-request.js'), 'utf8'));
  check('the model a caller names is never read', !/parsed\.model\b/.test(route) && !/req\.body\.model\b/.test(route)
    && !/parsed\.model\b/.test(builder));
  check('...nor its routing, its plugins or how many answers it wants',
    !/parsed\.(models|provider|plugins|transforms|route|web_search_options|modalities|user|n)\b/.test(builder));
  check('the route never copies a field of the request upstream', !/CHAT_PASS_FIELDS/.test(route) && !/Object\.assign\(\s*body\s*,\s*parsed/.test(builder));
  check('the paused sentence for a day has no em dash either, and names tomorrow',
    !/\u2014/.test(createTrialRouter.PAUSED_UNTIL_TOMORROW) && /tomorrow/.test(createTrialRouter.PAUSED_UNTIL_TOMORROW));
  check('every reason has a sentence', CONTRACT.GATEWAY_REASONS.every((reason) => typeof createTrialRouter.SENTENCES[reason] === 'string'
    && createTrialRouter.SENTENCES[reason].length > 0));
  check('no sentence uses an em dash', Object.values(createTrialRouter.SENTENCES).every((s) => !/\u2014/.test(s)));
}

// The mic of the extension (utils/voice-transcribe.js) builds its own request
// and reads the reply itself. Here both run against this router, so the two
// sides cannot drift apart: only the origin is swapped for the test's.
async function micSection(upstream) {
  console.log('\n--- the extension\'s mic against this router ---');
  upstream.setMode({ mode: 'ok', text: TRANSCRIPT_MARKER, seconds: undefined, cost: undefined, usage: undefined });
  const hear = (app, id, extra) => VoiceTranscribe.transcribe(Object.assign({
    service: 'fsb',
    model: CONTRACT.SPEECH_MODEL,
    key: id,
    samples: new Float32Array(16000).fill(0.25),
    fetchImpl: (url, init) => {
      const at = url.indexOf(CONTRACT.BASE_PATH);
      const headers = Object.assign({ 'Fly-Client-IP': IP_A }, init.headers);
      return fetch(app.base + url.slice(at + CONTRACT.BASE_PATH.length), Object.assign({}, init, { headers }));
    },
  }, extra));

  const app = await makeApp(upstream);
  check('its request goes to the speech path of the contract',
    VoiceTranscribe.ENDPOINTS.fsb.endsWith(CONTRACT.BASE_PATH + CONTRACT.PATHS.speech), VoiceTranscribe.ENDPOINTS.fsb);
  let reply = await hear(app, IDS[0]);
  check('a sentence from the mic comes back as words', reply.ok === true && reply.text === TRANSCRIPT_MARKER, show(reply));
  check('...with the noise scores of the long reply', typeof reply.noSpeech === 'number' && typeof reply.logprob === 'number', show(reply));
  const seen = upstream.requests[upstream.requests.length - 1];
  check('one second of sound went upstream as the WAV the mic made',
    Buffer.isBuffer(seen.audio) && seen.audio.length === CONTRACT.WAV_HEADER_BYTES + CONTRACT.WAV_BYTES_PER_SECOND, String(seen.audio && seen.audio.length));
  check('...in the long format, to the trial\'s model', seen.fields.response_format === 'verbose_json' && seen.fields.model === DEFAULT_SPEECH_MODEL, show(seen.fields));
  check('...and the trial began with it', trialRow(app.db, IDS[0]) !== null && trialRow(app.db, IDS[0]).speech_requests === 1);

  // Whoever runs the model may refuse the long format. The mic then asks for the short one.
  upstream.setMode({ mode: 'status', status: 400, errorBody: { error: { message: 'verbose_json is not supported', code: 400 } } });
  const asked = upstream.requests.length;
  reply = await hear(app, IDS[0]);
  check('a format the upstream refuses is asked for again in the short one',
    show(upstream.requests.slice(asked).map((one) => one.fields.response_format)) === show(['verbose_json', 'json'])
    && reply.ok === false && reply.reason === 'rejected', show(reply));
  upstream.setMode({ mode: 'ok', status: undefined, errorBody: undefined });

  upstream.setMode({ usage: { cost: 1.5 } });
  await chat(app);
  reply = await hear(app, IDS[0]);
  check('a spent trial reads as the trial\'s own no',
    show(reply) === show({ ok: false, reason: 'trial', trial: 'trial_spent', resetsAt: null }) && VoiceTranscribe.isRefusal(reply.reason), show(reply));
  reply = await hear(app, 'not-a-trial-id');
  check('a request the router cannot take is no reason to change engines', reply.ok === false && reply.reason === 'rejected', show(reply));
  await app.close();

  upstream.setMode({ usage: { cost: 0.6 } });
  const full = await makeApp(upstream, { TRIAL_MONTHLY_USD_CAP: '1' });
  await chat(full, { id: IDS[1] });
  await chat(full, { id: IDS[2], ip: IP_B });
  reply = await hear(full, IDS[1]);
  check('a month that is used up reads as paused, with the day it ends',
    reply.reason === 'trial' && reply.trial === 'trial_paused' && reply.resetsAt === new Date(Date.UTC(2027, 0, 1)).toISOString(), show(reply));
  await full.close();

  const off = await makeApp(upstream, { TRIAL_ENABLED: 'false' });
  reply = await hear(off, IDS[0]);
  check('a trial that is switched off reads as not there', reply.reason === 'trial' && reply.trial === 'disabled', show(reply));
  await off.close();
  upstream.setMode({ usage: undefined, text: undefined });
}

/** The Android app's two requests, as autopilot/OpenRouterChat.kt and voice/Transcription.kt write them. */
async function phoneSection(upstream) {
  console.log('\n--- the Android app\'s requests ---');
  upstream.setMode({ mode: 'ok', text: TRANSCRIPT_MARKER, seconds: undefined, cost: undefined, usage: undefined });
  const app = await makeApp(upstream);
  const call = { id: 'call_1', type: 'function', function: { name: 'open_tab', arguments: '{"url":"com.android.settings"}' } };
  const step = {
    model: CONTRACT.CHAT_MODEL,
    messages: [
      { role: 'system', content: 'You work a phone.' },
      { role: 'user', content: PROMPT_MARKER },
      { role: 'assistant', content: null, tool_calls: [call], reasoning_details: [{ type: 'reasoning.text', text: 'Settings first.' }] },
      { role: 'tool', tool_call_id: 'call_1', content: 'Opened.' },
    ],
    max_tokens: 8192,
    temperature: 0,
    stream: true,
    tools: CHAT.tools,
    tool_choice: 'auto',
  };
  // OkHttp names the charset with a text body, and asks for a packed answer by itself.
  const phone = { type: 'application/json; charset=utf-8', headers: { 'x-session-id': 'a1b2c3d4', 'Accept-Encoding': 'gzip', 'User-Agent': 'okhttp/5.5.1' } };
  let r = await chat(app, Object.assign({ body: step }, phone));
  let seen = upstream.requests[upstream.requests.length - 1];
  check('a step of a phone task is answered as a stream', r.status === 200 && /^text\/event-stream/.test(r.headers.get('content-type') || ''), r.text.slice(0, 200));
  check('...with the calls and the reasoning of the earlier steps passed on', sameJson(seen.body.messages, step.messages), show(seen.body.messages));
  check('...with its tools, its choice of them and its temperature',
    show(seen.body.tools) === show(step.tools) && seen.body.tool_choice === 'auto' && seen.body.temperature === 0);
  check('...with the output it asks for', seen.body.max_tokens === step.max_tokens, String(seen.body.max_tokens));
  check('...and the number of the talk, by which a provider keeps its cache', seen.headers['x-session-id'] === 'a1b2c3d4');

  // Sorting what was said into a new task, a change or nothing asks for no reasoning and few words.
  r = await chat(app, Object.assign({ body: { model: step.model, messages: step.messages.slice(0, 2), max_tokens: 200, temperature: 0, stream: true, reasoning: { effort: 'none' } } }, phone));
  seen = upstream.requests[upstream.requests.length - 1];
  check('a short question without reasoning stays one', r.status === 200 && show(seen.body.reasoning) === show({ effort: 'none' }) && seen.body.max_tokens === 200, show(seen.body.reasoning));

  r = await speech(app, { format: 'verbose_json', headers: { 'Accept-Encoding': 'gzip', 'User-Agent': 'okhttp/5.5.1' } });
  check('what is said to a phone comes back as words', r.status === 200 && r.json.text === TRANSCRIPT_MARKER, r.text);
  const row = trialRow(app.db, IDS[0]);
  check('...all of it on the phone\'s one trial', row !== null && row.chat_requests === 2 && row.speech_requests === 1, show(row));
  await nothingHeld(app, 'the phone');
  await app.close();
  upstream.setMode({ text: undefined });
}

async function main() {
  console.log('--- trial-gateway-router ---');
  const upstream = await fake.startFakeUpstream({ mode: 'ok' });
  try {
    await gateSection(upstream);
    await bodySection(upstream);
    await originSection(upstream);
    await chatSection(upstream);
    await speechSection(upstream);
    await micSection(upstream);
    await phoneSection(upstream);
    await allowanceSection(upstream);
    await ceilingSection(upstream);
    await daySection(upstream);
    await networkSection(upstream);
    roomSection();
    await memorySection(upstream);
    await letGoSection(upstream);
    await failureSection(upstream);
    await cutSection(upstream);
    await chargeSection(upstream);
    await drainSection(upstream);
    await statusSection(upstream);
    await faultSection(upstream);
    privacySection();
    staticSection();
  } finally {
    await upstream.close();
  }
  console.log(`\n=== trial-gateway-router results: ${passed} passed, ${failed} failed ===`);
  process.exit(failed > 0 ? 1 : 0);
}

main().catch((error) => {
  console.error('trial-gateway-router crashed:', error && error.stack ? error.stack : error);
  process.exit(1);
});
