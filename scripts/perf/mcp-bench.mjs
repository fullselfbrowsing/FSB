#!/usr/bin/env node
// Times FSB's MCP tools on the pages in tests/fixtures/perf, so two builds of
// the extension can be compared on one machine. It needs a browser with FSB
// connected, so npm test does not run it.
//
//   node scripts/perf/mcp-bench.mjs --list
//   node scripts/perf/mcp-bench.mjs --browser <key> --label <name> [options]
//   node scripts/perf/mcp-bench.mjs --rig --label <name> [options]
//   node scripts/perf/mcp-bench.mjs --compare <results-dir> <results-dir>
//
// --rig needs no connected browser: it starts Chrome for Testing with a copy
// of this tree's extension and MCP server on ports of their own
// (scripts/perf/rig.mjs), so it never touches the FSB in daily use. It also
// reads where each call's time went inside the extension.
// --browser takes a `browser` value that --list prints. The bench opens its
// own tabs in that browser, works only in them and closes them at the end.
// The hub admits one extension build (one extension id) at a time, so the
// build under test has to be the attached one: a second profile with another
// build stays unconnected while your usual build is attached.
// Options:
//   --iterations <n>   timed calls per scenario (default 30; read tools on the
//                      large pages run a third as many)
//   --only <text>      run only the scenarios whose name contains the text;
//                      give it more than once to run several
//   --server <path>    the MCP server's build/index.js (default: FSB_BENCH_SERVER,
//                      else this repo's mcp/build/index.js)
//   --out <dir>        where results go (default .context/perf/<label>)
//   --port <n>         the fixture server's port (default: any free port)
// With --rig:
//   --tree <dir>       the checkout to copy extension/ and mcp/ from (default:
//                      this repo), such as a worktree of an older commit
//   --rig-dir <dir>    where the rig is built (default .context/tmp/perf-rig)
//   --headed           show the browser window (default: headless)
//   --stages           print the stages of every scenario, not only the summary
//   --fast             switch adaptive waits on in the rig's extension (the
//                      stored flag fsbMcpFastWaits, on by default since #223;
//                      for a tree from before that)
//   --no-fast          switch them off, for the fixed waits
//   --frames           switch frames on in the rig's extension (the stored
//                      flag fsbMcpFrames, off by default), and run the flow
//                      that works inside a frame
//   --page             switch the page in results on in the rig's extension
//                      (the stored flag fsbMcpPageInResults, off by default),
//                      and run the flows that act on what a result says of
//                      its page, with no read between two actions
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
  const options = { iterations: 30, only: [], compare: null };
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
    else if (arg === '--only') options.only.push(next());
    else if (arg === '--server') options.server = next();
    else if (arg === '--out') options.out = next();
    else if (arg === '--port') options.port = Number(next());
    else if (arg === '--compare') options.compare = [next(), next()];
    else if (arg === '--rig') options.rig = true;
    else if (arg === '--rig-dir') options.rigDir = next();
    else if (arg === '--tree') options.tree = path.resolve(next());
    else if (arg === '--headed') options.headed = true;
    else if (arg === '--stages') options.stages = true;
    else if (arg === '--fast') options.fast = true;
    else if (arg === '--no-fast') options.fast = false;
    else if (arg === '--frames') options.frames = true;
    else if (arg === '--page') options.page = true;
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
    // An answer that takes a set time, for pages that change when it comes (fetch.html).
    if (url.pathname === '/slow') {
      const wait = Math.min(5000, Math.max(0, Number(url.searchParams.get('ms')) || 0));
      setTimeout(() => {
        response.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' });
        response.end(JSON.stringify({ ms: wait }));
      }, wait);
      return;
    }
    const file = path.resolve(fixtureRoot, `.${decodeURIComponent(url.pathname)}`);
    if (!file.startsWith(fixtureRoot + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
      response.writeHead(404, { 'content-type': 'text/plain' });
      response.end('Not found');
      return;
    }
    const send = () => {
      response.writeHead(200, { 'content-type': types[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' });
      fs.createReadStream(file).pipe(response);
    };
    // ?wait=<ms> on a page: a server that takes that long to answer.
    const wait = Math.min(5000, Math.max(0, Number(url.searchParams.get('wait')) || 0));
    if (wait > 0) setTimeout(send, wait); else send();
  });
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port || 0, '127.0.0.1', () => resolve(server));
  });
}

// ---------------------------------------------------------------- MCP client

