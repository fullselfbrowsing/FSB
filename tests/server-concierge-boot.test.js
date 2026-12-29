'use strict';

/**
 * The website assistant -- the real server.js boots with the route.
 *
 * Starts showcase/server/server.js as a child process with a minimal environment and a
 * temporary database: switched off, and on against a fake OpenRouter on loopback. The
 * index the assistant searches is part of the site's build, which npm test does not run,
 * so the second start is checked with whichever this checkout has: built or not.
 */

const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const test = require('node:test');

const root = path.resolve(__dirname, '..');
const INDEX = path.join(root, 'showcase/dist/showcase-angular/concierge-index.json');
const { CHAT_MODEL } = require('../showcase/server/src/trial/contract.js').CONTRACT;
const { wav } = require('../extension/utils/voice-transcribe.js');
const KEY = 'sk-or-test-CONCIERGE-SECRET-0123456789';
const BLANK = Object.fromEntries([
  'API_KEY', 'UPSTREAM_URL', 'MODEL', 'FALLBACK_MODEL', 'DAILY_USD_CAP', 'MONTHLY_USD_CAP', 'IP_PER_MINUTE', 'IP_PER_DAY',
  'MAX_CONCURRENCY', 'TIMEOUT_MS', 'MAX_USD_PER_MTOK_IN', 'MAX_USD_PER_MTOK_OUT', 'SPEECH_MODEL', 'CLIPS_PER_MINUTE', 'CLIPS_PER_DAY',
  'SPEECH_TIMEOUT_MS', 'MAX_USD_PER_CLIP',
].map((name) => [`CONCIERGE_${name}`, '']));

const freePort = () => new Promise((resolve, reject) => {
  const probe = net.createServer().once('error', reject);
  probe.listen(0, '127.0.0.1', () => {
    const { port } = probe.address();
    probe.close(() => resolve(port));
  });
});

async function boot(extra) {
  const port = await freePort();
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'fsb-concierge-boot-'));
  const child = spawn(process.execPath, [path.join(root, 'showcase/server/server.js')], {
    cwd,
    env: { PATH: process.env.PATH || '', HOME: cwd, PORT: String(port), DB_PATH: path.join(cwd, 'site.db'), NODE_ENV: 'test', JEV_ENABLED: 'false', TRIAL_ENABLED: 'false', ...BLANK, ...extra },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let output = '';
  for (const stream of [child.stdout, child.stderr]) stream.on('data', (chunk) => { output += chunk; });
  const exited = new Promise((resolve) => child.once('exit', resolve));
  const base = `http://127.0.0.1:${port}`;
  let up = false;
  for (let at = 0; at < 150 && !up && child.exitCode === null; at += 1) {
    up = await fetch(`${base}/api/concierge/status`).then((response) => response.ok, () => false);
    if (!up) await new Promise((resolve) => setTimeout(resolve, 100));
  }
  assert.ok(up, `the server did not start: ${output.slice(-400)}`);
  return {
    base,
    output: () => output,
    ask: (body, origin = base) => fetch(`${base}/api/concierge/ask`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', Origin: origin }, body,
    }),
    say: (body) => fetch(`${base}/api/concierge/speech`, { method: 'POST', headers: { 'Content-Type': 'audio/wav', Origin: base }, body }),
    async stop() {
      child.kill('SIGTERM');
      await Promise.race([exited, new Promise((resolve) => setTimeout(resolve, 3000)).then(() => child.kill('SIGKILL'))]);
      fs.rmSync(cwd, { recursive: true, force: true });
    },
  };
}

test('switched off, it refuses in JSON and the site hides the bar', async () => {
  const site = await boot({ CONCIERGE_ENABLED: 'false' });
  try {
    const status = await fetch(`${site.base}/api/concierge/status`);
    assert.deepEqual(await status.json(), { ok: true, available: false, voice: false });
    // The page may use a microphone, a frame on it may not, and nothing here needs a camera.
    assert.match(status.headers.get('permissions-policy'), /\bcamera=\(\), microphone=\(self\),/);
    // A broken body reaches this route's own parser, not the global one.
    const refused = await site.ask('{not json');
    assert.deepEqual([refused.status, (await refused.json()).reason], [503, 'disabled']);
    assert.doesNotMatch(site.output(), /\[concierge\]|Server error:/);
  } finally { await site.stop(); }
});

test('switched on, it answers from the built index, and stays off without one', async () => {
  const requests = [];
  const upstream = http.createServer((req, res) => {
    let body = '';
    req.on('data', (chunk) => { body += chunk; }).on('end', () => {
      if (req.url.endsWith('/audio/transcriptions')) {
        res.end(JSON.stringify({ text: 'PRIVATE-MARKER spoken', usage: { cost: 0.00011 } }));
        return;
      }
      requests.push({ ...JSON.parse(body), authorization: req.headers.authorization });
      res.writeHead(200, { 'Content-Type': 'text/event-stream' });
      res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: 'It is free.' } }] })}\n\n`);
      res.end(`data: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: 'stop' }], usage: { prompt_tokens: 9, completion_tokens: 4, cost: 0.00001 } })}\n\ndata: [DONE]\n\n`);
    });
  });
  await new Promise((resolve) => upstream.listen(0, '127.0.0.1', resolve));
  // The trial's key, with the trial itself off: the assistant runs on it.
  const site = await boot({ CONCIERGE_ENABLED: 'true', TRIAL_API_KEY: KEY, CONCIERGE_UPSTREAM_URL: `http://127.0.0.1:${upstream.address().port}/v1` });
  try {
    const answer = await site.ask(JSON.stringify({ question: 'PRIVATE-MARKER is it free', page: 'support' }));
    const heard = await site.say(wav(new Float32Array(1600)));
    if (fs.existsSync(INDEX)) {
      assert.deepEqual([heard.status, await heard.json()], [200, { text: 'PRIVATE-MARKER spoken' }]);
      assert.match(await answer.text(), /event: text\ndata: \{"text":"It is free\."\}\n\nevent: done\n/);
      assert.equal(requests.length, 1);
      assert.deepEqual([requests[0].model, requests[0].authorization], [CHAT_MODEL, `Bearer ${KEY}`]);
    } else {
      assert.deepEqual([answer.status, (await answer.json()).reason], [503, 'not_configured']);
      assert.match(site.output(), /\[concierge\] no knowledge index/);
    }
    const foreign = await site.ask('{"question":"x"}', 'https://evil.example');
    assert.equal(foreign.status, fs.existsSync(INDEX) ? 403 : 503);
    for (const secret of [KEY, 'PRIVATE-MARKER']) assert.ok(!site.output().includes(secret), secret);
  } finally {
    await site.stop();
    upstream.close();
  }
});
