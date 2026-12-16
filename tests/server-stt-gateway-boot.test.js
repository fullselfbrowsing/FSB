/**
 * Hosted voice transcription -- the real server.js boots with the route.
 *
 * Starts showcase/server/server.js as a child process with a minimal
 * environment and a temporary database, three times:
 *   1. with transcription off (STT_ENABLED=false and every STT_* blanked, so a
 *      developer's showcase/server/.env cannot switch it on): /api/stt answers
 *      typed JSON refusals, never the site HTML or the generic error handler,
 *      and the stt tables exist;
 *   2. on, against the loopback fake in NODE_ENV=test: a recording is
 *      transcribed and metered, the boot line names route and model only, and
 *      the output never carries the key, the voice ID or the transcript;
 *   3. in production with a loopback upstream: refused at boot with one line
 *      naming the variable, and the route answers not_configured.
 *
 * Needs showcase/server's better-sqlite3: run it on the Node that built it.
 *
 * Run: node tests/server-stt-gateway-boot.test.js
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
const { startFakeUpstream } = require('./fixtures/stt-fake-upstream');

const TEST_KEY = 'sk-or-test-BOOT-SECRET-0123456789';
const VOICE_ID = '5b0c7a1e-2d3f-4a5b-8c6d-7e8f9a0b1c2d';
const TRANSCRIPT = 'Open my calendar BOOT-TRANSCRIPT-MARKER';
const AUDIO = Buffer.concat([Buffer.from([0x1a, 0x45, 0xdf, 0xa3]), Buffer.alloc(2000, 0x42)]);
const BLANK_STT = {
  STT_API_KEY: '',
  STT_UPSTREAM_URL: '',
  STT_MODEL: '',
  STT_PROVIDER_ROUTING: '',
  STT_FREE_SECONDS_PER_MONTH: '',
  STT_MONTHLY_USD_CAP: '',
  STT_MAX_CLIP_BYTES: '',
  STT_MAX_CLIP_SECONDS: '',
  STT_MAX_CONCURRENCY: '',
  STT_UPSTREAM_TIMEOUT_MS: '',
  STT_IP_DAILY_NEW_IDS: '',
  STT_IP_REQUESTS_PER_MINUTE: '',
  STT_USD_PER_SECOND_CEILING: '',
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
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'fsb-stt-boot-cwd-'));
  const env = Object.assign({ PATH: process.env.PATH || '', HOME: cwd, PORT: String(port), DB_PATH: dbPath },
    BLANK_STT, extraEnv);
  const child = spawn(process.execPath, [SERVER_JS], { cwd, env, stdio: ['ignore', 'pipe', 'pipe'] });
  let output = '';
  child.stdout.on('data', (chunk) => { output += chunk; });
  child.stderr.on('data', (chunk) => { output += chunk; });
  let exited = null;
  child.once('exit', (code, signal) => { exited = { code, signal }; });
  let ready = false;
  for (let i = 0; i < 150 && !ready && exited === null; i += 1) {
    try {
      // Only this server answers typed JSON under /api/stt.
      const probe = await request(port, 'GET', '/api/stt/ready-probe');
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

function audioPost(port, extraHeaders) {
  return request(port, 'POST', '/api/stt/transcribe', {
    headers: Object.assign({ 'Content-Type': 'audio/webm', 'X-FSB-Voice-Id': VOICE_ID }, extraHeaders || {}),
    body: AUDIO,
  });
}

async function main() {
  const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'fsb-stt-boot-'));
  const dbPath = path.join(workDir, 'stt.db');
  const upstream = await startFakeUpstream({ mode: 'ok', text: TRANSCRIPT });

  try {
    console.log('--- transcription off ---');
    const off = await startServer(dbPath, { NODE_ENV: 'test', STT_ENABLED: 'false' });
    check('the server starts with transcription off', off.ready === true, off.output().slice(-300));
    const disabled = await audioPost(off.port);
    check('a recording gets a 503', disabled.status === 503, disabled.status);
    check('the answer is JSON, never the site HTML', /application\/json/.test(disabled.type) && disabled.json !== null);
    check('the answer is the typed disabled refusal',
      !!disabled.json && disabled.json.ok === false && disabled.json.reason === 'disabled' && disabled.json.httpStatus === 503,
      disabled.text.slice(0, 200));
    check('the answer is not cacheable', /no-store/.test(disabled.cache));
    const json = await request(off.port, 'POST', '/api/stt/transcribe', {
      headers: { 'Content-Type': 'application/json' }, body: '{not json',
    });
    check('a broken JSON body gets the same typed refusal (the global parser skips /api/stt)',
      json.status === 503 && !!json.json && json.json.reason === 'disabled', json.text.slice(0, 200));
    const upper = await request(off.port, 'POST', '/API/STT/transcribe', {
      headers: { 'Content-Type': 'application/json' }, body: '{not json',
    });
    check('a case variant of the path reaches the same route', upper.status === 503 && !!upper.json, upper.text.slice(0, 200));
    const quota = await request(off.port, 'GET', '/api/stt/quota');
    check('the quota endpoint is disabled too', quota.status === 503 && !!quota.json && quota.json.reason === 'disabled');
    const jev = await request(off.port, 'POST', '/api/jev/decide', { headers: { 'Content-Type': 'application/json' }, body: '{}' });
    check('the Jev route still answers on its own', jev.status === 503 && !!jev.json && jev.json.fallback === 'disabled');
    check('no generic server error line', !/Server error:/.test(off.output()), off.output().slice(-300));
    check('a disabled route logs no stt line', !/\[stt\]/.test(off.output()));
    check('nothing reached the upstream', upstream.requests.length === 0);
    await off.stop();
    const tables = rows(dbPath, "SELECT name FROM sqlite_master WHERE type = 'table'").map((r) => r.name);
    check('the stt tables exist', ['stt_usage', 'stt_monthly', 'stt_ip_new_ids'].every((t) => tables.includes(t)), tables.join(','));

    console.log('\n--- transcription on, loopback upstream ---');
    const on = await startServer(dbPath, {
      NODE_ENV: 'test', STT_ENABLED: 'true', STT_API_KEY: TEST_KEY, STT_UPSTREAM_URL: upstream.url,
    });
    check('a second start on the same database is ready', on.ready === true, on.output().slice(-300));
    check('the boot line names route and model only',
      on.output().includes('[stt] transcription enabled route=loopback model=openai/whisper-large-v3-turbo'));
    const ok = await audioPost(on.port, { 'Fly-Client-IP': '203.0.113.77' });
    check('a recording is transcribed', ok.status === 200 && !!ok.json && ok.json.ok === true && ok.json.text === TRANSCRIPT,
      ok.text.slice(0, 200));
    check('the upstream got the audio byte for byte', upstream.requests.length === 1 && upstream.requests[0].audio.equals(AUDIO));
    const left = await request(on.port, 'GET', '/api/stt/quota', { headers: { 'X-FSB-Voice-Id': VOICE_ID } });
    check('the quota endpoint shows the seconds left', left.status === 200 && left.json.secondsLeft === ok.json.secondsLeft);
    await on.stop();
    const usage = rows(dbPath, 'SELECT * FROM stt_usage');
    check('the seconds were metered in the database file', usage.length === 1 && usage[0].requests === 1, JSON.stringify(usage));
    const output = on.output();
    check('one attempt line was logged', (output.match(/\[stt\] attempt \{/g) || []).length === 1, output.slice(-400));
    for (const secret of [TEST_KEY, VOICE_ID, 'BOOT-TRANSCRIPT-MARKER', '203.0.113.77']) {
      check(`the server output never carries ${secret.slice(0, 14)}...`, !output.includes(secret));
    }

    console.log('\n--- production refuses a loopback upstream ---');
    const prod = await startServer(dbPath, {
      NODE_ENV: 'production', STT_ENABLED: 'true', STT_API_KEY: TEST_KEY, STT_UPSTREAM_URL: upstream.url,
    });
    check('the server still starts', prod.ready === true, prod.output().slice(-300));
    check('one config line names the variable',
      /\[stt\] config invalid: STT_UPSTREAM_URL\n/.test(prod.output()), prod.output().slice(-300));
    check('the config line never carries the key or the URL',
      !prod.output().includes(TEST_KEY) && !prod.output().includes(upstream.url));
    const refused = await audioPost(prod.port);
    check('the route answers not_configured', refused.status === 503 && !!refused.json && refused.json.reason === 'not_configured');
    check('production never reached the loopback upstream', upstream.requests.length === 1);
    await prod.stop();
  } finally {
    await upstream.close();
    try { fs.rmSync(workDir, { recursive: true, force: true }); } catch (_e) { /* best effort */ }
  }

  console.log(`\n=== server-stt-gateway-boot results: ${passed} passed, ${failed} failed ===`);
  process.exit(failed > 0 ? 1 : 0);
}

main().catch((error) => {
  console.error('server-stt-gateway-boot crashed:', error && error.stack ? error.stack : error);
  process.exit(1);
});