async function connect(serverPath, browser, stderrFile, extraEnv) {
  const serverRoot = path.dirname(path.dirname(serverPath));
  const sdk = path.join(serverRoot, 'node_modules', '@modelcontextprotocol', 'sdk', 'dist', 'esm', 'client');
  const { Client } = await import(pathToFileURL(path.join(sdk, 'index.js')).href);
  const { StdioClientTransport } = await import(pathToFileURL(path.join(sdk, 'stdio.js')).href);
  const env = { ...process.env, ...(extraEnv || {}) };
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
    const images = (result.content || []).filter((part) => part.type === 'image').length;
    let json = null;
    try { json = JSON.parse(text); } catch (_) {
      // An answer the server words for the agent, such as an outcome it could
      // not confirm, ends with its details as JSON on the last line.
      try { json = JSON.parse(text.trim().split('\n').pop()); } catch (_) { /* not JSON */ }
    }
    return { ms: elapsed, text, json, images, error: result.isError === true };
  };
}

// ---------------------------------------------------------------- scenarios

const VISUAL = { client: 'Claude', visual_reason: 'Timing FSB on test pages' };
const LONG_SESSION_CALLS = 1500;
const LATE_FLOW = 'open 3 tabs, list, read one behind, close 3';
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
    { name: 'click, fetch answered at 150 ms', page: 'fetch.html', tool: 'click', args: () => ({ selector: '#fetch150' }), expect: true, gap: 600 },
    { name: 'click, fetch answered at 350 ms', page: 'fetch.html', tool: 'click', args: () => ({ selector: '#fetch350' }), expect: true, gap: 800 },
    { name: 'click, fetch answered at 900 ms', page: 'fetch.html', tool: 'click', args: () => ({ selector: '#fetch900' }), expect: true, gap: 1400 },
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
    // The same pages as an outline (format: "outline"): one line per element
    // that can be acted on, and what it can be asked.
    { name: 'outline, form', page: 'form.html', tool: 'get_page_snapshot', read: true, args: () => ({ format: 'outline' }) },
    { name: 'outline, 180 elements', page: 'large.html?n=180', tool: 'get_page_snapshot', read: true, args: () => ({ format: 'outline' }) },
    { name: 'outline, 1,000 elements', page: 'large.html?n=1000', tool: 'get_page_snapshot', read: true, args: () => ({ format: 'outline' }), iterations: few },
    { name: 'outline, 5,000 elements', page: 'large.html?n=5000', tool: 'get_page_snapshot', read: true, args: () => ({ format: 'outline' }), iterations: few },
    { name: 'outline, what changed, 1,000 elements', page: 'large.html?n=1000', tool: 'get_page_snapshot', read: true, args: () => ({ diff: true }), iterations: few },
    { name: 'outline, find in 5,000 elements', page: 'large.html?n=5000', tool: 'get_page_snapshot', read: true, args: () => ({ find: 'open item 4998' }), iterations: few },
    // A page with a frame from another origin and a frame inside that one.
    // With --frames both are read; without it the page says it skipped them.
    { name: 'outline, a page with two frames', page: 'frame-host.html?depth=2', tool: 'get_page_snapshot', read: true, args: () => ({ format: 'outline' }) },
    { name: 'read_page full, a page with two frames', page: 'frame-host.html?depth=2', tool: 'read_page', read: true, args: () => ({ full: true }) },
    { name: 'read_page, 1,000 elements', page: 'large.html?n=1000', tool: 'read_page', read: true, args: () => ({}), iterations: few },
    { name: 'read_page, 5,000 elements', page: 'large.html?n=5000', tool: 'read_page', read: true, args: () => ({}), iterations: few },
    // The single calls of the 2026-12-23 comparison with OpenCode Browse.
    { name: 'list_tabs', page: 'form.html', tool: 'list_tabs', read: true, noTab: true, args: () => ({}) },
    { name: 'execute_js, read a value', page: 'form.html', tool: 'execute_js', args: () => ({ code: 'return document.title' }) },
    { name: 'hover', page: 'hover.html', tool: 'hover', args: () => ({ selector: '#target' }) },
    { name: 'get_page_snapshot, 180 elements', page: 'large.html?n=180', tool: 'get_page_snapshot', read: true, args: () => ({}) },
    { name: 'read_page full, 180 elements', page: 'large.html?n=180', tool: 'read_page', read: true, args: () => ({ full: true }) },
    { name: 'capture_screenshot, viewport', page: 'large.html?n=180', tool: 'capture_screenshot', read: true, args: () => ({ mode: 'viewport' }), iterations: few },
    { name: 'capture_screenshot, full page', page: 'large.html?n=180', tool: 'capture_screenshot', read: true, args: () => ({ mode: 'full_page' }), iterations: few },
    // What a call costs once one agent has made many: the untimed calls
    // before it stand for a long session. It runs after everything else, and
    // the flow named in LATE_FLOW runs once more after it.
    {
      name: `list_tabs, ${LONG_SESSION_CALLS} calls later`, page: 'form.html', tool: 'list_tabs', read: true, noTab: true, args: () => ({}),
      late: true,
      once: async (call) => { for (let i = 0; i < LONG_SESSION_CALLS; i++) await call('list_tabs'); },
    },
  ];
}

