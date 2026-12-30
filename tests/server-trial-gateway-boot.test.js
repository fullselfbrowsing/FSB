/**
 * The FSB free trial -- the real server.js boots with the route.
 *
 * Starts showcase/server/server.js as a child process with a minimal
 * environment and a temporary database:
 *   1. with the trial off (TRIAL_ENABLED=false and every TRIAL_* blanked, so a
 *      developer's showcase/server/.env cannot switch it on): /api/trial
 *      answers typed JSON refusals, never the site HTML or the generic error
 *      handler, and the trial tables exist;
 *   2. on, against the loopback fake in NODE_ENV=test: a chat answer streams
 *      through, a recording is transcribed, both are metered on one trial, the
 *      boot line names route and models only, and the output never carries the
 *      key, the trial ID, the prompt or the transcript. The health check
 *      answers, and the trial answers an extension's pages but no web page;
 *   3. in production with a loopback upstream: refused at boot with one line
 *      naming the variable, and the route answers not_configured;
 *   4. stopped with SIGINT, the signal Fly sends, in the middle of an answer:
 *      the caller gets all of it, the call is metered, the website answers
 *      meanwhile, the process exits 0. A request whose body is still coming
 *      keeps no server from stopping;
 *   5. killed in the middle of a call: the next start charges what the call
 *      held to its trial.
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
const WEB_ORIGIN = 'https://evil.example';
const EXTENSION_ORIGIN = 'chrome-extension://abcdefghijklmnopabcdefghijklmnop';
const PIECES = ['one ', 'two ', 'three ', 'four ', 'five '];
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
  // Four more since the trial got a daily ceiling, a daily count of new trials
  // for all networks, room for request bodies and a time for them to arrive.
  TRIAL_DAILY_USD_CAP: '',
  TRIAL_DAILY_NEW_IDS: '',
  TRIAL_MAX_INFLIGHT_BYTES: '',
  TRIAL_BODY_READ_TIMEOUT_MS: '',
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
  return {
    status: res.status, headers: res.headers, type: res.headers.get('content-type') || '', cache: res.headers.get('cache-control') || '', text, json,
  };
}

/** A connection that has sent `head` and may send more: a request still being written. */
function openSocket(port, head) {
  return new Promise((resolve, reject) => {
    const socket = net.connect({ host: '127.0.0.1', port });
    const got = [];
    socket.on('data', (chunk) => got.push(chunk));
    socket.on('error', () => {});
    socket.once('error', reject);
    socket.once('connect', () => {
      socket.write(head);
      resolve({ socket, text: () => Buffer.concat(got).toString('latin1') });
    });
  });
}

async function until(test, ms = 3000) {
  const end = Date.now() + ms;
  while (!test() && Date.now() < end) await sleep(20);
  return test();
}

function near(a, b) {
  return typeof a === 'number' && Math.abs(a - b) < 1e-9;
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
  const gone = new Promise((resolve) => {
    child.once('exit', (code, signal) => { exited = { code, signal }; resolve(exited); });
  });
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
  return { port, ready, stop, output: () => output, signal: (name) => child.kill(name), exited: () => gone };
}

function rows(dbPath, sql) {
  const db = new Database(dbPath, { readonly: true });
  try {
    return db.prepare(sql).all();
  } finally {
    db.close();
  }
}

