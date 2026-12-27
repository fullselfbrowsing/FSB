// The page recorder on a page that changes thousands of things at once.
//
// PhantomStream 0.3.0 encodes the whole batch again for every change in it, so
// one burst cost the square of its length: 3,000 attribute changes encoded
// 322 MiB and froze the page for most of a second, and YouTube's home page
// froze for minutes. scripts/patches/phantom-stream-0.3.0-replay.patch keeps a
// running count instead (its capture/index.js part). These checks count bytes and changes; nothing is timed.
//
// The browser checks need Chrome and are skipped without it.
// Run: node tests/page-recorder-burst.test.mjs (npm run build first when the kit or the patch changes).
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';

const require = createRequire(import.meta.url);
// Node 20 has no global WebSocket; reuse the mcp package's ws client there.
const WebSocketClient = globalThis.WebSocket ?? require('../mcp/node_modules/ws');
const esbuild = require('esbuild');
const { applyPatch, parsePatch } = require('diff');
const { ENTRIES } = require('../esbuild.config.js');

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const BUNDLE = join(ROOT, 'extension/dist/content/page-recorder-capture.js');
const PATCH = join(ROOT, 'scripts/patches/phantom-stream-0.3.0-replay.patch');
const chrome = [process.env.FSB_CHROME_BIN,
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome', '/usr/bin/chromium'].find((value) => value && existsSync(value));

// The kit as esbuild.config.js builds it, kept in memory. `stock` leaves the patch out.
async function buildKit(stock) {
  const { name, optional, ...options } = ENTRIES.find((entry) => entry.name === 'content-page-recorder');
  if (stock) delete options.plugins;
  const result = await esbuild.build({ ...options, absWorkingDir: ROOT, write: false, logLevel: 'silent' });
  return result.outputFiles[0].text;
}

let dir = null;
let browser = null;

async function launch() {
  const child = spawn(chrome, [
    '--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
    '--remote-debugging-port=0', `--user-data-dir=${join(dir, 'profile')}`, 'about:blank'
  ], { stdio: 'ignore' });
  let port;
  // Cold Chrome startup can exceed ten seconds on shared CI runners.
  const deadline = Date.now() + 30000;
  while (!port && Date.now() < deadline) {
    const portFile = join(dir, 'profile', 'DevToolsActivePort');
    if (existsSync(portFile)) port = Number(readFileSync(portFile, 'utf8').split('\n')[0]) || undefined;
    if (!port) await sleep(100);
  }
  assert.ok(port, 'Chrome debugging port did not open within 30 seconds');
  let target;
  for (let i = 0; i < 100 && !target; i++) {
    target = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find((page) => page.type === 'page');
    if (!target) await sleep(100);
  }
  const ws = new WebSocketClient(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve, { once: true });
    ws.addEventListener('error', reject, { once: true });
  });
  let nextId = 1;
  const waiting = new Map();
  ws.addEventListener('message', (event) => {
    const message = JSON.parse(event.data);
    const settle = waiting.get(message.id);
    if (!settle) return;
    waiting.delete(message.id);
    if (message.error) settle.reject(new Error(message.error.message));
    else settle.resolve(message.result);
  });
  const send = (method, params = {}) => new Promise((resolve, reject) => {
    const id = nextId++;
    waiting.set(id, { resolve, reject });
    ws.send(JSON.stringify({ id, method, params }));
  });
  const close = async () => {
    ws.close();
    const exited = new Promise((resolve) => child.once('exit', resolve));
    if (child.exitCode === null && child.signalCode === null) {
      child.kill('SIGTERM');
      await Promise.race([exited, sleep(5000)]);
    }
  };
  return { send, close };
}

async function evaluate(expression) {
  const result = await browser.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
  if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text);
  return result.result?.value;
}

// A page of plain rows that counts every byte the kit encodes.
async function open(name, scripts, rows) {
  const file = join(dir, name + '.html');
  writeFileSync(file, `<!doctype html><meta charset="utf-8"><title>${name}</title><body><main id="list"></main>
<script>
for (let i = 0; i < ${rows}; i++) { const row = document.createElement('div'); row.textContent = 'Row ' + i; list.append(row); }
window.encoded = 0;
const encode = TextEncoder.prototype.encode;
TextEncoder.prototype.encode = function (text) { const out = encode.call(this, text); window.encoded += out.byteLength; return out; };
window.posted = [];
const listeners = [];
window.deliver = (message) => listeners.forEach((listener) => listener(message));
const port = { postMessage(message) { posted.push(JSON.parse(JSON.stringify(message))); }, disconnect() {},
  onMessage: { addListener(listener) { listeners.push(listener); }, removeListener() {} }, onDisconnect: { addListener() {}, removeListener() {} } };
window.chrome = window.chrome || {};
Object.defineProperty(window.chrome, 'runtime', { configurable: true, value: { id: 'x', connect: () => port, sendMessage() {} } });
</script>
${scripts.map((script) => `<script src="${pathToFileURL(script)}"></script>`).join('\n')}`);
  await browser.send('Page.navigate', { url: pathToFileURL(file).href });
  for (let i = 0; i < 200; i++) {
    if (await evaluate(`document.title === ${JSON.stringify(name)} && document.readyState === 'complete' && !!window.FsbPageCaptureKit`).catch(() => false)) return;
    await sleep(50);
  }
  assert.fail(name + ' did not load');
}

