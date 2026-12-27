/**
 * The FSB free trial -- the /api/trial router.
 *
 * Covers showcase/server/src/routes/trial.js in an in-process app built in the
 * production middleware order (trust proxy, CORS, the global JSON parser, the
 * router, a generic error handler that must never be reached), against the
 * loopback fake upstream:
 *   - every refusal in pipeline order, with the contract's status and keys;
 *   - a chat answer is passed on as it arrives, with the model forced, routing
 *     fields dropped and the cost metered to the trial;
 *   - a transcription forwards the audio byte for byte and meters its cost on
 *     the same meter;
 *   - the trial's allowance and its days, the monthly ceiling (also after a
 *     restart), new trial IDs per network per day, the per-IP rate, calls per
 *     trial ID, and the no-queue semaphore;
 *   - upstream failures meter nothing, only a timeout accrues spend, and a
 *     caller that leaves mid-answer is metered for what was sent;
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
const path = require('path');

const ROOT = path.join(__dirname, '..');
const SERVER = path.join(ROOT, 'showcase', 'server');
const SERVER_NM = path.join(SERVER, 'node_modules');
const TRIAL_DIR = path.join(SERVER, 'src', 'trial');
const ROUTE_PATH = path.join(SERVER, 'src', 'routes', 'trial.js');

const Database = require(require.resolve('better-sqlite3', { paths: [SERVER_NM] }));
const express = require(require.resolve('express', { paths: [SERVER_NM] }));
const cors = require(require.resolve('cors', { paths: [SERVER_NM] }));
const { initializeDatabase } = require(path.join(SERVER, 'src', 'db', 'schema'));
const { createGlobalJsonParser } = require(path.join(SERVER, 'src', 'middleware', 'global-json-parser'));
const createTrialRouter = require(ROUTE_PATH);
const { loadTrialConfig, DEFAULT_CHAT_MODEL, DEFAULT_SPEECH_MODEL } = require(path.join(TRIAL_DIR, 'config.js'));
const { CONTRACT } = require(path.join(TRIAL_DIR, 'contract.js'));
const ledger = require(path.join(TRIAL_DIR, 'ledger.js'));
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
const WAV = fake.makeWav(2, 0x5a);
const WAV_B64 = WAV.toString('base64');
const NOW = Date.UTC(2026, 11, 16, 12, 0, 0);
const DAY = 24 * 60 * 60 * 1000;
const IP_A = '203.0.113.10';
const IP_B = '198.51.100.20';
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
  const app = express();
  app.set('trust proxy', 1);
  app.use(cors({ origin: true, credentials: true }));
  app.use(createGlobalJsonParser());
  app.use(CONTRACT.BASE_PATH, createTrialRouter({
    db,
    config,
    fetchImpl: (...args) => globalThis.fetch(...args),
    now: () => clock.now,
    log: { log: keep, warn: keep, error: keep },
  }));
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

/** A refusal with exactly the contract's keys, its status, and a fixed sentence. */
function isRefusal(r, reason) {
  return r.status === CONTRACT.HTTP_STATUS_BY_REASON[reason]
    && sameKeys(r.json, CONTRACT.REFUSAL_KEYS)
    && r.json.ok === false
    && r.json.reason === reason
    && r.json.httpStatus === r.status
    && sameKeys(r.json.error, CONTRACT.ERROR_KEYS)
    && r.json.error.type === CONTRACT.ERROR_TYPE
    && r.json.error.code === reason
    && r.json.error.message.startsWith(`${CONTRACT.ERROR_PREFIX}${reason} `)
    && r.json.error.message === `${CONTRACT.ERROR_PREFIX}${reason} ${createTrialRouter.SENTENCES[reason]}`
    && r.headers.get('cache-control') === 'no-store';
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
  r = await chat(app, { body: { messages: ['hello'] } });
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
  check('a refusal writes no log line', app.logs.length === 0, show(app.logs));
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

  const whole = Object.assign({}, CHAT, { max_completion_tokens: 64 });
  delete whole.stream;
  r = await chat(app, { body: whole });
  seen = upstream.requests[upstream.requests.length - 1];
  check('an answer asked for whole is 200 JSON', r.status === 200 && /^application\/json/.test(r.headers.get('content-type') || ''), r.text.slice(0, 200));
  check('...with the answer', r.json && r.json.choices[0].message.content.includes(ANSWER_MARKER));
  check('...asked for without a stream', !('stream' in seen.body) && !('stream_options' in seen.body));
  check('...and with the smaller output limit kept', seen.body.max_tokens === 64, String(seen.body.max_tokens));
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
  // Two calls that each fit alone, and together do not, at the upper price.
  const big = JSON.stringify({ stream: true, messages: [{ role: 'user', content: 'y'.repeat(60000) }] });
  const tightPrice = { in: app.config.inputUsdPerMtokCeiling, out: app.config.outputUsdPerMtokCeiling };
  const each = (60000 * tightPrice.in + 8192 * tightPrice.out) / 1e6;
  const tight = await makeApp(upstream, { TRIAL_MONTHLY_USD_CAP: String(Math.round(each * 1.5 * 1e6) / 1e6) });
  upstream.setMode({ delayMs: 150 });
  const pair = await Promise.all([chat(tight, { id: IDS[0], body: big }), chat(tight, { id: IDS[1], body: big })]);
  upstream.setMode({ delayMs: 0 });
  check('side by side, the second waits for room under the ceiling: busy, not paused',
    show(pair.map((x) => x.status).sort()) === show([200, 503]) && pair.some((x) => isRefusal(x, 'busy')), show(pair.map((x) => x.text.slice(0, 120))));
  check('...and runs once the first has settled lower', (await chat(tight, { id: IDS[1], body: big })).status === 200);
  check('the generic error handler was never reached', tight.genericHits.length === 0);
  await tight.close();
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

  upstream.setMode({ delayMs: 150 });
  const one = await makeApp(upstream, { TRIAL_MAX_PER_ID: '1' });
  let pair = await Promise.all([chat(one), chat(one)]);
  check('more calls of one trial ID than allowed at a time: the extra one is busy',
    show(pair.map((x) => x.status).sort()) === show([200, 503]) && pair.some((x) => isRefusal(x, 'busy') && x.json.retryAfterMs === 2000),
    show(pair.map((x) => x.text.slice(0, 120))));
  pair = await Promise.all([chat(one), speech(one)]);
  check('a task and voice of one trial ID run side by side', pair.every((x) => x.status === 200), show(pair.map((x) => x.status)));
  pair = await Promise.all([chat(one, { id: IDS[0] }), chat(one, { id: IDS[1] })]);
  check('different trial IDs run side by side', pair.every((x) => x.status === 200), show(pair.map((x) => x.status)));
  check('the place is free again afterwards', (await chat(one)).status === 200);
  await one.close();

  const four = await makeApp(upstream);
  const many = await Promise.all([chat(four), chat(four), chat(four), chat(four), chat(four)]);
  check('by default four calls of one trial ID run at a time',
    many.filter((x) => x.status === 200).length === 4 && many.filter((x) => x.status === 503).length === 1, show(many.map((x) => x.status)));
  await four.close();

  const single = await makeApp(upstream, { TRIAL_MAX_CONCURRENCY: '1' });
  pair = await Promise.all([chat(single, { id: IDS[0] }), chat(single, { id: IDS[1] })]);
  check('with one slot a second caller is busy, not queued',
    show(pair.map((x) => x.status).sort()) === show([200, 503]), show(pair.map((x) => x.text.slice(0, 120))));
  check('the slot is released afterwards', (await chat(single, { id: IDS[1] })).status === 200);
  check('the generic error handler was never reached', single.genericHits.length === 0);
  await single.close();
  upstream.setMode({ delayMs: 0 });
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
  upstream.setMode({ mode: 'status', status: 403, errorBody: { error: { message: 'Key limit exceeded (monthly limit).' } } });
  r = await chat(app);
  check('the key\'s own monthly limit is trial_paused', isRefusal(r, 'trial_paused'), r.text);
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
  check('a timeout may have been billed, so it is held against the ceiling',
    speechTimeout !== null && near(speechTimeout.cap_accrued_usd, 2 * app.config.usdPerAudioSecondCeiling)
    && chatTimeout !== null && chatTimeout.cap_accrued_usd > 0, show([speechTimeout, chatTimeout]));
  check('...but not against the trial', trialRow(app.db, IDS[0]).used_usd === usedBefore);
  check('every attempt left one log line, none with the upstream\'s words',
    app.logs.length >= 10 && app.logs.every((l) => l.startsWith('[trial] attempt {') && !l.includes(UPSTREAM_ERROR_MARKER)), show(app.logs.slice(0, 3)));
  check('the generic error handler was never reached', app.genericHits.length === 0);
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
  for (let i = 0; i < 40 && monthly(app.db, 'chat', 'cut') === null; i += 1) await wait(25);
  const cut = monthly(app.db, 'chat', 'cut');
  check('a caller that leaves mid-answer is metered as cut', cut !== null && cut.requests === 1, show(cut));
  check('...by an estimate, since no usage chunk came', cut !== null && cut.cost_estimate_usd > 0 && cut.cost_provider_usd === 0, show(cut));
  const row = trialRow(app.db, IDS[0]);
  check('...on the trial\'s meter', row !== null && near(row.used_usd, cut ? cut.cost_estimate_usd : -1) && row.chat_requests === 1, show(row));
  await wait(120);
  const seen = upstream.requests[upstream.requests.length - 1];
  check('the upstream connection is let go', seen.closed === true && seen.finished === false, show([seen.closed, seen.finished]));
  upstream.setMode({ pieces: undefined, pieceDelayMs: 0 });
  check('and the trial ID\'s place is free again', (await chat(app)).status === 200);

  upstream.setMode({ mode: 'stall' });
  let r = await chat(app, { id: IDS[1] });
  check('an answer that stalls ends the response instead of hanging', r.status === 200 && r.text.includes('Opening '), r.text.slice(0, 200));
  check('...and is metered as cut', monthly(app.db, 'chat', 'cut').requests === 2);
  upstream.setMode({ mode: 'break' });
  r = await chat(app, { id: IDS[2] }).catch((error) => ({ status: 0, text: String(error && error.message) }));
  check('an answer the upstream breaks off is metered as cut', monthly(app.db, 'chat', 'cut').requests === 3, show(r));
  check('the generic error handler was never reached', app.genericHits.length === 0);
  await app.close();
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
  check('every log line is a fixed trial line',
    everything.logs.every((l) => /^\[trial\] (attempt \{.*\}|ledger write failed|spend seed failed)$/.test(l)), show(everything.logs.slice(0, 5)));
  const content = [PROMPT_MARKER, ANSWER_MARKER, TRANSCRIPT_MARKER, UPSTREAM_ERROR_MARKER, fake.SEGMENT_TEXT_MARKER, WAV_B64.slice(64, 104)];
  for (const secret of [KEY, IP_A, IP_B, ...IDS, ...content]) {
    check(`no log line carries ${secret.slice(0, 14)}...`, !logs.includes(secret));
  }
  const refusals = everything.refusals.join('\n');
  check('there are refusals to check', everything.refusals.length > 40, String(everything.refusals.length));
  for (const secret of [KEY, IP_A, IP_B, ...IDS, ...content]) {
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
  for (const secret of [KEY, IP_A, IP_B, ...IDS, ...content]) {
    check(`no table cell carries ${secret.slice(0, 14)}...`, !stored.includes(secret));
  }
}

function staticSection() {
  console.log('\n--- static checks ---');
  function stripComments(s) {
    return s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/[^\n]*/g, '$1');
  }
  const files = fs.readdirSync(TRIAL_DIR).filter((f) => f.endsWith('.js')).map((f) => path.join(TRIAL_DIR, f));
  files.push(ROUTE_PATH);
  check('the scan covers config, contract, ledger, upstream and the route', files.length === 5, String(files.length));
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
  check('routes/trial.js reads the client IP exactly once',
    (route.match(/clientIp\(\s*req\s*\)/g) || []).length === 1);
  check('...inline, straight into the daily-salted hash',
    /hashIp\(\s*ipKeyGenerator\(\s*clientIp\(\s*req\s*\)\s*\)\s*,\s*db\s*\)/.test(route));
  check('...and never into an escaping local', !/\b(const|let|var)\s+\w*ip\w*\s*=\s*clientIp\(/i.test(route));
  check('routes/trial.js has no console call', !/console\.(log|warn|error|info)\s*\(/.test(route));
  check('the model a caller names is never read', !/parsed\.model\b/.test(route) && !/req\.body\.model\b/.test(route));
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
  check('...with the calls and the reasoning of the earlier steps passed on', show(seen.body.messages) === show(step.messages), show(seen.body.messages));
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
  await app.close();
  upstream.setMode({ text: undefined });
}

async function main() {
  console.log('--- trial-gateway-router ---');
  const upstream = await fake.startFakeUpstream({ mode: 'ok' });
  try {
    await gateSection(upstream);
    await chatSection(upstream);
    await speechSection(upstream);
    await micSection(upstream);
    await phoneSection(upstream);
    await allowanceSection(upstream);
    await ceilingSection(upstream);
    await networkSection(upstream);
    await failureSection(upstream);
    await cutSection(upstream);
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