/** Change the database file beside the running server. */
function change(dbPath, sql) {
  const db = new Database(dbPath);
  try {
    db.exec(sql);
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
    const alive = await request(off.port, 'GET', '/healthz');
    check('the health check answers whatever the trial is', alive.status === 200 && alive.text === '{"ok":true}' && /no-store/.test(alive.cache),
      alive.text.slice(0, 120));
    // One that never opened the file would go on saying that all is well.
    change(dbPath, 'ALTER TABLE trial_ids RENAME TO trial_ids_away');
    const blind = await request(off.port, 'GET', '/healthz');
    change(dbPath, 'ALTER TABLE trial_ids_away RENAME TO trial_ids');
    check('...and says so when it cannot read the database', blind.status === 503 && blind.text === '{"ok":false}', `${blind.status} ${blind.text.slice(0, 120)}`);
    const seeing = await request(off.port, 'GET', '/healthz');
    check('...until it can again', seeing.status === 200 && seeing.text === '{"ok":true}', `${seeing.status} ${seeing.text.slice(0, 120)}`);
    // The line of a request that a mounted router answered has the path below its mount.
    await until(() => /GET \/status 503/.test(off.output()));
    check('...and writes no request line, as every other request does',
      !/healthz/.test(off.output()) && /GET \/status 503/.test(off.output()), off.output().slice(-300));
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

    // Who may call. The site's routes answer any origin, as before; the trial
    // answers an extension's pages and callers that name no origin.
    const site = await request(on.port, 'GET', '/healthz', { headers: { Origin: WEB_ORIGIN } });
    check('the health check answers with the trial on', site.status === 200 && site.text === '{"ok":true}', site.text.slice(0, 120));
    check('a route of the site answers any origin, with credentials',
      site.headers.get('access-control-allow-origin') === WEB_ORIGIN && site.headers.get('access-control-allow-credentials') === 'true',
      String(site.headers.get('access-control-allow-origin')));
    const page = await request(on.port, 'GET', '/api/trial/status', { headers: Object.assign({ Origin: WEB_ORIGIN }, BEARER) });
    check('the trial refuses a web page', page.status === 400 && !!page.json && page.json.reason === 'invalid_request'
      && page.headers.get('access-control-allow-origin') === null, page.text.slice(0, 200));
    const pageChat = await chatPost(on.port, { Origin: WEB_ORIGIN });
    check('...before a call of its starts', pageChat.status === 400 && !!pageChat.json && pageChat.json.reason === 'invalid_request'
      && upstream.requests.length === 2, pageChat.text.slice(0, 200));
    const panel = await request(on.port, 'GET', '/api/trial/status', { headers: Object.assign({ Origin: EXTENSION_ORIGIN }, BEARER) });
    check('the trial answers an extension\'s page, without leave to send cookies', panel.status === 200 && panel.json.state === 'active'
      && panel.headers.get('access-control-allow-origin') === EXTENSION_ORIGIN
      && panel.headers.get('access-control-allow-credentials') === null, panel.text.slice(0, 200));
    await on.stop();
    const ids = rows(dbPath, 'SELECT * FROM trial_ids');
    check('the trial was metered in the database file',
      ids.length === 1 && ids[0].chat_requests === 1 && ids[0].speech_requests === 1 && ids[0].used_usd > 0, JSON.stringify(ids));
    const output = on.output();
    check('two attempt lines were logged', (output.match(/\[trial\] attempt \{/g) || []).length === 2, output.slice(-400));
    check('each refused origin left one line, with the kind of origin',
      (output.match(/\[trial\] origin refused kind=https\n/g) || []).length === 2, output.slice(-400));
    check('the health check wrote no request line', !/healthz/.test(output) && /GET \/status 200/.test(output), output.slice(-400));
    const secrets = [TEST_KEY, TRIAL_ID, 'BOOT-TRANSCRIPT-MARKER', 'BOOT-PROMPT-MARKER', '203.0.113.77', 'evil.example', EXTENSION_ORIGIN.slice(-20)];
    for (const secret of secrets) {
      check(`the server output never carries ${secret.slice(0, 14)}...`, !output.includes(secret));
    }
    for (const secret of secrets) {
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

    const ON = { NODE_ENV: 'test', TRIAL_ENABLED: 'true', TRIAL_API_KEY: TEST_KEY, TRIAL_UPSTREAM_BASE_URL: upstream.baseUrl };

    // A deploy stops the server. A call cut there was billed upstream all the
    // same, and its caller would have to ask, and pay, again.
    console.log('\n--- stopped in the middle of an answer ---');
    // The answer comes slowly until the stop has been looked at, so that the
    // stop cannot be over first on a busy machine, and quickly after that.
    upstream.setMode({ mode: 'ok', pieces: PIECES, pieceDelayMs: 1500 });
    const busy = await startServer(dbPath, ON);
    check('the server starts', busy.ready === true, busy.output().slice(-300));
    const usedBefore = rows(dbPath, 'SELECT used_usd FROM trial_ids')[0].used_usd;
    let asked = upstream.requests.length;
    const home = await request(busy.port, 'GET', '/');
    const running = chatPost(busy.port);
    await until(() => upstream.requests.length === asked + 1);
    busy.signal('SIGINT');
    await until(() => busy.output().includes('Shutting down'));
    // The same process is the website, which must not go away for as long as a
    // call of the trial takes. Every request here is a new connection.
    const unreachable = (fault) => ({ status: 0, text: String(fault && fault.message), json: null });
    const meanwhile = await request(busy.port, 'GET', '/').catch(unreachable);
    check('while it finishes the call the website still answers', meanwhile.status === home.status && meanwhile.text === home.text,
      `${home.status} before, ${meanwhile.status} now: ${meanwhile.text.slice(0, 200)}`);
    const sick = await request(busy.port, 'GET', '/healthz').catch(unreachable);
    check('...its health check says that it is stopping', sick.status === 503 && sick.text === '{"ok":false}', `${sick.status} ${sick.text.slice(0, 200)}`);
    const refusedNow = await chatPost(busy.port).catch(unreachable);
    check('...and the trial starts no new call', refusedNow.status === 503 && !!refusedNow.json && refusedNow.json.reason === 'busy'
      && upstream.requests.length === asked + 1, `${refusedNow.status} ${refusedNow.text.slice(0, 200)}`);
    upstream.setMode({ pieceDelayMs: 0 });
    const whole = await running;
    check('the answer in flight arrives whole',
      whole.status === 200 && PIECES.every((piece) => whole.text.includes(piece)) && whole.text.includes('data: [DONE]'), whole.text.slice(-200));
    const end = await Promise.race([busy.exited(), sleep(5000).then(() => null)]);
    check('...then the server exits by itself, with status 0', end !== null && end.code === 0 && end.signal === null, JSON.stringify(end));
    await busy.stop();
    let trial = rows(dbPath, 'SELECT * FROM trial_ids');
    check('...with the call metered and nothing left held',
      trial.length === 1 && trial[0].chat_requests === 2 && near(trial[0].used_usd, usedBefore + DEFAULT_USAGE.cost) && trial[0].held_usd === 0,
      JSON.stringify(trial));
    check('...and logged as a whole answer', /\[trial\] attempt \{[^\n]*"outcome":"ok"/.test(busy.output()), busy.output().slice(-300));

    // A request that has sent its head and no body yet has cost nothing, and a
    // caller that never sends the rest must not hold up a deploy.
    console.log('\n--- stopped while a request is still coming ---');
    const waiting = await startServer(dbPath, ON);
    check('the server starts', waiting.ready === true, waiting.output().slice(-300));
    const coming = await openSocket(waiting.port, 'POST /api/trial/v1/chat/completions HTTP/1.1\r\nHost: 127.0.0.1\r\n'
      + `Authorization: ${BEARER.Authorization}\r\nContent-Type: application/json\r\nContent-Length: 1000\r\nExpect: 100-continue\r\n\r\n`);
    // Node asks for the body as it hands the request to the route.
    check('(the request is being read)', await until(() => coming.text().includes('100 Continue')), coming.text().slice(0, 200));
    coming.socket.write('{');
    await sleep(100);
    waiting.signal('SIGINT');
    const prompt = await Promise.race([waiting.exited(), sleep(5000).then(() => null)]);
    check('the server does not wait for its body', prompt !== null && prompt.code === 0 && prompt.signal === null, JSON.stringify(prompt));
    coming.socket.destroy();
    await waiting.stop();
    check('...and nothing is held or charged for it', JSON.stringify(rows(dbPath, 'SELECT * FROM trial_ids')) === JSON.stringify(trial));

    // A server that is killed, or crashes, meters nothing. What its calls
    // might cost was held on their trials when they began.
    console.log('\n--- killed in the middle of a call ---');
    upstream.setMode({ mode: 'hang', pieces: undefined, pieceDelayMs: 0 });
    const doomed = await startServer(dbPath, ON);
    check('the server starts', doomed.ready === true, doomed.output().slice(-300));
    const usedThen = rows(dbPath, 'SELECT used_usd FROM trial_ids')[0].used_usd;
    asked = upstream.requests.length;
    const lost = chatPost(doomed.port).then(() => 'answered', () => 'dropped');
    await until(() => upstream.requests.length === asked + 1);
    doomed.signal('SIGKILL');
    const killed = await Promise.race([doomed.exited(), sleep(5000).then(() => null)]);
    check('(a server is killed with a call at the upstream)',
      upstream.requests.length === asked + 1 && killed !== null && killed.signal === 'SIGKILL' && (await lost) === 'dropped', JSON.stringify(killed));
    await doomed.stop();
    trial = rows(dbPath, 'SELECT * FROM trial_ids');
    check('what the call might cost is still held on its trial, in the database file',
      trial.length === 1 && trial[0].held_usd > 0 && near(trial[0].used_usd, usedThen), JSON.stringify(trial));
    const held = trial[0].held_usd;
    upstream.setMode({ mode: 'ok' });
    const next = await startServer(dbPath, ON);
    check('the next server starts', next.ready === true, next.output().slice(-300));
    trial = rows(dbPath, 'SELECT * FROM trial_ids');
    check('...and charges it to the trial', trial.length === 1 && near(trial[0].used_usd, usedThen + held) && trial[0].held_usd === 0, JSON.stringify(trial));
    check('...with one line that counts the trials', /\[trial\] holds of a stopped server charged trials=1\n/.test(next.output()), next.output().slice(-300));
    const shown = await request(next.port, 'GET', '/api/trial/status', { headers: BEARER });
    check('...which the status shows', shown.status === 200 && shown.json.usedUsd === Math.round((usedThen + held) * 1e6) / 1e6, shown.text.slice(0, 200));
    await next.stop();

    // A stop waits for the calls in flight. Told a second time, the server goes
    // at once, and leaves the call to the next start like a killed one does.
    console.log('\n--- told twice to stop ---');
    upstream.setMode({ mode: 'hang' });
    const twice = await startServer(dbPath, ON);
    check('the server starts', twice.ready === true, twice.output().slice(-300));
    const usedNow = rows(dbPath, 'SELECT used_usd FROM trial_ids')[0].used_usd;
    asked = upstream.requests.length;
    const cut = chatPost(twice.port).then(() => 'answered', () => 'dropped');
    await until(() => upstream.requests.length === asked + 1);
    twice.signal('SIGINT');
    await until(() => twice.output().includes('Shutting down'));
    const waited = await Promise.race([twice.exited(), sleep(400).then(() => null)]);
    check('told to stop, it waits for the call in flight', waited === null, JSON.stringify(waited));
    twice.signal('SIGTERM');
    const left = await Promise.race([twice.exited(), sleep(5000).then(() => null)]);
    check('told a second time, it goes at once, with status 0', left !== null && left.code === 0 && left.signal === null, JSON.stringify(left));
    check('...and its caller\'s call is cut', (await cut) === 'dropped');
    await twice.stop();
    trial = rows(dbPath, 'SELECT * FROM trial_ids');
    check('...with what the call might cost still held on its trial',
      trial.length === 1 && trial[0].held_usd > 0 && near(trial[0].used_usd, usedNow), JSON.stringify(trial));
    const heldThen = trial[0].held_usd;
    upstream.setMode({ mode: 'ok' });
    const after = await startServer(dbPath, ON);
    trial = rows(dbPath, 'SELECT * FROM trial_ids');
    check('...which the next server charges', after.ready === true && trial.length === 1 && near(trial[0].used_usd, usedNow + heldThen) && trial[0].held_usd === 0,
      JSON.stringify(trial));
    await after.stop();
    for (const server of [busy, doomed, next, twice, after]) {
      check('the output of that server never carries the key, the trial ID or the prompt',
        [TEST_KEY, TRIAL_ID, 'BOOT-PROMPT-MARKER'].every((secret) => !server.output().includes(secret)));
    }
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
