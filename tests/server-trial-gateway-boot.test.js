/**
 * The FSB free trial -- the real server.js boots with the route.
 *
 * Starts showcase/server/server.js as a child process with a minimal
 * environment and a temporary database, three times:
 *   1. with the trial off (TRIAL_ENABLED=false and every TRIAL_* blanked, so a
 *      developer's showcase/server/.env cannot switch it on): /api/trial
 *      answers typed JSON refusals, never the site HTML or the generic error
 *      handler, and the trial tables exist;
 *   2. on, against the loopback fake in NODE_ENV=test: a chat answer streams
 *      through, a recording is transcribed, both are metered on one trial, the
 *      boot line names route and models only, and the output never carries the
 *      key, the trial ID, the prompt or the transcript;
 *   3. in production with a loopback upstream: refused at boot with one line
 *      naming the variable, and the route answers not_configured.
 *
 * Needs showcase/server's better-sqlite3: run it on the Node that built it.
 *
 * Run: node tests/server-trial-gateway-boot.test.js
 */

'use strict';

const fs = require('fs');
const net = require('net');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');

const REPO_ROOT = path.join(__dirname, '..');
const SERVER_DIR = path.join(REPO_ROOT, 'showcase', 'server');
const SERVER_JS = path.join(SERVER_DIR, 'server.js');
const Database = require(require.resolve('better-sqlite3', { paths: [path.join(SERVER_DIR, 'node_modules')] }));
const { startFakeUpstream, makeWav, DEFAULT_USAGE, DEFAULT_SPEECH_COST } = require('./fixtures/trial-fake-upstream');

const TEST_KEY = 'sk-or-test-BOOT-SECRET-0123456789';
const TRIAL_ID = '5b0c7a1e-2d3f-4a5b-8c6d-7e8f9a0b1c2d';
const TRANSCRIPT = 'Open my calendar BOOT-TRANSCRIPT-MARKER';
const PROMPT = 'BOOT-PROMPT-MARKER find my flight';
const WAV = makeWav(1, 0x42);
const BLANK_TRIAL = {
  TRIAL_API_KEY: '',
  TRIAL_UPSTREAM_BASE_URL: '',
  TRIAL_CHAT_MODEL: '',
  TRIAL_SPEECH_MODEL: '',
  TRIAL_USD_PER_ID: '',
  TRIAL_DAYS: '',
  TRIAL_MONTHLY_USD_CAP: '',
  TRIAL_IP_DAILY_NEW_IDS: '',
  TRIAL_CHAT_REQUESTS_PER_MINUTE: '',
  TRIAL_SPEECH_REQUESTS_PER_MINUTE: '',
  TRIAL_MAX_CHAT_BYTES: '',
  TRIAL_MAX_AUDIO_BYTES: '',
  TRIAL_MAX_OUTPUT_TOKENS: '',
  TRIAL_MAX_CONTEXT_TOKENS: '',
  TRIAL_MAX_CONCURRENCY: '',
  TRIAL_MAX_PER_ID: '',
  TRIAL_CHAT_IDLE_TIMEOUT_MS: '',
  TRIAL_CHAT_MAX_MS: '',
  TRIAL_SPEECH_TIMEOUT_MS: '',
  TRIAL_INPUT_USD_PER_MTOK_CEILING: '',
  TRIAL_OUTPUT_USD_PER_MTOK_CEILING: '',
  TRIAL_USD_PER_AUDIO_SECOND_CEILING: '',
  JEV_ENABLED: 'false',
};

let passed = 0;
let failed = 0;
function check(label, cond, detail) {
  if (cond) { passed += 1; console.log(`  PASS: ${label}`); }
  else { failed += 1; console.log(`  FAIL: ${label}${detail === undefined ? '' : ` -- ${detail}`}`); }
}

function freePort() {
  return new Promise((resolve, reject) => {
    const probe = net.createServer();
    probe.once('error', reject);
    probe.listen(0, '127.0.0.1', () => {
      const { port } = probe.address();
      probe.close(() => resolve(port));
    });
  });
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function request(port, method, urlPath, { headers = {}, body } = {}) {
  const init = { method, headers: Object.assign({ Connection: 'close' }, headers) };
  if (body !== undefined) init.body = body;
  const res = await fetch(`http://127.0.0.1:${port}${urlPath}`, init);
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch (_e) { json = null; }
  return { status: res.status, type: res.headers.get('content-type') || '', cache: res.headers.get('cache-control') || '', text, json };
}

async function startServer(dbPath, extraEnv) {
  let last = null;
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    last = await startServerOnce(dbPath, extraEnv);
    if (last.ready) return last;
    await last.stop();
  }
  return last;
}

