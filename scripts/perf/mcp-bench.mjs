#!/usr/bin/env node
// Times FSB's MCP tools on the pages in tests/fixtures/perf, so two builds of
// the extension can be compared on one machine. It needs a browser with FSB
// connected, so npm test does not run it.
//
//   node scripts/perf/mcp-bench.mjs --list
//   node scripts/perf/mcp-bench.mjs --browser <key> --label <name> [options]
//   node scripts/perf/mcp-bench.mjs --compare <results-dir> <results-dir>
//
// --browser takes a `browser` value that --list prints. The bench opens its
// own tabs in that browser, works only in them and closes them at the end.
// The hub admits one extension build (one extension id) at a time, so the
// build under test has to be the attached one: a second profile with another
// build stays unconnected while your usual build is attached.
// Options:
//   --iterations <n>   timed calls per scenario (default 30; read tools on the
//                      large pages run a third as many)
//   --only <text>      run only the scenarios whose name contains the text
//   --server <path>    the MCP server's build/index.js (default: FSB_BENCH_SERVER,
//                      else this repo's mcp/build/index.js)
//   --out <dir>        where results go (default .context/perf/<label>)
//   --port <n>         the fixture server's port (default: any free port)
//
// Results: results.json (every sample), and the text get_page_snapshot and
// read_page returned for each page, which --compare diffs between two runs.
// Keep the browser window visible while it runs: a hidden page's timers are
// throttled.
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { fileURLToPath, pathToFileURL } from 'node:url';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const fixtureRoot = path.join(repoRoot, 'tests', 'fixtures', 'perf');

function parseArgs(argv) {
  const options = { iterations: 30, only: null, compare: null };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    const next = () => {
      if (i + 1 >= argv.length) throw new Error(`${arg} needs a value`);
      return argv[++i];
    };
    if (arg === '--list') options.list = true;
    else if (arg === '--browser') options.browser = next();
    else if (arg === '--label') options.label = next();
    else if (arg === '--iterations') options.iterations = Number(next());
    else if (arg === '--only') options.only = next();
    else if (arg === '--server') options.server = next();
    else if (arg === '--out') options.out = next();
    else if (arg === '--port') options.port = Number(next());
    else if (arg === '--compare') options.compare = [next(), next()];
    else throw new Error(`Unknown argument: ${arg}`);
  }
  if (!Number.isInteger(options.iterations) || options.iterations < 1) throw new Error('--iterations must be a positive whole number');
  return options;
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function stats(samples) {
  const sorted = [...samples].sort((a, b) => a - b);
  const at = (q) => sorted[Math.min(sorted.length - 1, Math.max(0, Math.ceil(q * sorted.length) - 1))];
  return sorted.length === 0 ? null : {
    n: sorted.length,
    min: sorted[0],
    median: sorted.length % 2 ? sorted[(sorted.length - 1) / 2] : (sorted[sorted.length / 2 - 1] + sorted[sorted.length / 2]) / 2,
    p95: at(0.95),
    max: sorted[sorted.length - 1],
  };
}

const ms = (value) => (value == null ? '-' : `${Math.round(value)}`);

// ---------------------------------------------------------------- fixtures

