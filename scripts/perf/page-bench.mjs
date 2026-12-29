#!/usr/bin/env node
// Times change-reported actions and the read tools in headless Chrome, using
// one extension tree's real code: its dispatcher (ws/mcp-tool-dispatcher.js,
// loaded in Node, so wrapWithChangeReport and the page functions it injects
// run unmodified) and its content scripts (evaluated in the page, as
// tests/snapshot-refs.test.mjs does). Each injection is a CDP evaluate where
// the extension would use chrome.scripting.executeScript. It needs no
// connected FSB, so two builds can be compared without installing either.
//
// Not timed: the service worker's health check and send, the MCP server and
// bridge, the overlay. scripts/perf/mcp-bench.mjs times the whole path in a
// connected browser.
//
//   node scripts/perf/page-bench.mjs --label <name> [--tree <dir>] [--iterations 30] [--only <text>]
//   node scripts/perf/page-bench.mjs --label <name> --url <address> [--url <address>] [--tree <dir>]
//   node scripts/perf/page-bench.mjs --compare <results-dir> <results-dir>
//
// --tree is a directory holding an extension/ folder (default: this repo).
// For an older commit: git archive <sha> extension | tar -x -C <dir>
// --url (repeatable) reads live pages instead of the fixtures: it times
// read_page, read_page full, get_page_snapshot and get_dom_snapshot on each
// and records how many characters each answer holds. The page is loaded in the
// same throwaway headless profile, signed in to nothing. Live pages change, so
// run the two trees one right after the other before comparing them.
// Results go to .context/perf/page-<label>/ (results.json, and the read
// tools' text for each page, which --compare diffs).
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';

const require = createRequire(import.meta.url);
const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const fixtureRoot = path.join(repoRoot, 'tests', 'fixtures', 'perf');

function parseArgs(argv) {
  const options = { iterations: 30, tree: repoRoot, urls: [] };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    const next = () => {
      if (i + 1 >= argv.length) throw new Error(`${arg} needs a value`);
      return argv[++i];
    };
    if (arg === '--label') options.label = next();
    else if (arg === '--tree') options.tree = path.resolve(next());
    else if (arg === '--iterations') options.iterations = Number(next());
    else if (arg === '--only') options.only = next();
    else if (arg === '--url') options.urls.push(new URL(next()).href);
    else if (arg === '--out') options.out = next();
    else if (arg === '--compare') options.compare = [next(), next()];
    else throw new Error(`Unknown argument: ${arg}`);
  }
  if (!Number.isInteger(options.iterations) || options.iterations < 1) throw new Error('--iterations must be a positive whole number');
  return options;
}

function stats(samples) {
  const sorted = [...samples].sort((a, b) => a - b);
  if (sorted.length === 0) return null;
  const middle = sorted.length % 2
    ? sorted[(sorted.length - 1) / 2]
    : (sorted[sorted.length / 2 - 1] + sorted[sorted.length / 2]) / 2;
  return {
    n: sorted.length,
    min: sorted[0],
    median: middle,
    p95: sorted[Math.min(sorted.length - 1, Math.ceil(0.95 * sorted.length) - 1)],
    max: sorted[sorted.length - 1],
  };
}

const fmt = (value) => (value == null ? '-' : value >= 20 ? `${Math.round(value)}` : value.toFixed(1));

// The extension APIs the content scripts touch, answered in the page.
const RUNTIME_SHIM = `
window.__fsbListeners = [];
window.chrome = Object.assign(window.chrome || {}, {
  runtime: {
    id: 'page-bench', lastError: null,
    onMessage: { addListener: (fn) => window.__fsbListeners.push(fn), removeListener() {} },
    sendMessage: () => Promise.resolve(),
    connect: () => ({ onMessage: { addListener() {} }, onDisconnect: { addListener() {} }, postMessage() {}, disconnect() {} }),
    getURL: (p) => p, getManifest: () => ({ version: '0' })
  },
  storage: { local: { get: async () => ({}), set: async () => {} }, onChanged: { addListener() {} } }
});
window.__FSB_COOKIE_DISMISSED__ = true;
window.fsbSend = (request) => new Promise((resolve) => {
  for (const listener of window.__fsbListeners) listener(request, { id: 'page-bench' }, resolve);
});`;

// ---------------------------------------------------------------- Chrome