before(async () => {
  if (!chrome) return;
  dir = mkdtempSync(join(tmpdir(), 'fsb-recorder-burst-'));
  browser = await launch();
});

after(async () => {
  await browser?.close();
  if (!dir) return;
  // Chrome's helpers can outlive the browser and write one more file while the folder is cleared. Node 20 does not
  // list a folder again when it retries, so each attempt here starts over; a leftover folder must not fail the run.
  for (let attempt = 1; attempt <= 10; attempt += 1) {
    try { rmSync(dir, { recursive: true, force: true, maxRetries: 2, retryDelay: 100 }); return; } catch (error) {
      if (attempt === 10) console.warn(`Left Chrome test folder ${dir}: ${error.code}`); else await sleep(500);
    }
  }
});

test('the patch applies to the installed kit, and the committed bundle is built with it', async () => {
  const patch = parsePatch(readFileSync(PATCH, 'utf8')).find((part) => part.oldFileName === 'capture/index.js');
  const source = join(ROOT, 'node_modules/@full-self-browsing/phantom-stream/src', patch.oldFileName);
  assert.notEqual(applyPatch(readFileSync(source, 'utf8'), patch), false,
    'the patch no longer matches: if the package now sizes its batches with a running count, drop the patch and its plugin');
  assert.ok(await buildKit(false) === readFileSync(BUNDLE, 'utf8'), 'extension/dist/content/page-recorder-capture.js is out of date: run npm run build');
});

test('a burst of 3,000 changes is recorded whole and encodes a few times its own size', { skip: !chrome }, async () => {
  await open('burst', [BUNDLE, join(ROOT, 'extension/content/page-recorder.js')], 3000);
  await evaluate(`deliver({ type: 'start', config: {} })`);
  const recorded = `posted.flatMap((m) => m.chunks || (m.chunk ? [m.chunk] : [])).flatMap((c) => c.events || [])`;
  for (let i = 0; i < 100 && !(await evaluate(`${recorded}.some((e) => e.type === 'ext:dom-snapshot')`)); i++) await sleep(50);
  const [encoded, changes, size] = await evaluate(`(async () => {
    window.encoded = 0; posted.length = 0;
    for (const row of list.children) row.setAttribute('data-state', 'playing');
    const changes = () => ${recorded}.filter((e) => e.type === 'ext:dom-mutations').flatMap((e) => e.payload.mutations).filter((m) => m.attr === 'data-state');
    // The last chunk waits for more events; the settle after each action sends it.
    for (let i = 0; i < 40 && changes().length < 3000; i++) { await new Promise((r) => setTimeout(r, 100)); deliver({ type: 'settle', actionId: 'a' + i }); }
    return [window.encoded, changes().length, JSON.stringify(changes()).length];
  })()`);
  assert.equal(changes, 3000, 'every change is recorded, once');
  assert.ok(encoded > 0 && encoded < size * 8, `${encoded} bytes encoded for ${size} bytes of changes`);
});

test('the patched kit cuts a burst into the same messages as the stock one', { skip: !chrome }, async () => {
  const limit = 4096;
  const messages = {};
  for (const kit of ['stock', 'patched']) {
    const file = join(dir, kit + '.js');
    writeFileSync(file, await buildKit(kit === 'stock'));
    await open(kit, [file], 400);
    messages[kit] = await evaluate(`(async () => {
      const sent = [];
      const quiet = { info() {}, warn() {}, error() {} };
      const capture = FsbPageCaptureKit.createCapture({ transport: { send(type, payload) { if (type === 'ext:dom-mutations') sent.push(JSON.parse(JSON.stringify(payload))); }, flush() {} }, logger: quiet, styleMode: 'cssom', messageLimitBytes: ${limit} });
      capture.start();
      // Changes of every size, some in characters of two to four bytes, one too large to send.
      [...list.children].forEach((row, i) => row.setAttribute('data-state', ['a', '\\u00e9', '\\u20ac', '\\u{1f33b}'][i % 4].repeat((i * 37) % 300)));
      list.children[200].setAttribute('data-state', 'x'.repeat(${limit * 2}));
      let seen = -1;
      for (let i = 0; i < 100 && (sent.length === 0 || seen !== sent.length); i++) { seen = sent.length; await new Promise((r) => setTimeout(r, 100)); }
      const bytes = (value) => new Blob([JSON.stringify(value)]).size;
      return sent.map((payload) => ({ bytes: bytes(payload), changes: payload.mutations.map((m) => [m.op, m.attr, m.val]) }));
    })()`);
  }
  assert.ok(messages.stock.length > 10, messages.stock.length + ' messages');
  assert.ok(messages.patched.every((message) => message.bytes <= limit), 'no message is over the limit');
  assert.deepEqual(messages.patched, messages.stock);
});