async function startServerOnce(dbPath, extraEnv) {
  const port = await freePort();
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'fsb-trial-boot-cwd-'));
  const env = Object.assign({ PATH: process.env.PATH || '', HOME: cwd, PORT: String(port), DB_PATH: dbPath },
    BLANK_TRIAL, extraEnv);
  const child = spawn(process.execPath, [SERVER_JS], { cwd, env, stdio: ['ignore', 'pipe', 'pipe'] });
  let output = '';
  child.stdout.on('data', (chunk) => { output += chunk; });
  child.stderr.on('data', (chunk) => { output += chunk; });
  let exited = null;
  child.once('exit', (code, signal) => { exited = { code, signal }; });
  let ready = false;
  for (let i = 0; i < 150 && !ready && exited === null; i += 1) {
    try {
      // Only this server answers typed JSON under /api/trial.
      const probe = await request(port, 'GET', '/api/trial/ready-probe');
      ready = probe.json !== null && probe.json.ok === false;
      if (!ready) break;
    } catch (_e) {
      await sleep(100);
    }
  }
  async function stop() {
    if (exited === null) {
      child.kill('SIGTERM');
      for (let i = 0; i < 50 && exited === null; i += 1) await sleep(50);
      if (exited === null) child.kill('SIGKILL');
    }
    try { fs.rmSync(cwd, { recursive: true, force: true }); } catch (_e) { /* best effort */ }
  }
  return { port, ready, stop, output: () => output };
}

function rows(dbPath, sql) {
  const db = new Database(dbPath, { readonly: true });
  try {
    return db.prepare(sql).all();
  } finally {
    db.close();
  }
}

const BEARER = { Authorization: `Bearer ${TRIAL_ID}` };

function chatPost(port, extraHeaders) {
  return request(port, 'POST', '/api/trial/v1/chat/completions', {
    headers: Object.assign({ 'Content-Type': 'application/json' }, BEARER, extraHeaders || {}),
    body: JSON.stringify({ model: 'anything/else', stream: true, messages: [{ role: 'user', content: PROMPT }] }),
  });
}

function audioPost(port, extraHeaders) {
  return request(port, 'POST', '/api/trial/v1/audio/transcriptions', {
    headers: Object.assign({ 'Content-Type': 'audio/wav' }, BEARER, extraHeaders || {}),
    body: WAV,
  });
}