async function launchChrome() {
  const binary = [process.env.FSB_CHROME_BIN,
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/usr/bin/google-chrome', '/usr/bin/chromium'].find((value) => value && fs.existsSync(value));
  if (!binary) throw new Error('No Chrome found; set FSB_CHROME_BIN.');
  const WebSocketClient = globalThis.WebSocket ?? require(path.join(repoRoot, 'mcp', 'node_modules', 'ws'));
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'fsb-page-bench-'));
  const child = spawn(binary, ['--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
    '--use-mock-keychain', '--remote-debugging-port=0', '--window-size=1200,800', `--user-data-dir=${profile}`, 'about:blank'],
  { stdio: ['ignore', 'ignore', 'pipe'] });
  let port = null;
  for (const deadline = Date.now() + 30000; !port && Date.now() < deadline;) {
    const file = path.join(profile, 'DevToolsActivePort');
    if (fs.existsSync(file)) port = Number(fs.readFileSync(file, 'utf8').split('\n')[0]) || null;
    if (!port) await sleep(100);
  }
  if (!port) throw new Error('Chrome did not open its debugging port within 30 seconds.');
  let target;
  for (let i = 0; i < 100 && !target; i++) {
    const pages = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
    target = pages.find((page) => page.type === 'page');
    if (!target) await sleep(100);
  }
  const ws = new WebSocketClient(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve, { once: true });
    ws.addEventListener('error', reject, { once: true });
  });
  let nextId = 1;
  const cdp = (method, params = {}) => new Promise((resolve, reject) => {
    const id = nextId++;
    const listener = (event) => {
      const message = JSON.parse(event.data);
      if (message.id !== id) return;
      ws.removeEventListener('message', listener);
      if (message.error) reject(new Error(message.error.message));
      else resolve(message.result);
    };
    ws.addEventListener('message', listener);
    ws.send(JSON.stringify({ id, method, params }));
  });
  const close = async () => {
    ws.close();
    child.kill('SIGTERM');
    await sleep(500);
    fs.rmSync(profile, { recursive: true, force: true });
  };
  return { cdp, close };
}

// ---------------------------------------------------------------- scenarios

const SIZES = ['s', 'm', 'l'];
const ACTIONS = [
  { name: 'click, nothing happens', page: 'delayed.html', tool: 'click', verb: 'click', params: () => ({ selector: '#still' }) },
  { name: 'click, change at once', page: 'delayed.html', tool: 'click', verb: 'click', params: () => ({ selector: '#now' }), expect: true },
  { name: 'click, change at 150 ms', page: 'delayed.html', tool: 'click', verb: 'click', params: () => ({ selector: '#at150' }), expect: true, gap: 1000 },
  { name: 'click, change at 400 ms', page: 'delayed.html', tool: 'click', verb: 'click', params: () => ({ selector: '#at400' }), expect: true, gap: 1000 },
  { name: 'click, change at 800 ms', page: 'delayed.html', tool: 'click', verb: 'click', params: () => ({ selector: '#at800' }), expect: true, gap: 1200 },
  { name: 'click, page never settles', page: 'noisy.html', tool: 'click', verb: 'click', params: () => ({ selector: '#act' }), expect: true },
  { name: 'type_text, plain field', page: 'form.html', tool: 'type_text', verb: 'type', params: (i) => ({ selector: '#name', text: `Ada ${i}` }) },
  { name: 'check_box', page: 'form.html', tool: 'check_box', verb: 'toggleCheckbox', params: () => ({ selector: '#agree' }) },
  { name: 'select_option', page: 'form.html', tool: 'select_option', verb: 'selectOption', params: (i) => ({ selector: '#size', value: SIZES[(i + 6) % 3] }) },
  { name: 'clear_input', page: 'form.html', tool: 'clear_input', verb: 'clearInput', params: () => ({ selector: '#name' }), fill: true },
];
const SNAPSHOT = { action: 'getMarkdownSnapshot', options: {} };
const READ_PAGE = { action: 'executeAction', tool: 'readPage', params: {}, source: 'mcp-manual' };
const READS = [
  { name: 'get_page_snapshot, form', page: 'form.html', message: SNAPSHOT },
  { name: 'get_page_snapshot, late-changes page', page: 'delayed.html', message: SNAPSHOT },
  { name: 'get_page_snapshot, page A', page: 'nav-a.html', message: SNAPSHOT },
  { name: 'get_page_snapshot, 1,000 elements', page: 'large.html?n=1000', message: SNAPSHOT },
  { name: 'get_page_snapshot, 5,000 elements', page: 'large.html?n=5000', message: SNAPSHOT },
  { name: 'read_page, form', page: 'form.html', message: READ_PAGE },
  { name: 'read_page, 1,000 elements', page: 'large.html?n=1000', message: READ_PAGE },
  { name: 'read_page, 5,000 elements', page: 'large.html?n=5000', message: READ_PAGE },
];