function serveFixtures(port) {
  const types = { '.html': 'text/html; charset=utf-8' };
  const server = http.createServer((request, response) => {
    const url = new URL(request.url, 'http://127.0.0.1');
    const file = path.resolve(fixtureRoot, `.${decodeURIComponent(url.pathname)}`);
    if (!file.startsWith(fixtureRoot + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
      response.writeHead(404, { 'content-type': 'text/plain' });
      response.end('Not found');
      return;
    }
    response.writeHead(200, { 'content-type': types[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' });
    fs.createReadStream(file).pipe(response);
  });
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port || 0, '127.0.0.1', () => resolve(server));
  });
}

// ---------------------------------------------------------------- MCP client

async function connect(serverPath, browser, stderrFile) {
  const serverRoot = path.dirname(path.dirname(serverPath));
  const sdk = path.join(serverRoot, 'node_modules', '@modelcontextprotocol', 'sdk', 'dist', 'esm', 'client');
  const { Client } = await import(pathToFileURL(path.join(sdk, 'index.js')).href);
  const { StdioClientTransport } = await import(pathToFileURL(path.join(sdk, 'stdio.js')).href);
  const env = { ...process.env };
  if (browser) env.FSB_BROWSER = browser;
  const transport = new StdioClientTransport({ command: process.execPath, args: [serverPath], env, stderr: 'pipe' });
  if (stderrFile) {
    const log = fs.createWriteStream(stderrFile);
    transport.stderr?.on('data', (chunk) => log.write(chunk));
  }
  const client = new Client({ name: 'fsb-perf-bench', version: '1' }, { capabilities: {} });
  await client.connect(transport);
  return client;
}

function caller(client) {
  return async function call(name, args = {}, timeout = 60000) {
    const started = performance.now();
    let result;
    try {
      result = await client.callTool({ name, arguments: args }, undefined, { timeout });
    } catch (error) {
      result = { isError: true, content: [{ type: 'text', text: `THROWN ${error.message}` }] };
    }
    const elapsed = performance.now() - started;
    const text = (result.content || []).filter((part) => part.type === 'text').map((part) => part.text).join('\n');
    let json = null;
    try { json = JSON.parse(text); } catch (_) {
      // An answer the server words for the agent, such as an outcome it could
      // not confirm, ends with its details as JSON on the last line.
      try { json = JSON.parse(text.trim().split('\n').pop()); } catch (_) { /* not JSON */ }
    }
    return { ms: elapsed, text, json, error: result.isError === true };
  };
}

// ---------------------------------------------------------------- scenarios

const VISUAL = { client: 'Claude', visual_reason: 'Timing FSB on test pages' };
const SIZES = ['s', 'm', 'l'];

function scenarios(iterations) {
  const few = Math.max(3, Math.ceil(iterations / 3));
  return [
    { name: 'click, nothing happens', page: 'delayed.html', tool: 'click', args: () => ({ selector: '#still' }) },
    { name: 'click, change at once', page: 'delayed.html', tool: 'click', args: () => ({ selector: '#now' }), expect: true },
    { name: 'click, change at 150 ms', page: 'delayed.html', tool: 'click', args: () => ({ selector: '#at150' }), expect: true, gap: 1000 },
    { name: 'click, change at 400 ms', page: 'delayed.html', tool: 'click', args: () => ({ selector: '#at400' }), expect: true, gap: 1000 },
    { name: 'click, change at 800 ms', page: 'delayed.html', tool: 'click', args: () => ({ selector: '#at800' }), expect: true, gap: 1200 },
    { name: 'click, page never settles', page: 'noisy.html', tool: 'click', args: () => ({ selector: '#act' }), expect: true },
    { name: 'type_text, plain field', page: 'form.html', tool: 'type_text', args: (i) => ({ selector: '#name', text: `Ada ${i}`, clear_first: true }) },
    { name: 'check_box', page: 'form.html', tool: 'check_box', args: () => ({ selector: '#agree' }) },
    { name: 'select_option', page: 'form.html', tool: 'select_option', args: (i) => ({ selector: '#size', value: SIZES[(i + SIZES.length * 2) % SIZES.length] }) },
    {
      name: 'clear_input', page: 'form.html', tool: 'clear_input', args: () => ({ selector: '#name' }),
      prepare: (call, tab) => call('type_text', { ...VISUAL, tab_id: tab, selector: '#name', text: 'Ada', clear_first: true }),
    },
    {
      name: 'click, first action on a new page', page: 'nav-a.html', tool: 'click', args: () => ({ selector: '#ok' }),
      // Untimed: the link opens the other page, so the timed click is the
      // first action on a document that just loaded.
      prepare: (call, tab) => call('click', { ...VISUAL, tab_id: tab, selector: '#go' }),
    },
    { name: 'get_page_snapshot, form', page: 'form.html', tool: 'get_page_snapshot', read: true, args: () => ({}) },
    { name: 'get_page_snapshot, 1,000 elements', page: 'large.html?n=1000', tool: 'get_page_snapshot', read: true, args: () => ({}), iterations: few },
    { name: 'get_page_snapshot, 5,000 elements', page: 'large.html?n=5000', tool: 'get_page_snapshot', read: true, args: () => ({}), iterations: few },
    { name: 'read_page, 1,000 elements', page: 'large.html?n=1000', tool: 'read_page', read: true, args: () => ({}), iterations: few },
    { name: 'read_page, 5,000 elements', page: 'large.html?n=5000', tool: 'read_page', read: true, args: () => ({}), iterations: few },
  ];
}

// Pages whose read-tool output must not change between two builds.
const STATIC_PAGES = ['form.html', 'delayed.html', 'nav-a.html', 'large.html?n=1000', 'large.html?n=5000'];

// A read tool's answer as lines that two runs can be compared by: multi-line
// text fields written out as they are, and the values that differ from run
// to run anyway (the tab, the port, times) replaced.
const VOLATILE_KEY = /^(tabId|tab_id|sessionId|session_id|agentId|agent_id|refGeneration|ref_generation|timestamp)$|[a-z](At|Ms|Time)$|_(at|ms|time)$/;
function formatRead(text, base) {
  const local = text.split(base).join('http://127.0.0.1:PORT/');
  let json;
  try { json = JSON.parse(local); } catch (_) { return local; }
  if (!json || typeof json !== 'object' || Array.isArray(json)) return local;
  const lines = [];
  for (const [key, value] of Object.entries(json)) {
    if (VOLATILE_KEY.test(key)) lines.push(`${key}: (varies)`);
    else if (typeof value === 'string' && value.includes('\n')) lines.push(`## ${key}`, value, `## end ${key}`);
    else lines.push(`${key}: ${JSON.stringify(value, (k, v) => (k && VOLATILE_KEY.test(k) ? '(varies)' : v))}`);
  }
  return lines.join('\n') + '\n';
}

async function runScenario(call, tab, base, scenario, iterations, background) {
  const args = (i) => ({ ...(scenario.read ? {} : VISUAL), ...scenario.args(i), tab_id: tab });
  const navigated = await call('navigate', { ...VISUAL, tab_id: tab, url: base + scenario.page });
  if (navigated.error) throw new Error(`navigate to ${scenario.page} failed: ${navigated.text.slice(0, 300)}`);
  const samples = [];
  let errors = 0;
  let unconfirmed = 0;
  let captured = 0;
  const firstErrors = [];
  const count = scenario.iterations ? Math.min(scenario.iterations, iterations) : iterations;
  for (let i = -2; i < count; i++) {
    if (scenario.prepare) await scenario.prepare(call, tab);
    const result = await call(scenario.tool, args(i));
    if (scenario.gap) await sleep(scenario.gap);
    if (i < 0) continue; // warm-up
    samples.push(result.ms);
    // An action that ran but saw no effect in its own wait answers with
    // outcome "unknown": that is its answer, not an error of the bench.
    if (result.json?.outcome === 'unknown') unconfirmed++;
    else if (result.error) {
      errors++;
      if (firstErrors.length < 3) firstErrors.push(result.text.slice(0, 300));
    }
    // Each change adds a list item, which the change report lists among the
    // nodes added (by tag: their text does not reach the report).
    if (scenario.expect && (result.json?.change_report?.nodes_added || []).some((node) => node.tag === 'li')) captured++;
  }
  return {
    name: scenario.name + (background ? ' (background tab)' : ''),
    tool: scenario.tool,
    page: scenario.page,
    samples,
    stats: stats(samples),
    errors,
    unconfirmed,
    firstErrors,
    ...(scenario.expect ? { expect: scenario.expect, captured } : {}),
  };
}

function printTable(rows) {
  const lines = [['scenario', 'n', 'median', 'p95', 'max', 'errors', 'unconfirmed', 'change in report'].join(' | ')];
  for (const row of rows) {
    const s = row.stats || {};
    lines.push([row.name, s.n ?? 0, ms(s.median), ms(s.p95), ms(s.max), row.errors, row.unconfirmed,
      row.expect ? `${row.captured}/${s.n ?? 0}` : ''].join(' | '));
  }
  console.log(lines.join('\n'));
}

async function bench(options) {
  if (!options.browser) throw new Error('Name the browser to work in with --browser (see --list).');
  if (!options.label) throw new Error('Name this run with --label, such as before or after.');
  const out = path.resolve(options.out || path.join(repoRoot, '.context', 'perf', options.label));
  fs.mkdirSync(path.join(out, 'reads'), { recursive: true });
  const fixtures = await serveFixtures(options.port);
  const base = `http://127.0.0.1:${fixtures.address().port}/`;
  const client = await connect(options.server, options.browser, path.join(out, 'server.stderr.log'));
  const call = caller(client);
  const opened = [];
  try {
    const roster = await call('list_browsers');
    const entries = roster.json?.browsers || [];
    const entry = entries.find((item) => item.browser === options.browser);
    if (!entry) throw new Error(`No connected browser is called ${options.browser}. Connected: ${entries.map((item) => item.browser).join(', ') || 'none'}`);
    console.log(`Browser: ${entry.browser} (${entry.browserName || '?'} / ${entry.profileName || '?'}, FSB ${entry.extensionVersion || '?'}, extension ${entry.extensionId || '?'})`);

    const tabResult = await call('open_tab', { ...VISUAL, browser: options.browser, url: base + 'form.html', active: true });
    const tab = tabResult.json?.tabId;
    if (!Number.isInteger(tab)) throw new Error(`open_tab gave no tab: ${tabResult.text.slice(0, 300)}`);
    opened.push(tab);

    const all = scenarios(options.iterations).filter((item) => !options.only || item.name.includes(options.only));
    const rows = [];
    for (const scenario of all) {
      process.stdout.write(`${scenario.name} ... `);
      const row = await runScenario(call, tab, base, scenario, options.iterations, false);
      rows.push(row);
      console.log(`median ${ms(row.stats?.median)} ms${row.errors ? `, ${row.errors} errors` : ''}`);
    }

    // The same actions with the bench tab behind another tab.
    const front = await call('open_tab', { ...VISUAL, browser: options.browser, url: base + 'nav-b.html', active: true });
    if (Number.isInteger(front.json?.tabId)) {
      opened.push(front.json.tabId);
      const backgroundSet = all.filter((item) => ['click, change at once', 'type_text, plain field', 'check_box', 'get_page_snapshot, form'].includes(item.name));
      for (const scenario of backgroundSet) {
        process.stdout.write(`${scenario.name} (background tab) ... `);
        const row = await runScenario(call, tab, base, scenario, Math.max(3, Math.ceil(options.iterations / 2)), true);
        rows.push(row);
        console.log(`median ${ms(row.stats?.median)} ms${row.errors ? `, ${row.errors} errors` : ''}`);
      }
    }

    // The read tools' text on every page that does not change by itself.
    for (const page of STATIC_PAGES) {
      await call('navigate', { ...VISUAL, tab_id: tab, url: base + page });
      for (const tool of ['get_page_snapshot', 'read_page']) {
        const result = await call(tool, { tab_id: tab });
        const name = `${page.replace(/[^a-z0-9]+/gi, '-')}.${tool}.txt`;
        fs.writeFileSync(path.join(out, 'reads', name), formatRead(result.text, base));
      }
    }

    console.log('');
    printTable(rows);
    fs.writeFileSync(path.join(out, 'results.json'), JSON.stringify({
      label: options.label,
      browser: { key: entry.browser, name: entry.browserName || null, extensionVersion: entry.extensionVersion || null },
      iterations: options.iterations,
      finishedAt: new Date().toISOString(),
      rows,
    }, null, 2));
    console.log(`\nResults: ${out}`);
  } finally {
    for (const tab of opened.reverse()) {
      await call('close_tab', { ...VISUAL, tab_id: tab, allow_active: true }).catch(() => {});
    }
    await client.close().catch(() => {});
    fixtures.close();
  }
}

// ---------------------------------------------------------------- compare

function compare([dirA, dirB]) {
  const load = (dir) => JSON.parse(fs.readFileSync(path.join(dir, 'results.json'), 'utf8'));
  const a = load(dirA);
  const b = load(dirB);
  console.log(`A: ${a.label} (${dirA})\nB: ${b.label} (${dirB})\n`);
  const lines = [['scenario', 'A median', 'B median', 'change', 'A p95', 'B p95', 'A seen', 'B seen'].join(' | ')];
  for (const rowA of a.rows) {
    const rowB = b.rows.find((row) => row.name === rowA.name);
    if (!rowB) continue;
    const mA = rowA.stats?.median;
    const mB = rowB.stats?.median;
    const change = mA && mB ? `${mB - mA >= 0 ? '+' : ''}${Math.round(mB - mA)} ms (${Math.round(((mB - mA) / mA) * 100)}%)` : '-';
    lines.push([rowA.name, ms(mA), ms(mB), change, ms(rowA.stats?.p95), ms(rowB.stats?.p95),
      rowA.expect ? `${rowA.captured}/${rowA.stats?.n}` : '', rowB.expect ? `${rowB.captured}/${rowB.stats?.n}` : ''].join(' | '));
  }
  console.log(lines.join('\n'));
  console.log('\nRead-tool output:');
  const readsA = path.join(dirA, 'reads');
  const readsB = path.join(dirB, 'reads');
  let differences = 0;
  for (const name of fs.readdirSync(readsA).sort()) {
    const textA = fs.readFileSync(path.join(readsA, name), 'utf8');
    const fileB = path.join(readsB, name);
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

// ---------------------------------------------------------------- main

const options = parseArgs(process.argv.slice(2));
options.server = path.resolve(options.server || process.env.FSB_BENCH_SERVER || path.join(repoRoot, 'mcp', 'build', 'index.js'));

if (options.compare) {
  process.exitCode = compare(options.compare) ? 1 : 0;
} else if (options.list) {
  const client = await connect(options.server, null, null);
  const result = await caller(client)('list_browsers');
  for (const item of result.json?.browsers || []) {
    console.log(`${item.browser}\t${item.browserName || '?'}\t${item.profileName || '?'}\tFSB ${item.extensionVersion || '?'}\t${item.extensionId || '?'}`);
  }
  if (!result.json) console.log(result.text);
  await client.close();
} else {
  await bench(options);
}