async function main() {
  const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'fsb-trial-boot-'));
  const dbPath = path.join(workDir, 'trial.db');
  const upstream = await startFakeUpstream({ mode: 'ok', text: TRANSCRIPT });

  try {
    console.log('--- the trial off ---');
    const off = await startServer(dbPath, { NODE_ENV: 'test', TRIAL_ENABLED: 'false' });
    check('the server starts with the trial off', off.ready === true, off.output().slice(-300));
    const disabled = await chatPost(off.port);
    check('a chat request gets a 503', disabled.status === 503, disabled.status);
    check('the answer is JSON, never the site HTML', /application\/json/.test(disabled.type) && disabled.json !== null);
    check('the answer is the typed disabled refusal',
      !!disabled.json && disabled.json.ok === false && disabled.json.reason === 'disabled' && disabled.json.httpStatus === 503
      && !!disabled.json.error && disabled.json.error.code === 'disabled',
      disabled.text.slice(0, 200));
    check('the answer is not cacheable', /no-store/.test(disabled.cache));
    const json = await request(off.port, 'POST', '/api/trial/v1/chat/completions', {
      headers: Object.assign({ 'Content-Type': 'application/json' }, BEARER), body: '{not json',
    });
    check('a broken JSON body gets the same typed refusal (the global parser skips /api/trial)',
      json.status === 503 && !!json.json && json.json.reason === 'disabled', json.text.slice(0, 200));
    const upper = await request(off.port, 'POST', '/API/TRIAL/v1/chat/completions', {
      headers: Object.assign({ 'Content-Type': 'application/json' }, BEARER), body: '{not json',
    });
    check('a case variant of the path reaches the same route', upper.status === 503 && !!upper.json, upper.text.slice(0, 200));
    const audio = await audioPost(off.port);
    check('a recording is refused the same way', audio.status === 503 && !!audio.json && audio.json.reason === 'disabled');
    const state = await request(off.port, 'GET', '/api/trial/status');
    check('the status endpoint is disabled too', state.status === 503 && !!state.json && state.json.reason === 'disabled');
    const gone = await request(off.port, 'GET', '/api/stt/quota');
    check('the address of the free hour that never shipped is gone', gone.json === null || gone.json.secondsLeft === undefined, gone.text.slice(0, 120));
    const jev = await request(off.port, 'POST', '/api/jev/decide', { headers: { 'Content-Type': 'application/json' }, body: '{}' });
    check('the Jev route still answers on its own', jev.status === 503 && !!jev.json && jev.json.fallback === 'disabled');
    check('no generic server error line', !/Server error:/.test(off.output()), off.output().slice(-300));
    check('a disabled route logs no trial line', !/\[trial\]/.test(off.output()));
    check('nothing reached the upstream', upstream.requests.length === 0);
    await off.stop();
    const tables = rows(dbPath, "SELECT name FROM sqlite_master WHERE type = 'table'").map((r) => r.name);
    check('the trial tables exist', ['trial_ids', 'trial_monthly', 'trial_ip_new_ids'].every((t) => tables.includes(t)), tables.join(','));
    check('no table of the free hour is made', tables.every((t) => !t.startsWith('stt_')), tables.join(','));

    console.log('\n--- the trial on, loopback upstream ---');
    const on = await startServer(dbPath, {
      NODE_ENV: 'test', TRIAL_ENABLED: 'true', TRIAL_API_KEY: TEST_KEY, TRIAL_UPSTREAM_BASE_URL: upstream.baseUrl,
    });
    check('a second start on the same database is ready', on.ready === true, on.output().slice(-300));
    check('the boot line names route and models only',
      on.output().includes('[trial] free trial enabled route=loopback chat=deepseek/deepseek-v4.1-flash-1214 speech=openai/whisper-large-v3-turbo'),
      on.output().slice(-300));
    const fresh = await request(on.port, 'GET', '/api/trial/status', { headers: BEARER });
    check('before its first call a trial is new', fresh.status === 200 && fresh.json.state === 'new' && fresh.json.limitUsd === 1 && fresh.json.days === 30,
      fresh.text.slice(0, 200));
    const answer = await chatPost(on.port, { 'Fly-Client-IP': '203.0.113.77' });
    check('a chat answer streams through', answer.status === 200 && /text\/event-stream/.test(answer.type) && answer.text.includes('data: [DONE]'),
      answer.text.slice(0, 200));
    check('the upstream was asked for the trial model with the server key',
      upstream.requests.length === 1 && upstream.requests[0].body.model === 'deepseek/deepseek-v4.1-flash-1214'
      && upstream.requests[0].headers.authorization === `Bearer ${TEST_KEY}`);
    const ok = await audioPost(on.port, { 'Fly-Client-IP': '203.0.113.77' });
    check('a recording is transcribed', ok.status === 200 && !!ok.json && ok.json.text === TRANSCRIPT, ok.text.slice(0, 200));
    check('the upstream got the audio byte for byte', upstream.requests.length === 2 && upstream.requests[1].audio.equals(WAV));
    const used = await request(on.port, 'GET', '/api/trial/status', { headers: BEARER });
    const spent = Math.round((DEFAULT_USAGE.cost + DEFAULT_SPEECH_COST) * 1e6) / 1e6;
    check('the status shows a running trial and what both calls cost',
      used.status === 200 && used.json.state === 'active' && used.json.usedUsd === spent && typeof used.json.endsAt === 'string', used.text.slice(0, 300));
    await on.stop();
    const ids = rows(dbPath, 'SELECT * FROM trial_ids');
    check('the trial was metered in the database file',
      ids.length === 1 && ids[0].chat_requests === 1 && ids[0].speech_requests === 1 && ids[0].used_usd > 0, JSON.stringify(ids));
    const output = on.output();
    check('two attempt lines were logged', (output.match(/\[trial\] attempt \{/g) || []).length === 2, output.slice(-400));
    for (const secret of [TEST_KEY, TRIAL_ID, 'BOOT-TRANSCRIPT-MARKER', 'BOOT-PROMPT-MARKER', '203.0.113.77']) {
      check(`the server output never carries ${secret.slice(0, 14)}...`, !output.includes(secret));
    }
    for (const secret of [TEST_KEY, TRIAL_ID, 'BOOT-TRANSCRIPT-MARKER', 'BOOT-PROMPT-MARKER', '203.0.113.77']) {
      check(`the database file never carries ${secret.slice(0, 14)}...`, !fs.readFileSync(dbPath).includes(secret));
    }

    console.log('\n--- production refuses a loopback upstream ---');
    const prod = await startServer(dbPath, {
      NODE_ENV: 'production', TRIAL_ENABLED: 'true', TRIAL_API_KEY: TEST_KEY, TRIAL_UPSTREAM_BASE_URL: upstream.baseUrl,
    });
    check('the server still starts', prod.ready === true, prod.output().slice(-300));
    check('one config line names the variable',
      /\[trial\] config invalid: TRIAL_UPSTREAM_BASE_URL\n/.test(prod.output()), prod.output().slice(-300));
    check('the config line never carries the key or the URL',
      !prod.output().includes(TEST_KEY) && !prod.output().includes(upstream.baseUrl));
    const refused = await chatPost(prod.port);
    check('the route answers not_configured', refused.status === 503 && !!refused.json && refused.json.reason === 'not_configured');
    check('production never reached the loopback upstream', upstream.requests.length === 2);
    await prod.stop();
  } finally {
    await upstream.close();
    try { fs.rmSync(workDir, { recursive: true, force: true }); } catch (_e) { /* best effort */ }
  }

  console.log(`\n=== server-trial-gateway-boot results: ${passed} passed, ${failed} failed ===`);
  process.exit(failed > 0 ? 1 : 0);
}

main().catch((error) => {
  console.error('server-trial-gateway-boot crashed:', error && error.stack ? error.stack : error);
  process.exit(1);
});