// The messages ws/mcp-bridge-client.js and the dispatcher send for each tool.
const LIVE_READS = [
  { name: 'read_page', message: { action: 'readPage', params: { full: false } } },
  { name: 'read_page full', message: { action: 'readPage', params: { full: true } } },
  { name: 'get_page_snapshot', message: SNAPSHOT },
  { name: 'get_dom_snapshot', message: { action: 'getDOM' } },
];

const answerText = (response) => response?.text ?? response?.markdownSnapshot ?? JSON.stringify(response, null, 2);
const readFileName = (name) => `${name.replace(/[^a-z0-9]+/gi, '-')}.txt`;

async function benchLive({ options, cdp, contentScripts, out }) {
  const rows = [];
  for (const url of options.urls) {
    const { frameId, errorText } = await cdp('Page.navigate', { url });
    if (errorText) throw new Error(`${url} did not load: ${errorText}`);
    const state = async (expression) => (await cdp('Runtime.evaluate', { expression, returnByValue: true })).result?.value;
    for (let i = 0; i < 300; i++) {
      if (await state(`document.readyState === 'complete' && location.href !== 'about:blank'`).catch(() => false)) break;
      await sleep(100);
    }
    await sleep(2000); // content a page adds after its load event
    // An isolated world, where the extension's content scripts run: the page's
    // own globals and its Content Security Policy do not reach them.
    const { executionContextId } = await cdp('Page.createIsolatedWorld', { frameId, worldName: 'fsb-page-bench' });
    const evaluate = async (expression) => {
      const result = await cdp('Runtime.evaluate', { expression, contextId: executionContextId, awaitPromise: true, returnByValue: true });
      if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text);
      return result.result?.value;
    };
    await evaluate(`${RUNTIME_SHIM}\n;0`);
    for (const source of contentScripts) await evaluate(`${source}\n;0`);
    if (!(await evaluate('!!window.FSB?.tools'))) throw new Error(`Content scripts did not load on ${url}`);
    console.log(`\n${url} (title: ${await state('document.title')})`);
    for (const read of LIVE_READS.filter((item) => !options.only || item.name.includes(options.only))) {
      const samples = [];
      let row = null;
      for (let i = -1; i < options.iterations; i++) {
        const started = performance.now();
        const response = await evaluate(`fsbSend(${JSON.stringify(read.message)})`);
        const ms = performance.now() - started;
        if (i >= 0) { samples.push(ms); continue; }
        const name = `${read.name}, ${url}`;
        fs.writeFileSync(path.join(out, 'reads', readFileName(name)), answerText(response));
        // What the agent is sent is the whole answer, fields and notes included.
        row = { name, chars: answerText(response).length, answerChars: JSON.stringify(response, null, 2).length, note: response?.note ?? null };
      }
      Object.assign(row, { stats: stats(samples), samples });
      rows.push(row);
      console.log(`  ${read.name}: ${row.chars} characters (answer ${row.answerChars}), median ${fmt(row.stats.median)} ms, p95 ${fmt(row.stats.p95)}`);
    }
  }
  return rows;
}

function writeResults(options, out, rows) {
  fs.writeFileSync(path.join(out, 'results.json'), JSON.stringify({
    label: options.label, tree: options.tree, iterations: options.iterations, finishedAt: new Date().toISOString(), rows,
  }, null, 2));
  console.log(`\nResults: ${out}`);
}