// Several calls timed as one, the way the 2026-12-23 comparison with OpenCode
// Browse counted a scenario: open the page, wait until it is loaded, act and
// read the outcome back. A flow's time is the sum of its counted calls.
// `step(label, tool, args, { counted })` makes one call; the flow returns
// whether the page ended as expected.
async function untilLoaded(step, tab, answer) {
  // With wait_until the navigation tool has waited, and its answer says so.
  if (answer && answer.json && answer.json.loaded === true) return true;
  // Without it no tool waits for the load, so an agent asks the page.
  for (let i = 0; i < 20; i++) {
    const state = await step('execute_js (loaded yet?)', 'execute_js', { ...VISUAL, tab_id: tab, code: 'return document.readyState' });
    if (/complete/.test(state.text)) return true;
  }
  return false;
}

// The ref an outline gives the line that holds this text.
const outlineRef = (outline, text) => ((outline || '').split('\n').find((line) => line.includes(text)) || '').match(/\[([a-z0-9]+)\]/)?.[1];

// The ref a result's page gives the line that holds this text.
const pageRef = (result, text) => outlineRef(result?.json?.page, text);

function flows() {
  return [
    // With the page in results a call answers with the outline of the page
    // it brought, or with the lines and the text that changed: these flows
    // do the jobs of the ones further down without a read in between.
    {
      name: 'fill 4 fields, submit, by the page in each result',
      needs: 'page',
      run: async ({ step, base, tab, i }) => {
        const moved = await step('navigate', 'navigate', { ...VISUAL, tab_id: tab, url: base + 'form.html' });
        if (moved.json?.loaded !== true) return false;
        await step('type_text', 'type_text', { ...VISUAL, tab_id: tab, selector: pageRef(moved, 'textbox "Your name"'), text: `Ada ${i}` });
        await step('type_text', 'type_text', { ...VISUAL, tab_id: tab, selector: pageRef(moved, 'textbox "Notes"'), text: 'Two lines of notes' });
        await step('check_box', 'check_box', { ...VISUAL, tab_id: tab, selector: pageRef(moved, 'checkbox "I agree"') });
        const sized = await step('select_option', 'select_option', { ...VISUAL, tab_id: tab, selector: pageRef(moved, 'combobox "Size"'), value: 'l' });
        const sent = await step('click', 'click', { ...VISUAL, tab_id: tab, selector: pageRef(moved, 'button "Submit"') });
        return /= "Large"/.test(sized.json?.page || '') && /\+ text "Submitted 1"/.test(sent.json?.page || '');
      },
    },
    {
      name: 'click a link, by the page in the result',
      needs: 'page',
      run: async ({ step, base, tab }) => {
        const moved = await step('navigate', 'navigate', { ...VISUAL, tab_id: tab, url: base + 'nav-a.html' }, { counted: false });
        const clicked = await step('click', 'click', { ...VISUAL, tab_id: tab, selector: pageRef(moved, 'link "Go to page B"') });
        return /## Page B/.test(clicked.json?.page || '') && /button "Mark page B" \[e\d+\]/.test(clicked.json?.page || '');
      },
    },
    {
      name: 'in a frame, by the page in each result',
      needs: ['page', 'frames'],
      run: async ({ step, base, tab, i }) => {
        const moved = await step('navigate', 'navigate', { ...VISUAL, tab_id: tab, url: base + 'frame-host.html' });
        const field = pageRef(moved, 'textbox "Code"');
        if (!/^f\d+e\d+$/.test(field || '')) return false;
        const read = await step('read_page', 'read_page', { tab_id: tab, full: true });
        await step('type_text', 'type_text', { ...VISUAL, tab_id: tab, selector: field, text: `40${i}` });
        await step('check_box', 'check_box', { ...VISUAL, tab_id: tab, selector: pageRef(moved, 'checkbox "Save this card"') });
        const sent = await step('click', 'click', { ...VISUAL, tab_id: tab, selector: pageRef(moved, 'button "Send code"') });
        return /FRAME-SECRET-42/.test(read.text) && new RegExp(`\\+ text "Frame sent: 40${i}"`).test(sent.json?.page || '');
      },
    },
    {
      // The frame page of the 2026-12-23 comparison: read the text inside a
      // frame from another origin, type and click there, with no execute_js.
      // The outline lists the frame's elements only with frames on.
      name: 'in a frame: read, type, tick, click, read the result',
      needs: 'frames',
      run: async ({ step, base, tab, i }) => {
        const moved = await step('navigate', 'navigate', { ...VISUAL, tab_id: tab, url: base + 'frame-host.html' });
        if (!(await untilLoaded(step, tab, moved))) return false;
        const read = await step('read_page', 'read_page', { tab_id: tab, full: true });
        const outline = await step('get_page_snapshot', 'get_page_snapshot', { tab_id: tab, format: 'outline' });
        const listed = outline.json?.snapshot || '';
        const field = outlineRef(listed, 'textbox "Code"');
        if (!/^f\d+e\d+$/.test(field || '')) return false;
        await step('type_text', 'type_text', { ...VISUAL, tab_id: tab, selector: field, text: `40${i}` });
        await step('check_box', 'check_box', { ...VISUAL, tab_id: tab, selector: outlineRef(listed, 'checkbox "Save this card"') });
        await step('click', 'click', { ...VISUAL, tab_id: tab, selector: outlineRef(listed, 'button "Send code"') });
        const heard = await step('get_text', 'get_text', { tab_id: tab, selector: '#heard' });
        return /FRAME-SECRET-42/.test(read.text) && new RegExp(`Frame sent: 40${i}`).test(heard.text);
      },
    },
    {
      name: 'open a page until loaded',
      run: async ({ step, base, where }) => {
        const opened = await step('open_tab', 'open_tab', { ...VISUAL, ...where, url: base + 'form.html', active: true });
        const tab = opened.json?.tabId;
        if (!Number.isInteger(tab)) return false;
        const loaded = await untilLoaded(step, tab, opened);
        await step('close_tab', 'close_tab', { ...VISUAL, tab_id: tab, allow_active: true }, { counted: false });
        return loaded;
      },
    },
    {
      name: 'navigate the same tab until loaded',
      run: async ({ step, base, tab, i }) => {
        const moved = await step('navigate', 'navigate', { ...VISUAL, tab_id: tab, url: base + (i % 2 ? 'nav-a.html' : 'nav-b.html') });
        return untilLoaded(step, tab, moved);
      },
    },
    {
      name: 'open 3 tabs, list, read one behind, close 3',
      run: async ({ step, base, where }) => {
        const tabs = [];
        for (const page of ['nav-a.html', 'nav-b.html', 'form.html']) {
          const opened = await step('open_tab', 'open_tab', { ...VISUAL, ...where, url: base + page, active: true });
          if (Number.isInteger(opened.json?.tabId)) tabs.push(opened.json.tabId);
        }
        const listed = await step('list_tabs', 'list_tabs', {});
        const read = tabs.length === 3 ? await step('read_page', 'read_page', { tab_id: tabs[0] }) : null;
        for (const tab of tabs) await step('close_tab', 'close_tab', { ...VISUAL, tab_id: tab, allow_active: true });
        return tabs.length === 3 && !listed.error && /Page A/.test(read?.text || '');
      },
    },
    {
      name: 'fill 4 fields, submit, read the result',
      run: async ({ step, base, tab, i }) => {
        const moved = await step('navigate', 'navigate', { ...VISUAL, tab_id: tab, url: base + 'form.html' });
        if (!(await untilLoaded(step, tab, moved))) return false;
        await step('type_text', 'type_text', { ...VISUAL, tab_id: tab, selector: '#name', text: `Ada ${i}` });
        await step('type_text', 'type_text', { ...VISUAL, tab_id: tab, selector: '#notes', text: 'Two lines of notes' });
        await step('check_box', 'check_box', { ...VISUAL, tab_id: tab, selector: '#agree' });
        await step('select_option', 'select_option', { ...VISUAL, tab_id: tab, selector: '#size', value: 'l' });
        await step('click', 'click', { ...VISUAL, tab_id: tab, selector: '#submit' });
        const result = await step('get_text', 'get_text', { tab_id: tab, selector: '#submitted' });
        return /Submitted 1/.test(result.text);
      },
    },
    {
      name: 'click a link, read the new page',
      run: async ({ step, base, tab }) => {
        await step('navigate', 'navigate', { ...VISUAL, tab_id: tab, url: base + 'nav-a.html' }, { counted: false });
        await step('click', 'click', { ...VISUAL, tab_id: tab, selector: '#go' });
        const read = await step('read_page', 'read_page', { tab_id: tab });
        return /Page B/.test(read.text);
      },
    },
    // The new page's server takes 600 ms, longer than a click waits for a page
    // to settle. The click has to say where it led, not what the old page looked
    // like meanwhile.
    {
      name: 'click a link to a slow page, read it',
      run: async ({ step, base, tab }) => {
        await step('navigate', 'navigate', { ...VISUAL, tab_id: tab, url: base + 'nav-slow.html' }, { counted: false });
        const clicked = await step('click', 'click', { ...VISUAL, tab_id: tab, selector: '#go' });
        const read = await step('read_page', 'read_page', { tab_id: tab });
        return clicked.json?.navigationTriggered === true && /\/nav-b\.html\?wait=600$/.test(clicked.json?.url || '')
          && /Page B/.test(read.text);
      },
    },
    {
      name: 'back and forward',
      run: async ({ step, base, tab }) => {
        await step('navigate', 'navigate', { ...VISUAL, tab_id: tab, url: base + 'nav-a.html' }, { counted: false });
        await step('navigate', 'navigate', { ...VISUAL, tab_id: tab, url: base + 'form.html' }, { counted: false });
        await step('go_back', 'go_back', { ...VISUAL, tab_id: tab });
        const back = await step('execute_js (where?)', 'execute_js', { ...VISUAL, tab_id: tab, code: 'return location.pathname' });
        await step('go_forward', 'go_forward', { ...VISUAL, tab_id: tab });
        const forward = await step('execute_js (where?)', 'execute_js', { ...VISUAL, tab_id: tab, code: 'return location.pathname' });
        return /nav-a/.test(back.text) && /form/.test(forward.text);
      },
    },
    {
      name: 'alert, accept',
      run: async ({ step, base, tab }) => {
        await step('navigate', 'navigate', { ...VISUAL, tab_id: tab, url: base + 'dialog.html' }, { counted: false });
        await step('click', 'click', { ...VISUAL, tab_id: tab, selector: '#alert' });
        await step('press_enter', 'press_enter', { ...VISUAL, tab_id: tab });
        const result = await step('get_text', 'get_text', { tab_id: tab, selector: '#out' });
        return /Alert closed/.test(result.text);
      },
    },
    {
      name: 'confirm, dismiss',
      run: async ({ step, base, tab }) => {
        await step('navigate', 'navigate', { ...VISUAL, tab_id: tab, url: base + 'dialog.html' }, { counted: false });
        await step('click', 'click', { ...VISUAL, tab_id: tab, selector: '#confirm' });
        await step('press_key', 'press_key', { ...VISUAL, tab_id: tab, key: 'Escape' });
        const result = await step('get_text', 'get_text', { tab_id: tab, selector: '#out' });
        return /Dismissed/.test(result.text);
      },
    },
    {
      name: 'scroll down, to the bottom, to the top',
      run: async ({ step, base, tab }) => {
        await step('navigate', 'navigate', { ...VISUAL, tab_id: tab, url: base + 'large.html?n=1000' }, { counted: false });
        await step('scroll', 'scroll', { ...VISUAL, tab_id: tab, direction: 'down' });
        await step('scroll_to_bottom', 'scroll_to_bottom', { ...VISUAL, tab_id: tab });
        await step('scroll_to_top', 'scroll_to_top', { ...VISUAL, tab_id: tab });
        const top = await step('execute_js (where?)', 'execute_js', { ...VISUAL, tab_id: tab, code: 'return String(window.scrollY)' });
        return top.json?.result === '0';
      },
    },
    {
      name: 'screenshot of a tab behind another',
      run: async ({ step, base, tab, where }) => {
        await step('navigate', 'navigate', { ...VISUAL, tab_id: tab, url: base + 'large.html?n=180' }, { counted: false });
        const front = await step('open_tab', 'open_tab', { ...VISUAL, ...where, url: base + 'nav-b.html', active: true }, { counted: false });
        const shot = await step('capture_screenshot', 'capture_screenshot', { tab_id: tab, mode: 'viewport' });
        if (Number.isInteger(front.json?.tabId)) await step('close_tab', 'close_tab', { ...VISUAL, tab_id: front.json.tabId, allow_active: true }, { counted: false });
        return !shot.error && shot.images > 0;
      },
    },
  ];
}

