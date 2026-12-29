#!/usr/bin/env node

// Runs autopilot tasks on the real extension in a throwaway Chrome profile,
// against free OpenRouter models through free-proxy.mjs. The extension has one
// loop, pi. To compare it with an older one, pass --extension-src of a tree that
// still has it (a `git archive`) and name it in --loops: `next` needs
// ai/agent-loop-next.js, `legacy` needs ai/agent-loop.js (a067da0a7 or earlier).
// Stage 2 and stage 3 of the harness rewrite use it
// (.planning/research/autopilot-harness/BASELINE-PROTOCOL.md).
//
// What it does for a batch:
// - copies extension/ to a temporary folder and, in the copy only, turns the
//   built-in AI on (CHROME_BUILT_IN_AI), points OpenRouter at the proxy and
//   sends telemetry nowhere;
// - starts Chrome with a temporary profile and loads the copy over CDP
//   (Extensions.loadUnpacked). The user's own Chrome is never touched;
// - stores the provider settings in that profile with a dummy key (the proxy
//   holds the real one) and sets fsbLoopEngine per run, which only an older
//   tree reads;
// - starts each task the way the bar on the page does (handleStartAutomation),
//   waits for the terminal message, then records it, every lifecycle message
//   for the session, the proxy's calls for the run, the session's log
//   entries, the end page's address, title and text, and a screenshot.
//
// Not part of `npm test`. The proxy must be running.
//
//   node scripts/autopilot-live/run.mjs --tasks scripts/autopilot-live/tasks.json \
//     --proxy-port 18777 --model nvidia/nemotron-3-ultra-550b-a55b:free \
//     --out .context/live/batch-1 [--loops pi] [--repeat 3] [--only id,id]
//     [--headful] [--max-iterations 30] [--detach-worker] [--extension-src <dir>] [--commit <sha>]
//     [--time-minutes 10] [--output-cap <tokens>] [--context-window <tokens>] [--allow-paid]
//     [--max-minutes 60]
//
// --allow-paid lets --model name a paid model; the proxy must have been
// started with the same model in its own --allow-paid. --time-minutes is the
// run's time limit (the timeLimit setting); the driver gives up on a run four
// minutes after it. --output-cap, in the copy only, sets the loops' first
// output cap and lets pi double it up to twice that. --context-window, in the
// copy only, sets the window pi's model table lists for --model, for a pinned
// provider that serves less than the table says.
//
// --max-minutes caps the whole batch: at that point the run in progress is
// stopped and recorded (batchCut), no further run starts, and Chrome closes.
// SIGTERM and SIGINT close Chrome and remove the temporary profile and
// extension copy before the driver exits; a Chrome that does not exit on
// SIGTERM within five seconds gets SIGKILL.
//
// --detach-worker (next loop only) leaves the worker without a debugger while
// each run goes on, since DevTools keeps a service worker alive, and notes
// whether Chrome stopped the worker mid-run.

