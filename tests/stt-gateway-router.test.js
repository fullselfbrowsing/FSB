/**
 * Hosted voice transcription -- the /api/stt router.
 *
 * Covers showcase/server/src/routes/stt.js in an in-process app built in the
 * production middleware order (trust proxy, CORS, the global JSON parser, the
 * router, a generic error handler that must never be reached), against the
 * loopback fake upstream:
 *   - every refusal in pipeline order, with the contract's status and keys;
 *   - a success forwards the audio byte for byte, meters the seconds and
 *     answers with the allowance left;
 *   - the monthly allowance, the monthly spend ceiling (also after a
 *     restart), new voice IDs per network per day, the per-IP rate, one
 *     request per voice ID, and the no-queue semaphore;
 *   - upstream failures meter nothing, and only a timeout accrues spend;
 *   - GET /quota with and without a voice ID;
 *   - no log line, table cell or response carries a voice ID, an IP, the key,
 *     audio or (outside the one success response) the transcript;
 *   - a static scan of src/stt and routes/stt.js.
 *
 * Needs showcase/server's better-sqlite3: run it on the Node that built it.
 *
 * Run: node tests/stt-gateway-router.test.js
 */

'use strict';

const fs = require('fs');
const http = require('http');
const path = require('path');
const { Readable } = require('stream');

const ROOT = path.join(__dirname, '..');
const SERVER = path.join(ROOT, 'showcase', 'server');
const SERVER_NM = path.join(SERVER, 'node_modules');
const STT_DIR = path.join(SERVER, 'src', 'stt');
const ROUTE_PATH = path.join(SERVER, 'src', 'routes', 'stt.js');

const Database = require(require.resolve('better-sqlite3', { paths: [SERVER_NM] }));
const express = require(require.resolve('express', { paths: [SERVER_NM] }));
const cors = require(require.resolve('cors', { paths: [SERVER_NM] }));
const { initializeDatabase } = require(path.join(SERVER, 'src', 'db', 'schema'));
const { createGlobalJsonParser } = require(path.join(SERVER, 'src', 'middleware', 'global-json-parser'));
const createSttRouter = require(ROUTE_PATH);
const { loadSttConfig } = require(path.join(STT_DIR, 'config.js'));
const { CONTRACT } = require(path.join(STT_DIR, 'contract.js'));
const ledger = require(path.join(STT_DIR, 'ledger.js'));
const fake = require('./fixtures/stt-fake-upstream');

let passed = 0;
let failed = 0;
function check(label, cond, detail) {
  if (cond) { passed += 1; console.log(`  PASS: ${label}`); }
  else { failed += 1; console.log(`  FAIL: ${label}${detail === undefined ? '' : ` -- ${detail}`}`); }
}
function show(value) {
  try { return JSON.stringify(value); } catch (_e) { return String(value); }
}