async function bench(options) {
  if (!options.label) throw new Error('Name this run with --label, such as before or after.');
  const extension = path.join(options.tree, 'extension');
  const out = path.resolve(options.out || path.join(repoRoot, '.context', 'perf', `page-${options.label}`));
  fs.mkdirSync(path.join(out, 'reads'), { recursive: true });
  const background = fs.readFileSync(path.join(extension, 'background.js'), 'utf8');
  const contentScripts = [...background.match(/const CONTENT_SCRIPT_FILES = \[([\s\S]*?)\];/)[1]
    .matchAll(/'([^']+\.js)'/g)].map((match) => fs.readFileSync(path.join(extension, match[1]), 'utf8'));

  const chrome = await launchChrome();
  const { cdp } = chrome;
  const evaluate = async (expression) => {
    const result = await cdp('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text);
    return result.result?.value;
  };
  const send = (message) => evaluate(`fsbSend(${JSON.stringify(message)})`);
  try {
    await cdp('Page.enable');
    if (options.urls.length > 0) {
      await cdp('Emulation.setFocusEmulationEnabled', { enabled: true });
      writeResults(options, out, await benchLive({ options, cdp, contentScripts, out }));
      return;
    }
    await cdp('Page.addScriptToEvaluateOnNewDocument', { source: RUNTIME_SHIM });
    // A headless page then counts as focused, like a foreground tab.
    await cdp('Emulation.setFocusEmulationEnabled', { enabled: true });
    const load = async (page) => {
      const [file, query] = page.split('?');
      await cdp('Page.navigate', { url: pathToFileURL(path.join(fixtureRoot, file)).href + (query ? `?${query}` : '') });
      for (let i = 0; i < 100; i++) {
        if (await evaluate(`document.readyState === 'complete' && !!window.fsbSend`).catch(() => false)) break;
        await sleep(50);
      }
      for (const source of contentScripts) await evaluate(`${source}\n;0`);
      if (!(await evaluate('!!window.FSB?.tools'))) throw new Error(`Content scripts did not load on ${page}`);
    };

    // The service worker's side, from the same tree, with its two Chrome APIs
    // answered from the page.
    globalThis.chrome = {
      tabs: { get: async (id) => ({ id, url: await evaluate('location.href') }) },
      scripting: {
        executeScript: async ({ func, args }) => [{ result: await evaluate(`(${func.toString()})(...${JSON.stringify(args || [])})`) }],
      },
      storage: { local: { get: (_key, callback) => callback({}) }, onChanged: { addListener() {} } },
    };
    const dispatcher = require(path.join(extension, 'ws', 'mcp-tool-dispatcher.js'));
    dispatcher._setChangeReportsEnabledForTest(true);
    // As ws/mcp-bridge-client.js does: the content message carries the settle
    // window the wrapper opened, when it opened one.
    const act = async (scenario, params) => {
      const settle = { window: null };
      const started = performance.now();
      const response = await dispatcher.wrapWithChangeReport({
        toolName: scenario.tool, tabId: 1, params, settle,
        execute: () => send({ action: 'executeAction', tool: scenario.verb, params, source: 'mcp-manual',
          ...(settle.window ? { settleWindow: settle.window } : {}) }),
      });
      return { ms: performance.now() - started, response };
    };

    const rows = [];
    const want = (name) => !options.only || name.includes(options.only);
    for (const scenario of ACTIONS.filter((item) => want(item.name))) {
      await load(scenario.page);
      const samples = [];
      let confirmed = 0;
      let unconfirmed = 0;
      let inReport = 0;
      let failures = 0;
      const firstFailures = [];
      for (let i = -2; i < options.iterations; i++) {
        if (scenario.fill) await send({ action: 'executeAction', tool: 'type', params: { selector: '#name', text: 'Ada' }, source: 'mcp-manual' });
        const { ms, response } = await act(scenario, scenario.params(i));
        if (scenario.gap) await sleep(scenario.gap);
        if (i < 0) continue; // warm-up
        samples.push(ms);
        // An action that ran but saw no effect in its own wait answers with
        // outcome "unknown": that is its answer (a click that changes nothing,
        // or changes the page too late), not a failure of the action.
        if (response && response.success === true) confirmed++;
        else if (response && response.outcome === 'unknown') unconfirmed++;
        else {
          failures++;
          if (firstFailures.length < 2) firstFailures.push(JSON.stringify(response).slice(0, 300));
        }
        // Each change adds a list item; the report lists added nodes by tag.
        if (scenario.expect && (response?.change_report?.nodes_added || []).some((node) => node.tag === 'li')) inReport++;
      }
      const row = { name: scenario.name, stats: stats(samples), confirmed, unconfirmed, failures, firstFailures,
        ...(scenario.expect ? { inReport } : {}), samples };
      rows.push(row);
      console.log(`${row.name}: median ${fmt(row.stats.median)} ms, p95 ${fmt(row.stats.p95)}, confirmed ${confirmed}/${samples.length}`
        + `${unconfirmed ? `, unconfirmed ${unconfirmed}` : ''}`
        + `${scenario.expect ? `, in report ${inReport}/${samples.length}` : ''}${failures ? `, FAILED ${failures}: ${firstFailures[0]}` : ''}`);
    }

    const base = pathToFileURL(fixtureRoot).href;
    for (const read of READS.filter((item) => want(item.name))) {
      await load(read.page);
      const big = read.page.includes('n=');
      const count = big ? Math.max(3, Math.ceil(options.iterations / 3)) : options.iterations;
      const samples = [];
      for (let i = -1; i < count; i++) {
        const started = performance.now();
        const response = await send(read.message);
        const ms = performance.now() - started;
        if (i < 0) {
          const body = typeof response?.markdownSnapshot === 'string' ? response.markdownSnapshot : JSON.stringify(response, null, 2);
          fs.writeFileSync(path.join(out, 'reads', readFileName(read.name)), body.split(base).join('FIXTURES'));
          continue;
        }
        samples.push(ms);
      }
      const row = { name: read.name, stats: stats(samples), samples };
      rows.push(row);
      console.log(`${row.name}: median ${fmt(row.stats.median)} ms, p95 ${fmt(row.stats.p95)}`);
    }

    writeResults(options, out, rows);
  } finally {
    await chrome.close();
  }
}

// ---------------------------------------------------------------- compare

function compare([dirA, dirB]) {
  const load = (dir) => JSON.parse(fs.readFileSync(path.join(dir, 'results.json'), 'utf8'));
  const a = load(dirA);
  const b = load(dirB);
  console.log(`A: ${a.label} (${dirA})\nB: ${b.label} (${dirB})\n`);
  const lines = [['scenario', 'A median', 'B median', 'change', 'A p95', 'B p95', 'A confirmed', 'B confirmed', 'A in report', 'B in report', 'A characters', 'B characters'].join(' | ')];
  for (const rowA of a.rows) {
    const rowB = b.rows.find((row) => row.name === rowA.name);
    if (!rowB) continue;
    const mA = rowA.stats?.median;
    const mB = rowB.stats?.median;
    const change = mA && mB ? `${mB - mA >= 0 ? '+' : ''}${fmt(mB - mA)} ms (${Math.round(((mB - mA) / mA) * 100)}%)` : '-';
    const share = (row, key) => (row[key] == null ? '' : `${row[key]}/${row.stats?.n}`);
    lines.push([rowA.name, fmt(mA), fmt(mB), change, fmt(rowA.stats?.p95), fmt(rowB.stats?.p95),
      share(rowA, 'confirmed'), share(rowB, 'confirmed'), share(rowA, 'inReport'), share(rowB, 'inReport'),
      rowA.chars ?? '', rowB.chars ?? ''].join(' | '));
  }
  console.log(lines.join('\n'));
  console.log('\nRead-tool output:');
  let differences = 0;
  for (const name of fs.readdirSync(path.join(dirA, 'reads')).sort()) {
    const textA = fs.readFileSync(path.join(dirA, 'reads', name), 'utf8');
    const fileB = path.join(dirB, 'reads', name);
    if (!fs.existsSync(fileB)) { console.log(`  ${name}: missing from B`); differences++; continue; }
    const textB = fs.readFileSync(fileB, 'utf8');
    if (textA === textB) { console.log(`  ${name}: same`); continue; }
    differences++;
    const linesA = textA.split('\n');
    const linesB = textB.split('\n');
    const at = linesA.findIndex((line, i) => line !== linesB[i]);
    console.log(`  ${name}: DIFFERS at line ${at + 1}\n    A: ${(linesA[at] || '').slice(0, 200)}\n    B: ${(linesB[at] || '').slice(0, 200)}`);
  }
  return differences;
}

const options = parseArgs(process.argv.slice(2));
if (options.compare) process.exitCode = compare(options.compare) ? 1 : 0;
else await bench(options);