import { spawn, spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { basename, dirname, extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as sleep } from 'node:timers/promises';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');

function arg(name, fallback) {
  const at = process.argv.indexOf('--' + name);
  return at > 0 && process.argv[at + 1] !== undefined ? process.argv[at + 1] : fallback;
}
const flag = (name) => process.argv.includes('--' + name);
const PI_HOST_BUNDLE = 'dist/offscreen/pi-host.js';

const CHROME = [process.env.FSB_CHROME_BIN,
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome', '/usr/bin/chromium'].find((value) => value && existsSync(value));

// ---- the extension copy ------------------------------------------------------

export function prepareExtension(targetDir, proxyPort, sourceDir = join(ROOT, 'extension'), { outputCap = 0, contextWindow = 0, model = '' } = {}) {
  cpSync(sourceDir, targetDir, { recursive: true });
  const patch = (file, from, to) => {
    const path = join(targetDir, file);
    const source = readFileSync(path, 'utf8');
    const count = source.split(from).length - 1;
    if (count === 0) throw new Error(`${file}: "${from}" not found; the live driver is out of date`);
    writeFileSync(path, source.split(from).join(to));
    return count;
  };
  // Chrome ships with the autopilot on; an older tree that ran MCP-only gets it turned on.
  if (!readFileSync(join(targetDir, 'utils/platform-adapter.js'), 'utf8').includes('var CHROME_BUILT_IN_AI = true;')) {
    patch('utils/platform-adapter.js', 'var CHROME_BUILT_IN_AI = false;', 'var CHROME_BUILT_IN_AI = true;');
  }
  const proxy = `http://127.0.0.1:${proxyPort}/api/v1`;
  patch('ai/model-discovery.js', 'https://openrouter.ai/api/v1', proxy);
  // Trees from before 2026-12-21 also called OpenRouter from these.
  for (const file of ['dist/offscreen/lattice-host.js', 'ai/universal-provider.js']) {
    if (readFileSync(join(targetDir, file), 'utf8').includes('https://openrouter.ai/api/v1')) patch(file, 'https://openrouter.ai/api/v1', proxy);
  }
  // The loop's provider calls, with pi-ai's OpenRouter model table, are bundled
  // here. Trees from before pi have no such file.
  if (existsSync(join(targetDir, PI_HOST_BUNDLE))) patch(PI_HOST_BUNDLE, 'https://openrouter.ai/api/v1', proxy);
  if (outputCap > 0) {
    patch('ai/loop-provider.js', 'outputCap: 4096,', `outputCap: ${outputCap},`);
    patch('ai/agent-loop-pi.js', 'outputCapMax: 16384,', `outputCapMax: ${outputCap * 2},`);
  }
  if (contextWindow > 0) {
    const path = join(targetDir, PI_HOST_BUNDLE);
    const source = readFileSync(path, 'utf8');
    const at = source.indexOf(`"${model}", name:`);
    const field = at < 0 ? -1 : source.indexOf('contextWindow: ', at);
    if (field < 0 || field - at > 1000) throw new Error(`${PI_HOST_BUNDLE}: no model table entry for ${model}`);
    const end = field + 'contextWindow: '.length;
    const digits = /^[0-9][0-9.e+]*/.exec(source.slice(end))[0];
    writeFileSync(path, source.slice(0, end) + contextWindow + source.slice(end + digits.length));
  }
  patch('utils/telemetry-collector.js', "'https://full-selfbrowsing.com/api/telemetry/events'", "'http://127.0.0.1:9/telemetry-off'");
  // The copy is not the shipped build, so its manifest says so.
  const manifestPath = join(targetDir, 'manifest.json');
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
  manifest.name = 'FSB live harness (test copy)';
  writeFileSync(manifestPath, JSON.stringify(manifest, null, 2));
  // A script-free extension page: the driver reads storage through it without
  // waking or holding the service worker (--detach-worker).
  writeFileSync(join(targetDir, 'live-probe.html'), '<!doctype html><title>probe</title>');
}

// ---- Chrome and CDP ----------------------------------------------------------

let nextId = 1;
function cdp(ws, method, params = {}, sessionId) {
  const id = nextId++;
  return new Promise((resolvePromise, reject) => {
    const onMessage = (event) => {
      const message = JSON.parse(event.data);
      if (message.id !== id) return;
      ws.removeEventListener('message', onMessage);
      if (message.error) reject(new Error(method + ': ' + message.error.message));
      else resolvePromise(message.result);
    };
    ws.addEventListener('message', onMessage);
    ws.send(JSON.stringify(sessionId ? { id, method, params, sessionId } : { id, method, params }));
  });
}

async function connect(url) {
  const ws = new WebSocket(url);
  await new Promise((ok, fail) => { ws.addEventListener('open', ok, { once: true }); ws.addEventListener('error', fail, { once: true }); });
  return ws;
}

async function evaluate(ws, expression, timeoutMs = 60000) {
  const result = await Promise.race([
    cdp(ws, 'Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }),
    sleep(timeoutMs).then(() => { throw new Error('evaluate timed out: ' + expression.slice(0, 80)); })
  ]);
  if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text);
  return result.result?.value;
}

export async function launchBrowser({ headful = false } = {}) {
  if (!CHROME) throw new Error('Chrome not found; set FSB_CHROME_BIN');
  const profile = mkdtempSync(join(tmpdir(), 'fsb-live-profile-'));
  const args = ['--no-first-run', '--no-default-browser-check', '--use-mock-keychain', '--disable-gpu',
    '--remote-debugging-port=0', '--enable-unsafe-extension-debugging', '--window-size=1280,900',
    `--user-data-dir=${profile}`, 'about:blank'];
  if (!headful) args.unshift('--headless=new');
  const child = spawn(CHROME, args, { stdio: ['ignore', 'ignore', 'pipe'] });
  let stderr = '';
  child.stderr.on('data', (chunk) => { stderr = (stderr + chunk).slice(-4096); });
  let port = null;
  for (let i = 0; i < 300 && !port; i++) {
    const file = join(profile, 'DevToolsActivePort');
    if (existsSync(file)) port = Number(readFileSync(file, 'utf8').split('\n')[0]) || null;
    if (!port) await sleep(100);
  }
  if (!port) throw new Error('Chrome did not open its debugging port: ' + stderr);
  const version = await (await fetch(`http://127.0.0.1:${port}/json/version`)).json();
  const browser = await connect(version.webSocketDebuggerUrl);
  const close = async () => {
    try { browser.close(); } catch (_error) { /* closing anyway */ }
    const exited = new Promise((r) => child.once('exit', r));
    const running = () => child.exitCode === null && child.signalCode === null;
    if (running()) child.kill('SIGTERM');
    await Promise.race([exited, sleep(5000)]);
    // Found live: a Chrome left behind by a stopped batch needed a forced kill.
    if (running()) { child.kill('SIGKILL'); await Promise.race([exited, sleep(5000)]); }
    for (let attempt = 0; attempt < 10; attempt++) {
      try { rmSync(profile, { recursive: true, force: true }); return; } catch (_error) { await sleep(500); }
    }
  };
  return { port, browser, close };
}

async function findTarget(port, predicate, tries = 100) {
  for (let i = 0; i < tries; i++) {
    const targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
    const found = targets.find(predicate);
    if (found) return found;
    await sleep(100);
  }
  return null;
}

export async function loadExtension(session, extensionDir) {
  const { id } = await cdp(session.browser, 'Extensions.loadUnpacked', { path: extensionDir });
  const worker = await findTarget(session.port, (t) => t.type === 'service_worker' && t.url.startsWith(`chrome-extension://${id}/`));
  if (!worker) throw new Error('the extension worker did not start');
  const ws = await connect(worker.webSocketDebuggerUrl);
  for (let i = 0; i < 100; i++) {
    if (await evaluate(ws, "typeof handleStartAutomation === 'function' && typeof activeSessions !== 'undefined'")) break;
    await sleep(100);
  }
  return { id, ws };
}

const isWorker = (ext) => (t) => t.type === 'service_worker' && t.url.startsWith(`chrome-extension://${ext.id}/`);

// Re-attaches to the worker. A worker that lost the capture installed below
// was restarted by Chrome, and is counted.
async function workerSocket(session, ext) {
  try {
    if (ext.ws && ext.ws.readyState === WebSocket.OPEN && await evaluate(ext.ws, '1', 5000) === 1) return ext.ws;
  } catch (_error) { /* reconnect below */ }
  let worker = await findTarget(session.port, isWorker(ext), 20);
  if (!worker && ext.page) {
    // A stopped worker starts again on the next event.
    await evaluate(ext.page, `chrome.runtime.sendMessage({ action: 'livePing' }).catch(() => null)`, 10000).catch(() => null);
    worker = await findTarget(session.port, isWorker(ext));
  }
  if (!worker) throw new Error('the extension worker is gone');
  ext.ws = await connect(worker.webSocketDebuggerUrl);
  if (!(await installCapture(ext.ws))) ext.restarts = (ext.restarts || 0) + 1;
  return ext.ws;
}

// The script-free extension page, for reading storage without the worker.
async function probePage(session, ext) {
  if (ext.page && ext.page.readyState === WebSocket.OPEN) return ext.page;
  const { targetId } = await cdp(session.browser, 'Target.createTarget', { url: `chrome-extension://${ext.id}/live-probe.html`, background: true });
  const target = await findTarget(session.port, (t) => t.id === targetId);
  if (!target) throw new Error('the probe page did not open');
  ext.page = await connect(target.webSocketDebuggerUrl);
  return ext.page;
}

// Records every lifecycle message the worker sends, by session. Answers
// whether the capture was already there (false on a fresh worker).
async function installCapture(ws) {
  return evaluate(ws, `(() => {
    if (globalThis.__live) return true;
    globalThis.__live = { messages: [] };
    const note = (source, message) => {
      try {
        if (!message || !message.action) return;
        globalThis.__live.messages.push({ at: Date.now(), source, action: message.action,
          sessionId: message.sessionId || null, outcome: message.outcome || null, reason: message.reason || null,
          partial: message.partial === true, result: typeof message.result === 'string' ? message.result.slice(0, 2000) : null,
          error: typeof message.error === 'string' ? message.error.slice(0, 500) : null });
      } catch (_error) { /* never break the worker */ }
    };
    const send = chrome.runtime.sendMessage.bind(chrome.runtime);
    chrome.runtime.sendMessage = (message, ...rest) => { note('runtime', message); return send(message, ...rest); };
    return false;
  })()`);
}

// Waits for a next-loop run with no debugger on the worker (an attached
// DevTools session keeps a service worker alive). The run's marker in session
// storage (fsb_run_<id>) is there while it runs and is removed at its end.
// Notes when the worker target comes and goes.
async function waitDetached(session, ext, sessionId, startedAt, deadline, record) {
  const page = await probePage(session, ext);
  try { ext.ws.close(); } catch (_error) { /* already closed */ }
  ext.ws = null;
  const key = 'fsb_run_' + sessionId;
  const seen = [];
  let marked = false;
  let downSince = null;
  while (Date.now() < deadline) {
    await sleep(2000);
    const marker = await evaluate(page, `chrome.storage.session.get(${JSON.stringify(key)}).then((r) => r[${JSON.stringify(key)}] || null)`).catch(() => 'unreadable');
    const up = !!(await findTarget(session.port, isWorker(ext), 1));
    if (!seen.length || seen[seen.length - 1].up !== up) seen.push({ atMs: Date.now() - startedAt, up });
    downSince = up ? null : (downSince || Date.now());
    if (marker && marker !== 'unreadable') marked = true;
    if (marked && !marker) break;
    if (!marked && Date.now() - startedAt > 90000) break;   // the run never wrote a marker
    if (marker && downSince && Date.now() - downSince > 60000) { record.workerDiedMidRun = true; break; }
  }
  record.workerSeen = seen;
}

// ---- local fixtures ----------------------------------------------------------

export function startFixtureServer() {
  const dir = join(ROOT, 'scripts/autopilot-live/fixtures');
  const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' };
  const server = createServer((req, res) => {
    const name = decodeURIComponent(new URL(req.url, 'http://x').pathname).replace(/^\/+/, '') || 'index.html';
    const path = join(dir, name);
    if (!path.startsWith(dir) || !existsSync(path)) { res.writeHead(404); res.end('not found'); return; }
    res.writeHead(200, { 'content-type': types[extname(path)] || 'application/octet-stream' });
    res.end(readFileSync(path));
  });
  return new Promise((ok) => server.listen(0, '127.0.0.1', () => ok({ server, port: server.address().port })));
}

// ---- one run -----------------------------------------------------------------

// The proxy tags each call with "<batch>/<run tag>", and a run counts only the
// calls made after it started, so a batch run again under the same name does
// not pick up the calls of the earlier one.
export function proxyTag(outDir, tag) { return basename(outDir) + '/' + tag; }

export function proxyCalls(logFile, runTag, startedAt) {
  if (!existsSync(logFile)) return [];
  const since = Date.parse(startedAt || 0) || 0;
  return readFileSync(logFile, 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line))
    .filter((entry) => entry.run === runTag && Date.parse(entry.at) >= since);
}

export async function runOne({ session, ext, task, loop, tag, proxyPort, proxyLog, fixtureBase, outDir, maxIterations, detach, timeMinutes = 10, batchEnd = Infinity }) {
  await fetch(`http://127.0.0.1:${proxyPort}/__run`, { method: 'POST', body: JSON.stringify({ tag: proxyTag(outDir, tag) }) });
  let ws = await workerSocket(session, ext);
  await evaluate(ws, `chrome.storage.local.set(${JSON.stringify({ fsbLoopEngine: loop, maxIterations })})`);
  const startUrl = task.startUrl.split('{fixtures}').join(fixtureBase);
  const taskText = task.task.split('{fixtures}').join(fixtureBase);
  const tabId = await evaluate(ws, `chrome.tabs.create({ url: ${JSON.stringify(startUrl)}, active: true }).then((tab) => tab.id)`);
  for (let i = 0; i < 150; i++) {
    const status = await evaluate(ws, `chrome.tabs.get(${tabId}).then((tab) => tab.status)`);
    if (status === 'complete') break;
    await sleep(200);
  }
  await sleep(1000);
  const startedAt = Date.now();
  const response = await evaluate(ws, `new Promise((resolve) => {
    handleStartAutomation({ action: 'startAutomation', task: ${JSON.stringify(taskText)}, tabId: ${tabId} },
      { url: chrome.runtime.getURL('ui/heads-up.html') }, resolve);
  })`, 30000);
  const sessionId = response && response.sessionId;
  const record = { tag, taskId: task.id, loop, task: taskText, startUrl, startedAt: new Date(startedAt).toISOString(), response, sessionId };
  if (!sessionId) {
    record.outcome = 'did not start';
  } else {
    const deadline = Math.min(startedAt + (timeMinutes + 4) * 60000, batchEnd);
    let terminal = null;
    if (detach) {
      await waitDetached(session, ext, sessionId, startedAt, deadline, record);
      record.detached = true;
    }
    while (Date.now() < deadline) {
      await sleep(2000);
      try {
        ws = await workerSocket(session, ext);
        const messages = await evaluate(ws, `(globalThis.__live ? globalThis.__live.messages : []).filter((m) => m.sessionId === ${JSON.stringify(sessionId)})`);
        terminal = messages.find((m) => m.action === 'automationComplete' || m.action === 'automationError');
        if (terminal) break;
      } catch (error) {
        record.workerErrors = (record.workerErrors || 0) + 1;
      }
    }
    record.wallMs = Date.now() - startedAt;
    // Wait a little for any second terminal message.
    await sleep(5000);
    ws = await workerSocket(session, ext);
    record.messages = await evaluate(ws, `(globalThis.__live ? globalThis.__live.messages : []).filter((m) => m.sessionId === ${JSON.stringify(sessionId)})`);
    record.terminals = record.messages.filter((m) => m.action === 'automationComplete' || m.action === 'automationError');
    record.terminal = record.terminals[0] || null;
    record.timedOut = !terminal;
    if (!terminal && Date.now() >= batchEnd) record.batchCut = true;
    if (!terminal) {
      await evaluate(ws, `typeof handleStopAutomation === 'function' ? new Promise((r) => handleStopAutomation({ sessionId: ${JSON.stringify(sessionId)} }, {}, r)) : null`).catch(() => null);
    }
    record.log = await evaluate(ws, `(typeof automationLogger !== 'undefined' && automationLogger.getSessionLogs
      ? automationLogger.getSessionLogs(${JSON.stringify(sessionId)}) : []).map((entry) => ({ level: entry.level, message: entry.message,
        data: entry.data && JSON.stringify(entry.data).slice(0, 400) }))`).catch(() => []);
  }
  record.workerRestarts = ext.restarts || 0;
  // The end page: address, title, text, fixture state, screenshot.
  try {
    const tab = await evaluate(ws, `chrome.tabs.get(${tabId}).then((t) => ({ url: t.url, title: t.title }))`);
    record.endUrl = tab.url;
    record.endTitle = tab.title;
    const [page] = await evaluate(ws, `chrome.scripting.executeScript({ target: { tabId: ${tabId} }, world: 'MAIN',
      func: () => ({ text: (document.body ? document.body.innerText : '').slice(0, 20000),
        state: typeof window.__fixtureState === 'function' ? window.__fixtureState() : null }) }).then((r) => r.map((x) => x.result))`);
    record.endText = page && page.text;
    record.fixtureState = page && page.state;
    const shot = await evaluate(ws, `chrome.tabs.update(${tabId}, { active: true }).then(() => chrome.tabs.captureVisibleTab(undefined, { format: 'png' }))`);
    if (typeof shot === 'string') {
      writeFileSync(join(outDir, `${tag}.png`), Buffer.from(shot.split(',')[1], 'base64'));
      record.screenshot = `${tag}.png`;
    }
  } catch (error) {
    record.endError = error.message;
  }
  // Every tab the run opened goes, so the next run starts clean.
  await evaluate(ws, `chrome.tabs.query({}).then((tabs) => Promise.all(tabs.filter((t) => !t.url.startsWith('about:blank')).map((t) => chrome.tabs.remove(t.id).catch(() => null))))`).catch(() => null);
  await sleep(1500);
  record.calls = proxyCalls(proxyLog, proxyTag(outDir, tag), record.startedAt);
  record.modelCalls = record.calls.filter((c) => !c.blocked).length;
  record.inputTokens = record.calls.reduce((sum, c) => sum + (c.usage?.prompt_tokens || 0), 0);
  record.outputTokens = record.calls.reduce((sum, c) => sum + (c.usage?.completion_tokens || 0), 0);
  record.cost = record.calls.reduce((sum, c) => sum + (c.usage?.cost || 0), 0);
  writeFileSync(join(outDir, `${tag}.json`), JSON.stringify(record, null, 1));
  return record;
}

// ---- a batch -----------------------------------------------------------------

// Waits for the next UTC day when the free budget cannot cover a whole run, so
// no run is cut short by the proxy's daily cap.
async function waitForBudget(proxyPort, need) {
  for (;;) {
    const status = await (await fetch(`http://127.0.0.1:${proxyPort}/__status`)).json();
    if (status.dailyCap - status.today >= need) return status;
    const now = new Date();
    const reset = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1, 0, 5);
    console.log(`free budget low (${status.today}/${status.dailyCap}); waiting until ${new Date(reset).toISOString()}`);
    await sleep(Math.min(reset - Date.now(), 30 * 60000));
  }
}