const KEY = 'sk-or-test-ROUTER-SECRET-77aa99bb';
const AUDIO = Buffer.concat([Buffer.from([0x1a, 0x45, 0xdf, 0xa3]), Buffer.alloc(4000, 0x7f), Buffer.from('opus-tail-MARKER')]);
const AUDIO_B64 = AUDIO.toString('base64');
const NOW = Date.UTC(2026, 11, 16, 12, 0, 0);
const IP_A = '203.0.113.10';
const IP_B = '198.51.100.20';
const IDS = [
  '3f2b8c1e-7a4d-4e2f-9b6a-1c2d3e4f5a6b',
  '9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d',
  '11111111-2222-4333-8444-555555555555',
  '66666666-7777-4888-9999-aaaaaaaaaaaa',
  'abcdefab-cdef-4abc-8def-abcdefabcdef',
];
const everything = { logs: [], bodies: [], dbs: [] };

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
  const clock = { now: NOW };
  const logs = [];
  const capture = {
    log: (line) => { logs.push(String(line)); everything.logs.push(String(line)); },
    warn: (line) => { logs.push(String(line)); everything.logs.push(String(line)); },
    error: (line) => { logs.push(String(line)); everything.logs.push(String(line)); },
  };
  const config = loadSttConfig(Object.assign({
    STT_ENABLED: 'true',
    STT_API_KEY: KEY,
    STT_UPSTREAM_URL: upstream ? upstream.url : 'http://127.0.0.1:9/x',
    STT_UPSTREAM_TIMEOUT_MS: '5000',
  }, envExtra || {}), { log: null });
  const genericHits = [];
  const app = express();
  app.set('trust proxy', 1);
  app.use(cors({ origin: true, credentials: true }));
  app.use(createGlobalJsonParser());
  app.use('/api/stt', createSttRouter({
    db,
    config,
    fetchImpl: (...args) => globalThis.fetch(...args),
    now: () => clock.now,
    log: capture,
  }));
  app.use((err, req, res, _next) => {
    genericHits.push(req.path);
    res.status(500).json({ error: 'generic' });
  });
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}/api/stt`;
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
  everything.bodies.push(text);
  return { status: res.status, headers: res.headers, json, text };
}

function post(app, { id = IDS[0], type = 'audio/webm', body = AUDIO, ip = IP_A, headers = {}, pathName = '/transcribe' } = {}) {
  const h = Object.assign({}, headers);
  if (type !== null) h['Content-Type'] = type;
  if (id !== null) h[CONTRACT.VOICE_ID_HEADER] = id;
  if (ip !== null) h['Fly-Client-IP'] = ip;
  const init = { method: 'POST', headers: h, body };
  if (body instanceof Readable || (body && typeof body.getReader === 'function')) init.duplex = 'half';
  return send(app.base + pathName, init);
}

/** An upload that sends its headers and never its body. */
function postHeadersOnly(app, id) {
  return new Promise((resolve, reject) => {
    const headers = { 'Content-Type': 'audio/webm', 'Transfer-Encoding': 'chunked', 'Fly-Client-IP': IP_A, [CONTRACT.VOICE_ID_HEADER]: id };
    const req = http.request(app.base + '/transcribe', { method: 'POST', headers, timeout: 5000 }, (res) => {
      let text = '';
      res.on('data', (chunk) => { text += chunk; });
      res.on('end', () => {
        req.destroy();
        everything.bodies.push(text);
        resolve({ status: res.statusCode, json: JSON.parse(text), text });
      });
    });
    req.on('timeout', () => req.destroy(new Error('no answer before the body')));
    req.on('error', reject);
    req.flushHeaders();
  });
}

function getQuota(app, { id = null, ip = IP_A } = {}) {
  const h = { 'Fly-Client-IP': ip };
  if (id !== null) h[CONTRACT.VOICE_ID_HEADER] = id;
  return send(app.base + '/quota', { headers: h });
}

function isRefusal(r, reason) {
  return r.json !== null && r.json.ok === false && r.json.reason === reason
    && r.status === CONTRACT.HTTP_STATUS_BY_REASON[reason] && r.json.httpStatus === r.status
    && show(Object.keys(r.json)) === show(CONTRACT.REFUSAL_KEYS);
}

function noStore(r) {
  return r.headers.get('cache-control') === 'no-store';
}

// ---------------------------------------------------------------------------
async function gateSection(upstream) {
  console.log('\n--- config gate ---');
  const off = await makeApp(upstream, { STT_ENABLED: 'false' });
  const offPost = await post(off);
  check('disabled: POST is a 503 disabled refusal', isRefusal(offPost, 'disabled'), offPost.text);
  check('disabled: no-store', noStore(offPost));
  check('disabled: GET /quota is disabled', isRefusal(await getQuota(off), 'disabled'));
  check('disabled: an unknown path is a JSON 404', isRefusal(await send(off.base + '/nope'), 'not_found'));
  check('disabled: refusals are counted per month and reason',
    off.db.prepare("SELECT requests FROM stt_monthly WHERE outcome = 'disabled'").get().requests === 2);
  await off.close();
  const bad = await makeApp(upstream, { STT_API_KEY: 'bad key' });
  check('not configured: POST is a 503 not_configured refusal', isRefusal(await post(bad), 'not_configured'));
  await bad.close();
  check('the upstream saw none of it', upstream.requests.length === 0);

  console.log('\n--- voice ID and media checks ---');
  const app = await makeApp(upstream);
  check('a missing voice ID is invalid_request', isRefusal(await post(app, { id: null }), 'invalid_request'));
  check('a malformed voice ID is invalid_request', isRefusal(await post(app, { id: 'not-a-uuid' }), 'invalid_request'));
  check('a v1 UUID is invalid_request',
    isRefusal(await post(app, { id: '3f2b8c1e-7a4d-1e2f-9b6a-1c2d3e4f5a6b' }), 'invalid_request'));
  check('text/plain is unsupported_media_type', isRefusal(await post(app, { type: 'text/plain' }), 'unsupported_media_type'));
  check('no Content-Type is unsupported_media_type', isRefusal(await post(app, { type: null }), 'unsupported_media_type'));
  check('gzip is unsupported_media_type',
    isRefusal(await post(app, { headers: { 'Content-Encoding': 'gzip' } }), 'unsupported_media_type'));
  const json = await post(app, { type: 'application/json', body: '{"broken": ' });
  check('a JSON body is refused by the route, not the global parser',
    isRefusal(json, 'unsupported_media_type') && app.genericHits.length === 0, json.text);
  const upper = await send(app.base.replace('/api/stt', '/API/STT') + '/transcribe', {
    method: 'POST', headers: { 'Content-Type': 'application/json', [CONTRACT.VOICE_ID_HEADER]: IDS[0] }, body: '{bad',
  });
  check('an upper-case path with JSON reaches the route too', isRefusal(upper, 'unsupported_media_type') && app.genericHits.length === 0,
    upper.text);
  // Header checks run before the allowance steps: a refused request reserves
  // no voice ID, counts against no network and reads no body.
  check('header refusals reserve no voice ID and count no network',
    app.db.prepare('SELECT COUNT(*) AS n FROM stt_usage').get().n === 0
      && app.db.prepare('SELECT COUNT(*) AS n FROM stt_ip_new_ids').get().n === 0);
  check('an empty body is invalid_request', isRefusal(await post(app, { body: Buffer.alloc(0) }), 'invalid_request'));
  check('GET /transcribe is a 404', isRefusal(await send(app.base + '/transcribe'), 'not_found'));
  check('none of those reached the upstream', upstream.requests.length === 0);
  await app.close();

  console.log('\n--- size cap ---');
  const small = await makeApp(upstream, { STT_MAX_CLIP_BYTES: '16384' });
  const big = Buffer.alloc(20000, 1);
  check('a declared length over the cap is payload_too_large', isRefusal(await post(small, { body: big }), 'payload_too_large'));
  const chunked = await post(small, { body: Readable.from([big.subarray(0, 10000), big.subarray(10000)]) });
  check('a chunked body over the cap is payload_too_large', isRefusal(chunked, 'payload_too_large'), chunked.text);
  check('the cap never reaches the upstream or the generic handler',
    upstream.requests.length === 0 && small.genericHits.length === 0);
  await small.close();
}

async function successSection(upstream) {
  console.log('\n--- success ---');
  upstream.setMode({ mode: 'ok', text: 'Book a table SECRET-TRANSCRIPT', seconds: 4.2, cost: 0.0000126, delayMs: 0 });
  const app = await makeApp(upstream);
  const r = await post(app, { type: 'audio/webm;codecs=opus' });
  check('a recording is transcribed', r.status === 200 && r.json && r.json.ok === true, r.text);
  check('the answer has exactly the OK keys', r.json && show(Object.keys(r.json)) === show(CONTRACT.OK_KEYS));
  check('the transcript is passed on', r.json.text === 'Book a table SECRET-TRANSCRIPT');
  check('seconds used and left', r.json.secondsUsed === 4.2 && r.json.secondsLeft === 3595, show(r.json));
  check('the allowance, renewal and clip cap are reported',
    r.json.secondsPerMonth === 3600 && r.json.resetsAt === '2027-01-01T00:00:00.000Z' && r.json.maxClipSeconds === 120);
  check('no-store', noStore(r));
  const seen = upstream.requests[upstream.requests.length - 1];
  check('the upstream got the audio byte for byte', seen.audio && seen.audio.equals(AUDIO));
  check('the codecs parameter maps to webm', seen.body.input_audio.format === 'webm');
  check('the upstream got the server key, not anything from the client',
    seen.headers.authorization === 'Bearer ' + KEY && !Object.keys(seen.headers).some((h) => /voice|fly-client/i.test(h)));
  const key = ledger.voiceKeyFor(IDS[0]);
  const usage = app.db.prepare('SELECT voice_key, month, seconds, requests FROM stt_usage').all();
  check('usage is metered under the voice key',
    usage.length === 1 && usage[0].voice_key === key && usage[0].month === '2026-12'
      && Math.abs(usage[0].seconds - 4.2) < 1e-9 && usage[0].requests === 1, show(usage));
  const ok = app.db.prepare("SELECT * FROM stt_monthly WHERE outcome = 'ok'").get();
  check('the month counts the request, bytes and provider cost',
    ok.requests === 1 && ok.bytes === AUDIO.length && Math.abs(ok.cost_provider_usd - 0.0000126) < 1e-12, show(ok));
  check('one network count for the new voice ID', app.db.prepare('SELECT count FROM stt_ip_new_ids').get().count === 1);
  const attempts = app.logs.filter((l) => l.startsWith('[stt] attempt '));
  check('exactly one attempt line', attempts.length === 1 && app.logs.length === 1, show(app.logs));
  const line = JSON.parse(attempts[0].slice('[stt] attempt '.length));
  check('the attempt line is allowlisted', show(Object.keys(line)) === show(ledger.LOG_KEYS) && line.outcome === 'ok'
    && line.secondsSource === 'provider' && line.bytes === AUDIO.length, show(line));

  const again = await post(app, { type: 'audio/ogg' });
  check('a second recording adds up', again.json.secondsLeft === 3591 && upstream.requests[upstream.requests.length - 1].body.input_audio.format === 'ogg',
    show(again.json));

  console.log('\n--- quota endpoint ---');
  const anon = await getQuota(app);
  check('without a voice ID: the allowance with secondsLeft null',
    anon.status === 200 && show(Object.keys(anon.json)) === show(CONTRACT.QUOTA_KEYS) && anon.json.secondsLeft === null
      && anon.json.secondsPerMonth === 3600, anon.text);
  const mine = await getQuota(app, { id: IDS[0] });
  check('with a voice ID: the seconds left', mine.json.secondsLeft === 3591, mine.text);
  const fresh = await getQuota(app, { id: IDS[1] });
  check('a voice ID never seen has the full hour', fresh.json.secondsLeft === 3600);
  check('the quota endpoint writes nothing',
    app.db.prepare('SELECT COUNT(*) AS n FROM stt_usage').get().n === 1
      && app.db.prepare('SELECT count FROM stt_ip_new_ids').get().count === 1);
  check('a malformed voice ID on /quota is invalid_request', isRefusal(await getQuota(app, { id: 'nope' }), 'invalid_request'));

  console.log('\n--- estimates when the upstream reports nothing ---');
  upstream.setMode({ mode: 'ok-no-usage', text: 'hello' });
  const est = await post(app, { id: IDS[1] });
  const expected = AUDIO.length / CONTRACT.METER_BYTES_PER_SECOND;
  check('seconds are estimated from bytes', Math.abs(est.json.secondsUsed - Math.round(expected * 100) / 100) < 1e-9, show(est.json));
  const estRow = app.db.prepare("SELECT cost_estimate_usd FROM stt_monthly WHERE outcome = 'ok'").get();
  check('cost is estimated at the ceiling price', Math.abs(estRow.cost_estimate_usd - expected * 0.000011) < 1e-12, show(estRow));
  const estLine = JSON.parse(app.logs[app.logs.length - 1].slice('[stt] attempt '.length));
  check('the attempt line names both estimates', estLine.secondsSource === 'estimate' && estLine.costSource === 'estimate');
  await app.close();
}

async function allowanceSection(upstream) {
  console.log('\n--- monthly allowance ---');
  upstream.setMode({ mode: 'ok', text: 'x', seconds: 4.2, cost: 0.0000126, delayMs: 0 });
  const app = await makeApp(upstream, { STT_FREE_SECONDS_PER_MONTH: '10' });
  const lefts = [];
  for (let i = 0; i < 3; i += 1) lefts.push((await post(app)).json.secondsLeft);
  check('the allowance counts down and stops at 0', show(lefts) === show([5, 1, 0]), show(lefts));
  const before = upstream.requests.length;
  const out = await post(app);
  check('a used-up allowance is quota_exhausted', isRefusal(out, 'quota_exhausted'), out.text);
  check('quota_exhausted says when it renews', out.json.resetsAt === '2027-01-01T00:00:00.000Z');
  check('a used-up allowance never reaches the upstream', upstream.requests.length === before);
  check('the quota endpoint shows 0 left', (await getQuota(app, { id: IDS[0] })).json.secondsLeft === 0);
  check('another voice ID still works', (await post(app, { id: IDS[1] })).status === 200);
  app.clock.now = Date.UTC(2027, 0, 1, 0, 0, 1);
  const next = await post(app);
  check('the next month starts fresh', next.status === 200 && next.json.secondsLeft === 5, next.text);
  check('the renewal moves on', next.json.resetsAt === '2027-02-01T00:00:00.000Z');
  await app.close();
}

async function spendSection(upstream) {
  console.log('\n--- monthly spend ceiling ---');
  upstream.setMode({ mode: 'ok', text: 'x', seconds: 4.2, cost: 0.0000126, delayMs: 0 });
  const db = freshDb();
  // Room for two recordings: the first cost 0.0000126 and the second may cost
  // up to 0.0000111 (1.005 s by its bytes, at the ceiling price).
  const app = await makeApp(upstream, { STT_MONTHLY_USD_CAP: '0.000025' }, { db });
  check('first under the ceiling', (await post(app)).status === 200);
  check('second still under it', (await post(app, { id: IDS[1] })).status === 200);
  const before = upstream.requests.length;
  const capped = await post(app, { id: IDS[2] });
  check('past the ceiling everyone gets spend_cap_reached', isRefusal(capped, 'spend_cap_reached'), capped.text);
  check('spend_cap_reached says when it renews', capped.json.resetsAt === '2027-01-01T00:00:00.000Z');
  check('the ceiling never reaches the upstream', upstream.requests.length === before);
  check('the quota endpoint reports the ceiling too', isRefusal(await getQuota(app, { id: IDS[0] }), 'spend_cap_reached'));
  await app.close();
  const restarted = await makeApp(upstream, { STT_MONTHLY_USD_CAP: '0.000025' }, { db });
  check('after a restart the ceiling is reseeded from the ledger',
    isRefusal(await post(restarted, { id: IDS[3] }), 'spend_cap_reached'));
  await restarted.close();

  // Found in review: recordings side by side all passed the check, since each
  // was counted only once its answer was in.
  console.log('\n--- the ceiling with recordings side by side ---');
  const most = (AUDIO.length / CONTRACT.METER_BYTES_PER_SECOND) * 0.000011;
  const cap = String(most * 2.5);
  const sideBySide = (target) => Promise.all(IDS.map((id) => post(target, { id })));
  const count = (results, reason) => results.filter((r) => (reason ? isRefusal(r, reason) : r.status === 200)).length;
  upstream.setMode({ mode: 'ok', text: 'x', seconds: 1, cost: most, delayMs: 300 });
  const tight = await makeApp(upstream, { STT_MONTHLY_USD_CAP: cap, STT_IP_DAILY_NEW_IDS: '50', STT_IP_REQUESTS_PER_MINUTE: '100' });
  let seen = upstream.requests.length;
  const burst = await sideBySide(tight);
  check('five at once, with room for two: two run', count(burst) === 2 && upstream.requests.length === seen + 2, show(burst.map((r) => r.text)));
  check('the others are busy, not refused for the month: a hold may settle lower', count(burst, 'busy') === 3, show(burst.map((r) => r.text)));
  check('busy says when to try again', burst.filter((r) => r.status === 503).every((r) => r.json.retryAfterMs === 2000 && r.json.resetsAt === null));
  check('the ceiling holds', ledger.monthSpendUsd(tight.db, '2026-12') <= Number(cap), String(ledger.monthSpendUsd(tight.db, '2026-12')));
  upstream.setMode({ delayMs: 0 });
  seen = upstream.requests.length;
  const last = await post(tight, { id: IDS[0] });
  check('one that no longer fits is spend_cap_reached before the ceiling itself', isRefusal(last, 'spend_cap_reached') && upstream.requests.length === seen, last.text);
  await tight.close();

  // Every way out gives its hold back.
  const freed = await makeApp(upstream, { STT_MONTHLY_USD_CAP: cap, STT_IP_DAILY_NEW_IDS: '50', STT_IP_REQUESTS_PER_MINUTE: '100', STT_UPSTREAM_TIMEOUT_MS: '1000' });
  upstream.setMode({ mode: 'status', status: 500, errorBody: undefined });
  for (let i = 0; i < 4; i += 1) await post(freed, { id: IDS[i] });
  upstream.setMode({ mode: 'ok', text: 'x', seconds: 1, cost: most / 10, delayMs: 300 });
  check('failed attempts hold nothing', count(await sideBySide(freed)) === 2);
  upstream.setMode({ delayMs: 0 });
  check('a recording that cost less leaves its room to the next', (await post(freed, { id: IDS[2] })).status === 200);
  upstream.setMode({ mode: 'hang' });
  check('a timeout settles at the most it may have cost', isRefusal(await post(freed, { id: IDS[3] }), 'timeout')
    && Math.abs(ledger.monthSpendUsd(freed.db, '2026-12') - most * 1.3) < 1e-12, String(ledger.monthSpendUsd(freed.db, '2026-12') / most));
  upstream.setMode({ mode: 'ok', text: 'x', seconds: 1, cost: most, delayMs: 0 });
  check('and holds nothing after it', (await post(freed, { id: IDS[4] })).status === 200);
  await freed.close();

  console.log('\n--- upstream failures ---');
  const fail = await makeApp(upstream, {});
  const cases = [
    [{ mode: 'status', status: 500, errorBody: { error: { message: 'boom SECRET-UPSTREAM-ERROR' } } }, 'upstream_unavailable'],
    [{ mode: 'status', status: 401, errorBody: 'Unauthorized SECRET-UPSTREAM-ERROR' }, 'upstream_auth'],
    [{ mode: 'status', status: 403, errorBody: { error: { message: 'Key limit exceeded' } } }, 'spend_cap_reached'],
    [{ mode: 'status', status: 429, errorBody: { error: { message: 'slow down' } } }, 'upstream_rate_limited'],
    [{ mode: 'garbage' }, 'invalid_response'],
  ];
  for (const [mode, reason] of cases) {
    upstream.setMode(Object.assign({ errorBody: undefined }, mode));
    const r = await post(fail, { id: IDS[0] });
    check(`an upstream ${mode.status || mode.mode} becomes ${reason}`, isRefusal(r, reason), r.text);
  }
  check('failures meter no seconds', fail.db.prepare('SELECT COALESCE(SUM(seconds), 0) AS s FROM stt_usage').get().s === 0);
  check('refused attempts accrue no spend', ledger.monthSpendUsd(fail.db, '2026-12') === 0);
  check('each attempt logs one line', fail.logs.filter((l) => l.startsWith('[stt] attempt ')).length === cases.length);
  await fail.close();

  const slow = await makeApp(upstream, { STT_UPSTREAM_TIMEOUT_MS: '1000' });
  upstream.setMode({ mode: 'hang' });
  const timedOut = await post(slow);
  check('a hanging upstream is a 504 timeout', isRefusal(timedOut, 'timeout'), timedOut.text);
  const accrued = ledger.monthSpendUsd(slow.db, '2026-12');
  check('a timeout accrues the upper bound for its bytes',
    Math.abs(accrued - (AUDIO.length / CONTRACT.METER_BYTES_PER_SECOND) * 0.000011) < 1e-12, String(accrued));
  upstream.setMode({ mode: 'ok' });
  await slow.close();
}

async function networkSection(upstream) {
  console.log('\n--- new voice IDs per network ---');
  upstream.setMode({ mode: 'ok', text: 'x', seconds: 1, cost: 0.000003, delayMs: 0 });
  const app = await makeApp(upstream, { STT_IP_DAILY_NEW_IDS: '2' });
  check('first new ID from a network', (await post(app, { id: IDS[0] })).status === 200);
  check('second new ID from it', (await post(app, { id: IDS[1] })).status === 200);
  const third = await post(app, { id: IDS[2] });
  check('a third new ID the same day is new_id_limit', isRefusal(third, 'new_id_limit'), third.text);
  check('new_id_limit says when it renews', third.json.resetsAt === '2026-12-17T00:00:00.000Z');
  check('a known ID from that network still works', (await post(app, { id: IDS[0] })).status === 200);
  check('another network may bring the third ID', (await post(app, { id: IDS[2], ip: IP_B })).status === 200);
  check('no table holds a voice key next to an IP hash',
    app.db.prepare('PRAGMA table_info(stt_ip_new_ids)').all().every((c) => c.name !== 'voice_key'));
  await app.close();

  // Found in review: an upload that never got to the upstream used up a place,
  // so five empty ones kept every new install behind the same network out.
  console.log('\n--- a refused upload uses no place of its network ---');
  const places = (target) => target.db.prepare('SELECT COALESCE(SUM(count), 0) AS n FROM stt_ip_new_ids').get().n;
  const rows = (target) => target.db.prepare('SELECT COUNT(*) AS n FROM stt_usage').get().n;
  const strict = await makeApp(upstream, { STT_IP_DAILY_NEW_IDS: '1', STT_MAX_CLIP_BYTES: '16384', STT_MAX_CONCURRENCY: '1' });
  check('an empty body', isRefusal(await post(strict, { id: IDS[0], body: Buffer.alloc(0) }), 'invalid_request')
    && places(strict) === 0 && rows(strict) === 0);
  const over16k = Readable.from([Buffer.alloc(10000, 1), Buffer.alloc(10000, 1)]);
  check('a chunked body over the cap', isRefusal(await post(strict, { id: IDS[1], body: over16k }), 'payload_too_large')
    && places(strict) === 0 && rows(strict) === 0);
  upstream.setMode({ delayMs: 300 });
  const slot = await Promise.all([post(strict, { id: IDS[0], ip: IP_A }), post(strict, { id: IDS[1], ip: IP_B })]);
  check('one that finds every slot taken', show(slot.map((r) => r.status).sort()) === show([200, 503])
    && places(strict) === 1 && rows(strict) === 1, show(slot.map((r) => r.text)));
  upstream.setMode({ delayMs: 0 });
  await strict.close();
  const broke = await makeApp(upstream, { STT_MONTHLY_USD_CAP: '0.00001' });
  check('one that no longer fits under the ceiling', isRefusal(await post(broke, { id: IDS[0] }), 'spend_cap_reached')
    && places(broke) === 0 && rows(broke) === 0);
  await broke.close();
  const reads = await makeApp(upstream, { STT_IP_DAILY_NEW_IDS: '1' });
  await post(reads, { id: IDS[0] });
  const early = await postHeadersOnly(reads, IDS[1]);
  check('a network with no place left is refused while its body is still to come', isRefusal(early, 'new_id_limit')
    && places(reads) === 1, early.text);
  await reads.close();
  upstream.setMode({ delayMs: 200 });
  const rush = await makeApp(upstream, { STT_IP_DAILY_NEW_IDS: '2' });
  const before = upstream.requests.length;
  const rushed = await Promise.all(IDS.map((id) => post(rush, { id })));
  check('five new IDs at once still get only the two places', rushed.filter((r) => r.status === 200).length === 2
    && rushed.filter((r) => isRefusal(r, 'new_id_limit')).length === 3 && upstream.requests.length === before + 2
    && places(rush) === 2 && rows(rush) === 2, show(rushed.map((r) => r.text)));
  const winner = IDS[rushed.findIndex((r) => r.status === 200)];
  check('and one that has its place goes on', (await post(rush, { id: winner })).status === 200 && places(rush) === 2);
  upstream.setMode({ delayMs: 0 });
  await rush.close();

  console.log('\n--- per-IP request rate ---');
  const limited = await makeApp(upstream, { STT_IP_REQUESTS_PER_MINUTE: '3' });
  const statuses = [];
  for (let i = 0; i < 3; i += 1) statuses.push((await post(limited, { id: IDS[0] })).status);
  const over = await post(limited, { id: IDS[0] });
  check('three requests a minute pass', show(statuses) === show([200, 200, 200]), show(statuses));
  check('the fourth is rate_limited', isRefusal(over, 'rate_limited'), over.text);
  check('rate_limited suggests a retry time', over.json.retryAfterMs === 60000);
  check('quota checks share the bucket', isRefusal(await getQuota(limited, { id: IDS[0] }), 'rate_limited'));
  check('another IP has its own bucket', (await post(limited, { id: IDS[1], ip: IP_B })).status === 200);
  await limited.close();

  console.log('\n--- one request per voice ID, and the semaphore ---');
  upstream.setMode({ mode: 'ok', text: 'x', seconds: 1, cost: 0.000003, delayMs: 300 });
  const flight = await makeApp(upstream);
  const pair = await Promise.all([post(flight, { id: IDS[0] }), post(flight, { id: IDS[0] })]);
  const pairStatuses = pair.map((r) => r.status).sort();
  check('two parallel uploads from one voice ID: one runs, one is busy',
    show(pairStatuses) === show([200, 503]) && pair.some((r) => isRefusal(r, 'busy')), show(pair.map((r) => r.text)));
  check('busy suggests a short retry', pair.find((r) => r.status === 503).json.retryAfterMs === 2000);
  const after = await post(flight, { id: IDS[0] });
  check('the lock is released afterwards', after.status === 200);
  const both = await Promise.all([post(flight, { id: IDS[1] }), post(flight, { id: IDS[2] })]);
  check('different voice IDs run side by side', both.every((r) => r.status === 200));
  await flight.close();

  const single = await makeApp(upstream, { STT_MAX_CONCURRENCY: '1' });
  const raced = await Promise.all([post(single, { id: IDS[0] }), post(single, { id: IDS[1] })]);
  check('with one slot, a second voice ID is busy, not queued',
    show(raced.map((r) => r.status).sort()) === show([200, 503]), show(raced.map((r) => r.text)));
  check('the slot is released afterwards', (await post(single, { id: IDS[1] })).status === 200);
  await single.close();
  upstream.setMode({ delayMs: 0 });
}

async function faultSection(upstream) {
  console.log('\n--- ledger faults fail closed ---');
  const app = await makeApp(upstream);
  app.db.exec('DROP TABLE stt_usage');
  const before = upstream.requests.length;
  const r = await post(app);
  check('an unreadable allowance is a server_error, not a free pass', isRefusal(r, 'server_error'), r.text);
  check('nothing reached the upstream', upstream.requests.length === before);
  check('the generic error handler was never reached', app.genericHits.length === 0);
  check('no log line quotes the SQL error', app.logs.every((l) => !/no such table/i.test(l)), show(app.logs));
  await app.close();
}

function privacySection() {
  console.log('\n--- nothing leaks ---');
  const logs = everything.logs.join('\n');
  check('every log line is a fixed stt line',
    everything.logs.every((l) => /^\[stt\] (attempt \{.*\}|ledger write failed|spend seed failed)$/.test(l)), show(everything.logs.slice(0, 5)));
  const secrets = [KEY, AUDIO_B64.slice(0, 40), 'opus-tail-MARKER', 'SECRET-TRANSCRIPT', 'SECRET-UPSTREAM-ERROR', IP_A, IP_B, ...IDS];
  for (const secret of secrets) {
    check(`no log line carries ${secret.slice(0, 12)}...`, !logs.includes(secret));
  }
  const responses = everything.bodies.join('\n');
  for (const secret of [KEY, AUDIO_B64.slice(0, 40), 'SECRET-UPSTREAM-ERROR', IP_A, IP_B, ...IDS]) {
    check(`no response carries ${secret.slice(0, 12)}...`, !responses.includes(secret));
  }
  const cells = [];
  for (const db of everything.dbs) {
    try {
      for (const table of ['stt_usage', 'stt_monthly', 'stt_ip_new_ids']) {
        let rows = [];
        try { rows = db.prepare(`SELECT * FROM ${table}`).all(); } catch (_e) { rows = []; }
        for (const row of rows) cells.push(...Object.values(row).map(String));
      }
    } catch (_e) {
      // A closed database has nothing to check.
    }
  }
  const stored = cells.join('\n');
  check('the tables hold some rows to check', cells.length > 20, String(cells.length));
  for (const secret of [KEY, 'SECRET-TRANSCRIPT', 'opus-tail', IP_A, IP_B, ...IDS]) {
    check(`no table cell carries ${secret.slice(0, 12)}...`, !stored.includes(secret));
  }
}

function staticSection() {
  console.log('\n--- static checks ---');
  function stripComments(s) {
    return s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/[^\n]*/g, '$1');
  }
  const files = fs.readdirSync(STT_DIR).filter((f) => f.endsWith('.js')).map((f) => path.join(STT_DIR, f));
  files.push(ROUTE_PATH);
  check('the scan covers config, contract, ledger, upstream and the route', files.length >= 5, String(files.length));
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
  check('routes/stt.js reads the client IP exactly once',
    (route.match(/clientIp\(\s*req\s*\)/g) || []).length === 1);
  check('...inline, straight into the daily-salted hash',
    /hashIp\(\s*ipKeyGenerator\(\s*clientIp\(\s*req\s*\)\s*\)\s*,\s*db\s*\)/.test(route));
  check('...and never into an escaping local', !/\b(const|let|var)\s+\w*ip\w*\s*=\s*clientIp\(/i.test(route));
  check('routes/stt.js has no console call', !/console\.(log|warn|error|info)\s*\(/.test(route));
}

async function main() {
  console.log('--- stt-gateway-router ---');
  const upstream = await fake.startFakeUpstream({ mode: 'ok' });
  try {
    await gateSection(upstream);
    await successSection(upstream);
    await allowanceSection(upstream);
    await spendSection(upstream);
    await networkSection(upstream);
    await faultSection(upstream);
    privacySection();
    staticSection();
  } finally {
    await upstream.close();
  }
  console.log(`\n=== stt-gateway-router results: ${passed} passed, ${failed} failed ===`);
  process.exit(failed > 0 ? 1 : 0);
}

main().catch((error) => {
  console.error('stt-gateway-router crashed:', error && error.stack ? error.stack : error);
  process.exit(1);
});