async function runFlow(call, flow, context, iterations) {
  const totals = [];
  const counts = [];
  // The characters of the counted results: what the flow costs an agent to read.
  const sizes = [];
  const steps = new Map();
  let failed = 0;
  const firstErrors = [];
  for (let i = -1; i < iterations; i++) {
    let total = 0;
    let calls = 0;
    let chars = 0;
    const step = async (label, tool, args, { counted = true } = {}) => {
      const result = await call(tool, args);
      if (i >= 0) {
        if (!steps.has(label)) steps.set(label, []);
        steps.get(label).push(result.ms);
      }
      if (counted) { total += result.ms; calls++; chars += (result.text || '').length; }
      if (result.error && result.json?.outcome !== 'unknown' && firstErrors.length < 3) firstErrors.push(`${label}: ${result.text.slice(0, 300)}`);
      return result;
    };
    let ok = false;
    try {
      ok = await flow.run({ ...context, step, i });
    } catch (error) {
      if (firstErrors.length < 3) firstErrors.push(`THROWN ${error.message}`);
    }
    if (i < 0) { if (context.afterWarmup) await context.afterWarmup(); continue; } // warm-up
    totals.push(total);
    counts.push(calls);
    sizes.push(chars);
    if (!ok) failed++;
  }
  return {
    name: flow.name,
    flow: true,
    samples: totals,
    stats: stats(totals),
    calls: stats(counts)?.median ?? 0,
    chars: stats(sizes)?.median ?? 0,
    errors: failed,
    unconfirmed: 0,
    firstErrors,
    steps: [...steps].map(([label, samples]) => ({ label, samples, stats: stats(samples) })),
  };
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

async function runScenario(call, tab, base, scenario, iterations, background, afterWarmup) {
  const args = (i) => ({ ...(scenario.read ? {} : VISUAL), ...scenario.args(i), ...(scenario.noTab ? {} : { tab_id: tab }) });
  const navigated = await call('navigate', { ...VISUAL, tab_id: tab, url: base + scenario.page });
  if (navigated.error) throw new Error(`navigate to ${scenario.page} failed: ${navigated.text.slice(0, 300)}`);
  if (scenario.once) await scenario.once(call, tab);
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
    if (i === -1 && afterWarmup) await afterWarmup();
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
  const single = rows.filter((row) => !row.flow);
  if (single.length) {
    const lines = [['scenario', 'n', 'median', 'p95', 'max', 'errors', 'unconfirmed', 'change in report', 'in the extension', 'outside it'].join(' | ')];
    for (const row of single) {
      const s = row.stats || {};
      const inside = row.inExtension;
      lines.push([row.name, s.n ?? 0, ms(s.median), ms(s.p95), ms(s.max), row.errors, row.unconfirmed,
        row.expect ? `${row.captured}/${s.n ?? 0}` : '',
        inside == null ? '' : ms(inside), inside == null || s.median == null ? '' : ms(s.median - inside)].join(' | '));
    }
    console.log(lines.join('\n'));
  }
  const flowRows = rows.filter((row) => row.flow);
  if (flowRows.length) {
    const lines = [['flow', 'n', 'median', 'min', 'max', 'calls', 'failed'].join(' | ')];
    for (const row of flowRows) {
      const s = row.stats || {};
      lines.push([row.name, s.n ?? 0, ms(s.median), ms(s.min), ms(s.max), row.calls, row.errors].join(' | '));
      for (const step of row.steps) lines.push([`    ${step.label}`, step.stats?.n ?? 0, ms(step.stats?.median), ms(step.stats?.min), ms(step.stats?.max), '', ''].join(' | '));
    }
    console.log('\n' + lines.join('\n'));
  }
}

// Where the time of the calls went inside the extension, as the rig read it
// from fsbMcpStageTimings: one line per call name, the median of each stage.
const CALL_STAGES = ['ledgerBegin', 'readGate', 'resolveTab', 'guards', 'visualTick', 'recordTarget', 'run', 'page', 'route', 'finalClear', 'reply', 'replied', 'ledgerEnd', 'recorderEnd', 'total'];
function printStages(rows) {
  const lines = [['scenario', 'call', 'n', ...CALL_STAGES].join(' | ')];
  for (const row of rows) {
    for (const [key, stagesOf] of Object.entries(row.stages || {})) {
      if (!key.startsWith('call:')) continue;
      const n = Math.max(0, ...Object.values(stagesOf).map((stage) => stage.n));
      lines.push([row.name, key.slice(5), n, ...CALL_STAGES.map((stage) => (stagesOf[stage] ? String(stagesOf[stage].median) : ''))].join(' | '));
    }
  }
  console.log('\nStages inside the extension (median ms; replied = until the answer left, total = with the bookkeeping after it):');
  console.log(lines.join('\n'));
}

// The call a single-call scenario timed is the one the worker saw most often.
function timeInExtension(stages) {
  let best = null;
  for (const [key, stagesOf] of Object.entries(stages || {})) {
    if (!key.startsWith('call:') || !stagesOf.replied) continue;
    if (!best || stagesOf.replied.n > best.n) best = stagesOf.replied;
  }
  return best ? best.median : null;
}

async function bench(options) {
  if (!options.browser && !options.rig) throw new Error('Name the browser to work in with --browser (see --list), or use --rig.');
  if (!options.label) throw new Error('Name this run with --label, such as before or after.');
  const out = path.resolve(options.out || path.join(repoRoot, '.context', 'perf', options.label));
  fs.mkdirSync(path.join(out, 'reads'), { recursive: true });
  let rig = null;
  let chrome = null;
  if (options.rig) {
    const { buildRig } = await import('./rig.mjs');
    rig = await buildRig({
      dir: path.resolve(options.rigDir || path.join(repoRoot, '.context', 'tmp', 'perf-rig')),
      tree: options.tree || repoRoot,
    });
  }
  const fixtures = await serveFixtures(options.port);
  const base = `http://127.0.0.1:${fixtures.address().port}/`;
  const client = await connect(rig ? rig.serverPath : options.server, rig ? null : options.browser, path.join(out, 'server.stderr.log'), rig ? rig.env : null);
  const call = caller(client);
  const opened = [];
  // The worker's stage timings, where the rig can read them.
  const clearStages = async () => { if (chrome) await chrome.worker('globalThis.fsbMcpStageTimings?.clear?.()').catch(() => {}); };
  const readStages = async () => (chrome ? chrome.worker('globalThis.fsbMcpStageTimings?.summary?.() || null').catch(() => null) : null);
  try {
    if (rig) {
      const { launchRigChrome } = await import('./rig.mjs');
      chrome = await launchRigChrome({ dir: rig.dir, extensionDir: rig.extensionDir, headed: options.headed === true });
      // Adaptive waits are as the tree has them unless one of the two is asked for (ws/mcp-tool-dispatcher.js).
      if (typeof options.fast === 'boolean') await chrome.worker(`chrome.storage.local.set({ fsbMcpFastWaits: ${options.fast} }).then(() => true)`);
      // Frames are read only with this one set.
      if (options.frames) await chrome.worker('chrome.storage.local.set({ fsbMcpFrames: true }).then(() => true)');
      // A result says what its page shows only with this one set.
      if (options.page) await chrome.worker('chrome.storage.local.set({ fsbMcpPageInResults: true }).then(() => true)');
    }
    let entries = [];
    for (const deadline = Date.now() + (rig ? 30000 : 0); ;) {
      const roster = await call('list_browsers');
      entries = roster.json?.browsers || [];
      if (!rig || entries.length || Date.now() > deadline) break;
      await sleep(250);
    }
    if (rig && entries.length) options.browser = entries[0].browser;
    const entry = entries.find((item) => item.browser === options.browser);
    if (!entry) throw new Error(`No connected browser is called ${options.browser}. Connected: ${entries.map((item) => item.browser).join(', ') || 'none'}`);
    console.log(`Browser: ${entry.browser} (${entry.browserName || chrome?.version || '?'} / ${entry.profileName || (rig ? 'rig profile' : '?')}, FSB ${entry.extensionVersion || '?'}, extension ${entry.extensionId || '?'})`);
    const where = { browser: options.browser };

    // A worker that has only just started may not take calls yet.
    let tabResult = null;
    for (const deadline = Date.now() + 10000; ;) {
      tabResult = await call('open_tab', { ...VISUAL, ...where, url: base + 'form.html', active: true });
      if (Number.isInteger(tabResult.json?.tabId) || !/not_ready/.test(tabResult.text) || Date.now() > deadline) break;
      await sleep(250);
    }
    const tab = tabResult.json?.tabId;
    if (!Number.isInteger(tab)) throw new Error(`open_tab gave no tab: ${tabResult.text.slice(0, 300)}`);
    opened.push(tab);

    const wanted = (item) => options.only.length === 0 || options.only.some((text) => item.name.includes(text));
    const all = scenarios(options.iterations).filter(wanted);
    const rows = [];
    for (const scenario of all.filter((item) => !item.late)) {
      process.stdout.write(`${scenario.name} ... `);
      const row = await runScenario(call, tab, base, scenario, options.iterations, false, clearStages);
      row.stages = await readStages();
      row.inExtension = timeInExtension(row.stages);
      rows.push(row);
      console.log(`median ${ms(row.stats?.median)} ms${row.errors ? `, ${row.errors} errors` : ''}`);
    }

    // The same actions with the bench tab behind another tab.
    const backgroundSet = all.filter((item) => ['click, change at once', 'type_text, plain field', 'check_box', 'get_page_snapshot, form'].includes(item.name));
    const front = backgroundSet.length
      ? await call('open_tab', { ...VISUAL, ...where, url: base + 'nav-b.html', active: true })
      : null;
    if (front && Number.isInteger(front.json?.tabId)) {
      for (const scenario of backgroundSet) {
        process.stdout.write(`${scenario.name} (background tab) ... `);
        const row = await runScenario(call, tab, base, scenario, Math.max(3, Math.ceil(options.iterations / 2)), true, clearStages);
        row.stages = await readStages();
        row.inExtension = timeInExtension(row.stages);
        rows.push(row);
        console.log(`median ${ms(row.stats?.median)} ms${row.errors ? `, ${row.errors} errors` : ''}`);
      }
      await call('close_tab', { ...VISUAL, tab_id: front.json.tabId, allow_active: true });
    }

    // Whole scenarios of several calls.
    const flowIterations = Math.max(3, Math.ceil(options.iterations / 3));
    for (const flow of flows().filter(wanted).filter((item) => [].concat(item.needs || []).every((flag) => options[flag] === true))) {
      process.stdout.write(`${flow.name} ... `);
      const row = await runFlow(call, flow, { base, tab, where, afterWarmup: clearStages }, flowIterations);
      row.stages = await readStages();
      rows.push(row);
      console.log(`median ${ms(row.stats?.median)} ms in ${row.calls} calls, ${row.chars} characters${row.errors ? `, ${row.errors} failed` : ''}`);
    }

    // The same session, many calls later.
    for (const scenario of all.filter((item) => item.late)) {
      process.stdout.write(`${scenario.name} ... `);
      const row = await runScenario(call, tab, base, scenario, options.iterations, false, clearStages);
      row.stages = await readStages();
      rows.push(row);
      console.log(`median ${ms(row.stats?.median)} ms`);
      const again = flows().find((flow) => flow.name === LATE_FLOW);
      process.stdout.write(`${again.name}, late in the session ... `);
      const lateRow = await runFlow(call, { ...again, name: `${again.name}, late in the session` }, { base, tab, where, afterWarmup: clearStages }, flowIterations);
      lateRow.stages = await readStages();
      rows.push(lateRow);
      console.log(`median ${ms(lateRow.stats?.median)} ms in ${lateRow.calls} calls`);
    }

    // The read tools' text on every page that does not change by itself.
    if (options.only.length === 0) {
      for (const page of STATIC_PAGES) {
        await call('navigate', { ...VISUAL, tab_id: tab, url: base + page });
        for (const tool of ['get_page_snapshot', 'read_page']) {
          const result = await call(tool, { tab_id: tab });
          const name = `${page.replace(/[^a-z0-9]+/gi, '-')}.${tool}.txt`;
          fs.writeFileSync(path.join(out, 'reads', name), formatRead(result.text, base));
        }
        // The outline's text too. An extension from before it answers with
        // the markdown snapshot, and the comparison shows that.
        const outline = await call('get_page_snapshot', { tab_id: tab, format: 'outline' });
        fs.writeFileSync(path.join(out, 'reads', `${page.replace(/[^a-z0-9]+/gi, '-')}.outline.txt`), formatRead(outline.text, base));
      }
    }

    console.log('');
    printTable(rows);
    if (chrome && options.stages) printStages(rows);
    for (const row of rows) {
      if (row.firstErrors?.length) console.log(`\n${row.name}: ${row.firstErrors.join('\n  ')}`);
    }
    fs.writeFileSync(path.join(out, 'results.json'), JSON.stringify({
      label: options.label,
      browser: { key: entry.browser, name: entry.browserName || chrome?.version || null, extensionVersion: entry.extensionVersion || null },
      rig: rig ? { headed: options.headed === true, tree: options.tree || repoRoot } : null,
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
    if (chrome) await chrome.close().catch(() => {});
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
  for (const name of fs.readdirSync(readsB).sort()) {
    if (!fs.existsSync(path.join(readsA, name))) console.log(`  ${name}: new in B`);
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