function shuffle(list, seed) {
  let state = seed >>> 0;
  const random = () => { state = (state * 1664525 + 1013904223) >>> 0; return state / 2 ** 32; };
  for (let i = list.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [list[i], list[j]] = [list[j], list[i]];
  }
  return list;
}

async function main() {
  const tasks = JSON.parse(readFileSync(resolve(arg('tasks', 'scripts/autopilot-live/tasks.json')), 'utf8')).tasks;
  const only = arg('only', '') ? arg('only', '').split(',') : null;
  const loops = arg('loops', 'pi').split(',');
  const repeat = Number(arg('repeat', 1));
  const model = arg('model', 'nvidia/nemotron-3-ultra-550b-a55b:free');
  const paid = flag('allow-paid');
  if (!paid && !model.endsWith(':free')) throw new Error('only free models (":free") may be used without --allow-paid');
  const timeMinutes = Number(arg('time-minutes', 10));
  const maxMinutes = Number(arg('max-minutes', 0));
  const batchEnd = maxMinutes > 0 ? Date.now() + maxMinutes * 60000 : Infinity;
  const outputCap = Number(arg('output-cap', 0));
  const contextWindow = Number(arg('context-window', 0));
  const proxyPort = Number(arg('proxy-port', 18777));
  const proxyLog = resolve(arg('proxy-log', '.context/live/proxy/calls.jsonl'));
  const outDir = resolve(arg('out', '.context/live/batch'));
  const maxIterations = Number(arg('max-iterations', 30));
  const detach = flag('detach-worker');
  if (detach && loops.some((loop) => loop !== 'next')) throw new Error('--detach-worker reads the next loop\'s run marker; use --loops next');
  // --extension-src loads a pinned copy (for example a `git archive` of the batch's
  // commit), so the working tree can change while a long batch runs.
  const extensionSrc = resolve(arg('extension-src', join(ROOT, 'extension')));
  if (loops.includes('legacy') && !existsSync(join(extensionSrc, 'ai/agent-loop.js'))) {
    throw new Error(`${extensionSrc} has no old loop (ai/agent-loop.js); pass --extension-src of a tree from a067da0a7 or earlier`);
  }
  if (loops.includes('next') && !existsSync(join(extensionSrc, 'ai/agent-loop-next.js'))) {
    throw new Error(`${extensionSrc} has no next loop (ai/agent-loop-next.js); pass --extension-src of a tree from 56fb906a9 or earlier`);
  }
  if (loops.includes('pi') && !existsSync(join(extensionSrc, PI_HOST_BUNDLE))) {
    throw new Error(`${extensionSrc} has no pi loop (${PI_HOST_BUNDLE}); pass --extension-src of a tree that has it`);
  }
  mkdirSync(outDir, { recursive: true });
  const status = await (await fetch(`http://127.0.0.1:${proxyPort}/__status`)).json();
  console.log('proxy', JSON.stringify(status));
  if (paid && !(status.paidModels || []).includes(model)) throw new Error(`the proxy does not allow ${model}; start it with --allow-paid ${model}`);
  const metaPath = join(outDir, 'batch.json');
  if (!existsSync(metaPath)) {
    const head = spawnSync('git', ['rev-parse', 'HEAD'], { cwd: ROOT, encoding: 'utf8' }).stdout.trim();
    writeFileSync(metaPath, JSON.stringify({ commit: arg('commit', head), extensionSrc, model, provider: 'openrouter', maxIterations,
      timeLimitMs: timeMinutes * 60000, maxMinutes: maxMinutes || null, outputCap: outputCap || null, contextWindow: contextWindow || null, paid,
      providerOrder: status.providerOrder || [], maxUsd: status.maxUsd ?? null, loops, repeat, seed: Number(arg('seed', 20261211)), chrome: CHROME, startedAt: new Date().toISOString() }, null, 1));
  }

  const plan = [];
  for (const task of tasks.filter((t) => !only || only.includes(t.id))) {
    for (let r = 1; r <= repeat; r++) for (const loop of loops) plan.push({ task, loop, tag: `${task.id}.${loop}.${r}` });
  }
  shuffle(plan, Number(arg('seed', 20261211)));
  const pending = plan.filter((p) => !existsSync(join(outDir, `${p.tag}.json`)));
  console.log(`${plan.length} runs planned, ${pending.length} to do`);

  const fixtures = await startFixtureServer();
  const extensionDir = mkdtempSync(join(tmpdir(), 'fsb-live-ext-'));
  let session = null;
  let ext = null;
  // A stopped or capped batch leaves no Chrome and no temporary folder behind.
  let closing = null;
  const closeAll = () => closing || (closing = (async () => {
    if (session) await session.close().catch(() => null);
    fixtures.server.close();
    rmSync(extensionDir, { recursive: true, force: true });
  })());
  for (const [signal, code] of [['SIGTERM', 143], ['SIGINT', 130]]) {
    process.once(signal, () => { console.log(`${signal}: closing Chrome and removing the temporary folders`); closeAll().finally(() => process.exit(code)); });
  }
  if (batchEnd !== Infinity) {
    // A last resort, should a run hang past the cap: the loop below stops it at the cap itself.
    setTimeout(() => { console.log('batch cap passed by two minutes: closing'); closeAll().finally(() => process.exit(1)); }, batchEnd - Date.now() + 120000).unref();
  }
  prepareExtension(extensionDir, proxyPort, extensionSrc, { outputCap, contextWindow, model });
  const boot = async () => {
    session = await launchBrowser({ headful: flag('headful') });
    ext = await loadExtension(session, extensionDir);
    await evaluate(ext.ws, `chrome.storage.local.set(${JSON.stringify({
      modelProvider: 'openrouter', modelName: model, openrouterApiKey: 'sk-or-v1-held-by-free-proxy',
      fsbTelemetryOptOut: true, maxIterations, timeLimit: timeMinutes
    })})`);
    await installCapture(ext.ws);
  };
  await boot();
  try {
    for (const [index, item] of pending.entries()) {
      if (Date.now() >= batchEnd) { console.log(`batch cap of ${maxMinutes} minutes reached; ${pending.length - index} runs not started`); break; }
      if (!paid) await waitForBudget(proxyPort, maxIterations + 10);
      let record;
      try {
        record = await runOne({ session, ext, task: item.task, loop: item.loop, tag: item.tag, proxyPort, proxyLog,
          fixtureBase: `http://127.0.0.1:${fixtures.port}`, outDir, maxIterations, detach, timeMinutes, batchEnd });
      } catch (error) {
        console.log(`[${index + 1}/${pending.length}] ${item.tag} driver error: ${error.message}`);
        await session.close().catch(() => null);
        await boot();
        continue;
      }
      const t = record.terminal;
      console.log(`[${index + 1}/${pending.length}] ${item.tag} ${t ? (t.outcome || t.action) + (t.partial ? '/partial' : '') : record.outcome || 'no terminal'} `
        + `calls=${record.modelCalls} in=${record.inputTokens} ${Math.round((record.wallMs || 0) / 1000)}s terminals=${(record.terminals || []).length}`
        + (paid ? ` cost=${record.cost.toFixed(4)}` : '')
        + (record.batchCut ? ' CUT at the batch cap' : '')
        + (record.detached ? ` worker=${JSON.stringify(record.workerSeen)} restarts=${record.workerRestarts}${record.workerDiedMidRun ? ' DIED' : ''}` : ''));
    }
  } finally {
    await closeAll();
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => { console.error(error); process.exit(1); });
}
