// The two pi bundles of the autopilot's agent loop (esbuild.config.js):
// extension/dist/pi/agent.js for the service worker and
// extension/dist/offscreen/pi-host.js for the offscreen document.
//
// - Both are scanned: no eval or new Function, no Node built-in imported, no
//   API that Chrome 116 or Node 20 lacks, and a size ceiling.
// - Each is loaded in a realm of its own, shaped like the place it runs: the
//   worker realm has no window, document or process; the offscreen realm has
//   a window and a document but no process, Buffer or require.
// - A model call then goes the whole way: pi's Agent in the worker realm, a
//   port, the host in the offscreen realm, and a local server speaking each
//   of the three stream formats the host carries.
//
// Run: node tests/pi-bundles.test.mjs (after npm run build when the sources change).
// FSB_PI_FAULT is set by tests/tools/agent-loop-pi-faults.js: it plants one
// fault in a bundle's text as this file reads it.

import assert from 'node:assert/strict';
import test from 'node:test';
import http from 'node:http';
import vm from 'node:vm';
import { readFileSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import path from 'node:path';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const AGENT = path.join(ROOT, 'extension/dist/pi/agent.js');
const HOST = path.join(ROOT, 'extension/dist/offscreen/pi-host.js');
const fault = process.env.FSB_PI_FAULT ? createRequire(import.meta.url)('./tools/agent-loop-pi-faults.js').overridesFor(process.env.FSB_PI_FAULT) : null;
function source(file) {
  const text = readFileSync(file, 'utf8');
  const rel = path.relative(path.join(ROOT, 'extension'), file).split(path.sep).join('/');
  return fault && fault[rel] ? fault[rel](text) : text;
}
const CEILING = { agent: 256 * 1024, host: 3.5 * 1024 * 1024 };
const EXTENSION_ID = 'fsbtestextensionid';

// ---- scans ------------------------------------------------------------------
// What neither bundle may hold. Third-party code is full of guarded Node and
// browser checks (`typeof process !== "undefined"`), so the realms below are
// what proves those guards hold; the scans catch what no guard can excuse.
const NEWER_THAN_TARGETS = [
  /Promise\.withResolvers/, /Array\.fromAsync/, /\b(Object|Map)\.groupBy/,
  /(?<!this)\.(union|intersection|symmetricDifference|isSubsetOf|isSupersetOf|isDisjointFrom)\(/,
  /\bIterator\.from\b/, /\.toArray\(\)/, /\bRegExp\.escape\b/, /(?<!["'])\bFloat16Array\b(?!["'])/, /\bURL\.parse\(/
];
// (An error message of the OpenAI SDK quotes `import('node:buffer')` in backticks; that is text.)
const NEVER = [/\beval\(/, /new Function\(/, /\brequire\(["']node:/, /(?<!`)\bimport\(["']node:/, /\bfrom\s*["']node:/, /^\s*(import|export)\s/m];
const WORKER_ONLY = [/\bwindow\.[A-Za-z_$]/, /\bdocument\.[A-Za-z_$]/, /\blocalStorage\b/, /\bXMLHttpRequest\b/, /\bprocess\.[a-z]/, /\bBuffer\./];

function hits(code, patterns) {
  return patterns.filter((pattern) => pattern.test(code)).map(String);
}

test('the worker bundle holds nothing a Chrome 116 service worker lacks', () => {
  const code = source(AGENT);
  assert.deepEqual(hits(code, NEVER), []);
  assert.deepEqual(hits(code, NEWER_THAN_TARGETS), []);
  assert.deepEqual(hits(code, WORKER_ONLY), []);
  assert.ok(statSync(AGENT).size <= CEILING.agent, 'agent.js is ' + statSync(AGENT).size + ' bytes, over ' + CEILING.agent);
  assert.match(code, /^\(\(\) => \{/, 'one function, so it adds no top-level names');
});

test('the offscreen bundle holds no eval, no Node import and nothing newer than its targets', () => {
  const code = source(HOST);
  assert.deepEqual(hits(code, NEVER), []);
  assert.deepEqual(hits(code, NEWER_THAN_TARGETS), []);
  assert.ok(statSync(HOST).size <= CEILING.host, 'pi-host.js is ' + statSync(HOST).size + ' bytes, over ' + CEILING.host);
  // pi-ai imports node:fs, node:os and node:path itself only when it finds
  // Node or Bun. That is the one dynamic import in the bundle.
  const dynamic = code.match(/(?<!`)\bimport\(/g) || [];
  assert.equal(dynamic.length, 1, 'one dynamic import');
  assert.match(code, /if \(typeof process !== "undefined" && \(process\.versions\?\.node \|\| process\.versions\?\.bun\)\) \{\s*dynamicImport\(NODE_FS_SPECIFIER\)/, 'and it runs only under Node or Bun');
});

// ---- realms -----------------------------------------------------------------
const SHARED = {
  console, setTimeout, clearTimeout, setInterval, clearInterval, queueMicrotask, structuredClone,
  AbortController, AbortSignal, Event, EventTarget, TextEncoder, TextDecoder, URL, URLSearchParams,
  atob, btoa, performance, crypto
};

function workerRealm() {
  const sandbox = Object.assign({}, SHARED);
  sandbox.self = sandbox;
  const context = vm.createContext(sandbox);
  const before = new Set(Object.getOwnPropertyNames(vm.runInContext('globalThis', context)));
  const started = performance.now();
  vm.runInContext(source(AGENT), context, { filename: 'dist/pi/agent.js' });
  const loadMs = performance.now() - started;
  const after = Object.getOwnPropertyNames(vm.runInContext('globalThis', context)).filter((name) => !before.has(name));
  return { context, global: vm.runInContext('globalThis', context), added: after, loadMs };
}

function offscreenRealm() {
  const sandbox = Object.assign({}, SHARED, {
    fetch, Headers, Request, Response, ReadableStream, WritableStream, TransformStream, Blob, FormData, File,
    navigator: { userAgent: 'Mozilla/5.0 (Macintosh) Chrome/116.0.0.0 Safari/537.36', language: 'en-US' },
    document: { createElement: () => ({}) }, location: { href: 'chrome-extension://' + EXTENSION_ID + '/offscreen/lattice-host.html' }
  });
  sandbox.window = sandbox;
  sandbox.self = sandbox;
  const context = vm.createContext(sandbox);
  vm.runInContext(source(HOST), context, { filename: 'dist/offscreen/pi-host.js' });
  const global = vm.runInContext('globalThis', context);
  assert.equal(typeof global.process, 'undefined', 'the offscreen realm has no process');
  assert.equal(typeof global.Buffer, 'undefined', 'and no Buffer');
  return { context, global };
}

// Two ends of a chrome.runtime port. Messages are copied through JSON, as
// Chrome copies them, and arrive in order: one posted before a disconnect
// arrives before the disconnect does. The end that disconnects hears no
// disconnect of its own.
function portPair(name, sender) {
  const make = () => ({ listeners: { message: [], disconnect: [] }, closed: false });
  const a = make();
  const b = make();
  const wire = (self, other) => ({
    name, sender,
    onMessage: { addListener: (fn) => self.listeners.message.push(fn) },
    onDisconnect: { addListener: (fn) => self.listeners.disconnect.push(fn) },
    postMessage: (message) => {
      if (self.closed) throw new Error('Attempting to use a disconnected port object');
      const copy = JSON.parse(JSON.stringify(message));
      setTimeout(() => { if (!other.gone) for (const fn of other.listeners.message) fn(copy); }, 0);
    },
    disconnect: () => {
      if (self.closed) return;
      self.closed = true;
      self.gone = true;
      other.closed = true;
      setTimeout(() => { for (const fn of other.listeners.disconnect) fn(); }, 0);
    }
  });
  return [wire(a, b), wire(b, a)];
}

// ---- a local provider ---------------------------------------------------------
const sse = (res, events) => {
  res.writeHead(200, { 'content-type': 'text/event-stream' });
  for (const [name, data] of events) res.write((name ? 'event: ' + name + '\n' : '') + 'data: ' + (typeof data === 'string' ? data : JSON.stringify(data)) + '\n\n');
  res.end();
};

// Each format answers the first request with a read_page call and the next
// with text, so one agent run sees a tool call, a result and a final reply.
function provider() {
  const requests = [];
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (chunk) => { body += chunk; });
    req.on('end', () => {
      const parsed = body ? JSON.parse(body) : null;
      const url = req.url.replace(/\?beta=true$/, '');   // the Anthropic SDK adds it
      requests.push({ url, headers: req.headers, body: parsed });
      const turn = requests.filter((r) => r.url === url).length;
      if (url === '/v1/chat/completions') {
        const head = { id: 'c' + turn, object: 'chat.completion.chunk', created: 1, model: 'local-chat' };
        const chunk = (delta, finish) => Object.assign({}, head, { choices: [{ index: 0, delta, finish_reason: finish || null }] });
        const usage = Object.assign({}, head, { choices: [], usage: { prompt_tokens: 40, completion_tokens: 6, total_tokens: 46, prompt_tokens_details: { cached_tokens: 30 } } });
        if (turn === 1) {
          sse(res, [[null, chunk({ role: 'assistant', content: 'Reading.' })],
            [null, chunk({ tool_calls: [{ index: 0, id: 'call_1', type: 'function', function: { name: 'read_page', arguments: '' } }] })],
            [null, chunk({ tool_calls: [{ index: 0, function: { arguments: '{"full":' } }] })],
            [null, chunk({ tool_calls: [{ index: 0, function: { arguments: 'true}' } }] })],
            [null, chunk({}, 'tool_calls')], [null, usage], [null, '[DONE]']]);
        } else {
          sse(res, [[null, chunk({ role: 'assistant', content: 'The page says ' })], [null, chunk({ content: 'hello.' })], [null, chunk({}, 'stop')], [null, usage], [null, '[DONE]']]);
        }
        return;
      }
      if (url === '/v1/messages') {
        const start = ['message_start', { type: 'message_start', message: { id: 'msg_' + turn, type: 'message', role: 'assistant', model: 'local-claude', content: [], stop_reason: null, usage: { input_tokens: 40, output_tokens: 1, cache_read_input_tokens: 30 } } }];
        const stop = (reason) => [['message_delta', { type: 'message_delta', delta: { stop_reason: reason }, usage: { output_tokens: 6 } }], ['message_stop', { type: 'message_stop' }]];
        if (turn === 1) {
          sse(res, [start,
            ['content_block_start', { type: 'content_block_start', index: 0, content_block: { type: 'tool_use', id: 'toolu_1', name: 'read_page', input: {} } }],
            ['content_block_delta', { type: 'content_block_delta', index: 0, delta: { type: 'input_json_delta', partial_json: '{"full": true}' } }],
            ['content_block_stop', { type: 'content_block_stop', index: 0 }]].concat(stop('tool_use')));
        } else {
          sse(res, [start,
            ['content_block_start', { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } }],
            ['content_block_delta', { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'The page says hello.' } }],
            ['content_block_stop', { type: 'content_block_stop', index: 0 }]].concat(stop('end_turn')));
        }
        return;
      }
      if (/^\/v1beta\/models\/[^:]+:streamGenerateContent/.test(url)) {
        const usage = { promptTokenCount: 40, candidatesTokenCount: 6, totalTokenCount: 46 };
        if (turn === 1) {
          sse(res, [[null, { candidates: [{ index: 0, content: { role: 'model', parts: [{ functionCall: { name: 'read_page', args: { full: true } } }] }, finishReason: 'STOP' }], usageMetadata: usage }]]);
        } else {
          sse(res, [[null, { candidates: [{ index: 0, content: { role: 'model', parts: [{ text: 'The page says ' }] } }] }],
            [null, { candidates: [{ index: 0, content: { role: 'model', parts: [{ text: 'hello.' }] }, finishReason: 'STOP' }], usageMetadata: usage }]]);
        }
        return;
      }
      res.writeHead(404, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ error: { message: 'no route ' + url } }));
    });
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve({ server, requests, base: 'http://127.0.0.1:' + server.address().port })));
}

// ---- the whole way ----------------------------------------------------------------
test('both bundles load where they run, and a model call goes worker to port to host to provider and back', async (t) => {
  const worker = workerRealm();
  assert.deepEqual(worker.added, ['FsbPi'], 'the worker bundle adds one global');
  const Pi = worker.global.FsbPi;
  assert.equal(typeof Pi.Agent, 'function');
  assert.equal(typeof Pi.portStreamFn, 'function');
  assert.equal(Pi.version, JSON.parse(readFileSync(path.join(ROOT, 'node_modules/@earendil-works/pi-ai/package.json'), 'utf8')).version);
  t.diagnostic('agent.js evaluated in ' + worker.loadMs.toFixed(1) + ' ms');

  const offscreen = offscreenRealm();
  const Host = offscreen.global.FsbPiHost;
  assert.equal(typeof Host.serve, 'function');

  const local = await provider();
  t.after(() => local.server.close());
  const connect = () => {
    const [workerEnd, hostEnd] = portPair(Pi.PORT_NAME, { id: EXTENSION_ID });
    Host.serve(hostEnd);
    return workerEnd;
  };
  const ask = (request) => Pi.askOverPort(connect, { type: 'model', request }, 2000);

  const cases = [
    { name: 'chat completions', request: { provider: 'custom', id: 'local-chat', baseUrl: local.base + '/v1' }, path: '/v1/chat/completions', api: 'openai-completions' },
    { name: 'Anthropic messages', request: { provider: 'anthropic', id: 'local-claude', baseUrl: local.base }, path: '/v1/messages', api: 'anthropic-messages' },
    { name: 'Google generative AI', request: { provider: 'gemini', id: 'local-gemini', baseUrl: local.base + '/v1beta' }, path: '/v1beta/models/local-gemini:streamGenerateContent?alt=sse', api: 'google-generative-ai' }
  ];
  for (const c of cases) {
    const model = await ask(c.request);
    assert.equal(model.api, c.api, c.name + ': the host picks the format');
    const pages = [];
    const readPage = {
      name: 'read_page', label: 'Read the page', description: 'Returns the text of the page.',
      parameters: { type: 'object', properties: { full: { type: 'boolean' } } },
      execute: async (_id, args) => { pages.push(args); return { content: [{ type: 'text', text: 'ok\nhello' }], details: {} }; }
    };
    const agent = new Pi.Agent({
      initialState: { systemPrompt: 'You are a test.', model, tools: [readPage] },
      streamFn: Pi.portStreamFn({ connect }),
      getApiKey: () => 'test-key-' + c.api,
      toolExecution: 'sequential'
    });
    const deltas = [];
    agent.subscribe((event) => { if (event.type === 'message_update' && event.assistantMessageEvent.type === 'text_delta') deltas.push(event.assistantMessageEvent.delta); });
    // Marked as the pi loop marks what the user says mid-task (ai/agent-loop-pi.js steer).
    await agent.prompt({ role: 'user', content: 'Read the page.', timestamp: Date.now(), fromUser: true });
    const last = agent.state.messages[agent.state.messages.length - 1];
    assert.equal(agent.state.errorMessage, undefined, c.name + ': no error (' + agent.state.errorMessage + ')');
    assert.deepEqual(pages, [{ full: true }], c.name + ': the tool ran once with its arguments');
    assert.equal(last.role, 'assistant');
    assert.equal(last.stopReason, 'stop', c.name + ': the second reply ends the run');
    assert.equal(last.content.filter((b) => b.type === 'text').map((b) => b.text).join(''), 'The page says hello.');
    assert.ok(deltas.join('').endsWith('hello.'), c.name + ': text arrived as deltas');
    assert.ok(last.usage.input + last.usage.cacheRead > 0, c.name + ': usage came back');
    const sent = local.requests.filter((r) => r.url === c.path);
    assert.equal(sent.length, 2, c.name + ': two requests');
    const raw = JSON.stringify(sent[1].body);
    assert.ok(raw.includes('ok\\nhello'), c.name + ': the tool result went back to the provider');
    assert.ok(raw.includes('read_page'), c.name + ': with the tool declared');
    assert.ok(raw.includes('Read the page.') && !raw.includes('fromUser'), c.name + ': the mark of a user message stays in the worker');
    const key = sent[0].headers.authorization || sent[0].headers['x-api-key'] || sent[0].headers['x-goog-api-key'] || '';
    assert.ok(key.includes('test-key-' + c.api), c.name + ': the key went in a header');
  }
});

test('closing the port aborts the provider call', async (t) => {
  const worker = workerRealm();
  const offscreen = offscreenRealm();
  const Pi = worker.global.FsbPi;
  let held = null;
  const server = http.createServer((req, res) => {
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    res.write('data: ' + JSON.stringify({ id: 'x', object: 'chat.completion.chunk', created: 1, model: 'm', choices: [{ index: 0, delta: { role: 'assistant', content: 'Thinking' }, finish_reason: null }] }) + '\n\n');
    held = { req, res, closed: false };
    req.on('close', () => { held.closed = true; });
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => { if (held) held.res.end(); server.close(); });
  const connect = () => {
    const [workerEnd, hostEnd] = portPair(Pi.PORT_NAME, { id: EXTENSION_ID });
    offscreen.global.FsbPiHost.serve(hostEnd);
    return workerEnd;
  };
  const model = await Pi.askOverPort(connect, { type: 'model', request: { provider: 'lmstudio', id: 'slow', baseUrl: 'http://127.0.0.1:' + server.address().port + '/v1' } }, 2000);
  const controller = new AbortController();
  const stream = Pi.portStreamFn({ connect })(model, { messages: [{ role: 'user', content: 'hi', timestamp: Date.now() }] }, { signal: controller.signal, apiKey: '' });
  const seen = [];
  const reading = (async () => { for await (const event of stream) { seen.push(event.type); if (event.type === 'text_delta') controller.abort(); } })();
  await reading;
  const final = await stream.result();
  assert.equal(final.stopReason, 'aborted', final.errorMessage);
  assert.ok(seen.includes('text_delta'));
  for (let i = 0; i < 50 && !(held && held.closed); i += 1) await new Promise((resolve) => setTimeout(resolve, 20));
  assert.ok(held && held.closed, 'the host dropped the HTTP request');
});

test('a refused request names its status in every format', async (t) => {
  const worker = workerRealm();
  const offscreen = offscreenRealm();
  const Pi = worker.global.FsbPi;
  // A body that is not the provider's JSON: Google's client then words the error without the status.
  const server = http.createServer((req, res) => { req.resume(); req.on('end', () => { res.writeHead(400, { 'content-type': 'text/plain' }); res.end('bad thing'); }); });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());
  const base = 'http://127.0.0.1:' + server.address().port;
  const connect = () => {
    const [workerEnd, hostEnd] = portPair(Pi.PORT_NAME, { id: EXTENSION_ID });
    offscreen.global.FsbPiHost.serve(hostEnd);
    return workerEnd;
  };
  for (const [provider, baseUrl] of [['custom', base + '/v1'], ['anthropic', base], ['gemini', base + '/v1beta']]) {
    const model = await Pi.askOverPort(connect, { type: 'model', request: { provider, id: 'refused', baseUrl } }, 2000);
    const stream = Pi.portStreamFn({ connect })(model, { messages: [{ role: 'user', content: 'hi', timestamp: Date.now() }] }, { apiKey: 'k', maxRetries: 0 });
    const final = await stream.result();
    assert.equal(final.stopReason, 'error', provider);
    assert.match(final.errorMessage, /^400\b/, provider + ': the error starts with the status (' + final.errorMessage + ')');
  }
});

// A saved conversation can carry on under another model. pi-ai, inside the
// host, drops the earlier model's reasoning: its signature is only valid for
// that model, and the new one would read the text as part of the reply.
test('a history from another model reaches the new one without that model\'s reasoning', async (t) => {
  const worker = workerRealm();
  const offscreen = offscreenRealm();
  const Pi = worker.global.FsbPi;
  const local = await provider();
  t.after(() => local.server.close());
  const connect = () => {
    const [workerEnd, hostEnd] = portPair(Pi.PORT_NAME, { id: EXTENSION_ID });
    offscreen.global.FsbPiHost.serve(hostEnd);
    return workerEnd;
  };
  const model = await Pi.askOverPort(connect, { type: 'model', request: { provider: 'anthropic', id: 'local-claude', baseUrl: local.base } }, 2000);
  const now = Date.now();
  const usage = { input: 1, output: 1, cacheRead: 0, cacheWrite: 0, totalTokens: 2, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } };
  const messages = [
    { role: 'user', content: 'Task: read the page', timestamp: now },
    { role: 'assistant', provider: 'openai', api: 'openai-completions', model: 'gpt-earlier', stopReason: 'toolUse', usage, timestamp: now,
      content: [{ type: 'thinking', thinking: 'EARLIER-MODEL-REASONING', thinkingSignature: 'sig-from-the-earlier-model' }, { type: 'text', text: 'Reading the page.' }, { type: 'toolCall', id: 'call_1', name: 'read_page', arguments: { full: true } }] },
    { role: 'toolResult', toolCallId: 'call_1', toolName: 'read_page', content: [{ type: 'text', text: 'ok' }], isError: false, timestamp: now },
    { role: 'user', content: 'Task: and now?', timestamp: now }
  ];
  const final = await Pi.portStreamFn({ connect })(model, { systemPrompt: 'You are a test.', messages }, { apiKey: 'k', maxRetries: 0 }).result();
  assert.notEqual(final.stopReason, 'error', final.errorMessage);
  const sent = JSON.stringify(local.requests.find((r) => r.url === '/v1/messages').body);
  assert.ok(!sent.includes('EARLIER-MODEL-REASONING') && !sent.includes('sig-from-the-earlier-model'), 'the earlier model\'s reasoning and its signature are not sent');
  assert.ok(sent.includes('Reading the page.') && sent.includes('read_page') && sent.includes('Task: and now?'), 'its words, its call and the new task are');
});

// Found live: pi's agent runs at thinking level "off", and pi-ai sent that as
// an explicit off (OpenRouter's reasoning effort "none"), so a model that
// reasons when nothing is said about it never did. The host now sends no
// reasoning setting. The model's own reasoning still goes back with its
// replies.
// Gemini replays only a signature that is base64 (pi-ai google-shared.js).
const GEMINI_SIGNATURE = Buffer.from('OWN-SIGNATURE').toString('base64');
function reasoningProvider() {
  const requests = [];
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (chunk) => { body += chunk; });
    req.on('end', () => {
      const url = req.url.replace(/\?beta=true$/, '');
      requests.push({ url, body: body ? JSON.parse(body) : null });
      // Odd requests on a path get a call, even ones the closing text: one pair per case.
      const turn = requests.filter((r) => r.url === url).length;
      if (url === '/v1/chat/completions') {
        const head = { id: 'r' + turn, object: 'chat.completion.chunk', created: 1, model: 'm' };
        const chunk = (delta, finish) => Object.assign({}, head, { choices: [{ index: 0, delta, finish_reason: finish || null }] });
        const usage = Object.assign({}, head, { choices: [], usage: { prompt_tokens: 40, completion_tokens: 6, total_tokens: 46 } });
        if (turn % 2 === 1) {
          sse(res, [[null, chunk({ role: 'assistant', reasoning: 'OWN-REASONING', reasoning_details: [{ type: 'reasoning.text', text: 'OWN-REASONING', format: 'unknown', index: 0 }] })],
            [null, chunk({ tool_calls: [{ index: 0, id: 'call_1', type: 'function', function: { name: 'read_page', arguments: '{"full":true}' } }] })],
            [null, chunk({}, 'tool_calls')], [null, usage], [null, '[DONE]']]);
        } else {
          sse(res, [[null, chunk({ role: 'assistant', content: 'Done.' })], [null, chunk({}, 'stop')], [null, usage], [null, '[DONE]']]);
        }
        return;
      }
      if (url === '/v1/messages') {
        const start = ['message_start', { type: 'message_start', message: { id: 'msg_' + turn, type: 'message', role: 'assistant', model: 'm', content: [], stop_reason: null, usage: { input_tokens: 40, output_tokens: 1 } } }];
        const stop = (reason) => [['message_delta', { type: 'message_delta', delta: { stop_reason: reason }, usage: { output_tokens: 6 } }], ['message_stop', { type: 'message_stop' }]];
        if (turn % 2 === 1) {
          sse(res, [start,
            ['content_block_start', { type: 'content_block_start', index: 0, content_block: { type: 'thinking', thinking: '' } }],
            ['content_block_delta', { type: 'content_block_delta', index: 0, delta: { type: 'thinking_delta', thinking: 'OWN-REASONING' } }],
            ['content_block_delta', { type: 'content_block_delta', index: 0, delta: { type: 'signature_delta', signature: 'OWN-SIGNATURE' } }],
            ['content_block_stop', { type: 'content_block_stop', index: 0 }],
            ['content_block_start', { type: 'content_block_start', index: 1, content_block: { type: 'tool_use', id: 'toolu_1', name: 'read_page', input: {} } }],
            ['content_block_delta', { type: 'content_block_delta', index: 1, delta: { type: 'input_json_delta', partial_json: '{"full": true}' } }],
            ['content_block_stop', { type: 'content_block_stop', index: 1 }]].concat(stop('tool_use')));
        } else {
          sse(res, [start,
            ['content_block_start', { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } }],
            ['content_block_delta', { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'Done.' } }],
            ['content_block_stop', { type: 'content_block_stop', index: 0 }]].concat(stop('end_turn')));
        }
        return;
      }
      if (/^\/v1beta\/models\/[^:]+:streamGenerateContent/.test(url)) {
        const usage = { promptTokenCount: 40, candidatesTokenCount: 6, totalTokenCount: 46 };
        if (turn % 2 === 1) {
          sse(res, [[null, { candidates: [{ index: 0, content: { role: 'model', parts: [{ functionCall: { name: 'read_page', args: { full: true } }, thoughtSignature: GEMINI_SIGNATURE }] }, finishReason: 'STOP' }], usageMetadata: usage }]]);
        } else {
          sse(res, [[null, { candidates: [{ index: 0, content: { role: 'model', parts: [{ text: 'Done.' }] }, finishReason: 'STOP' }], usageMetadata: usage }]]);
        }
        return;
      }
      res.writeHead(404, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ error: { message: 'no route ' + url } }));
    });
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve({ server, requests, base: 'http://127.0.0.1:' + server.address().port })));
}

test('a listed reasoning model reasons at its provider\'s default, and its own reasoning goes back with its reply', async (t) => {
  const worker = workerRealm();
  const offscreen = offscreenRealm();
  const Pi = worker.global.FsbPi;
  const Host = offscreen.global.FsbPiHost;
  const local = await reasoningProvider();
  t.after(() => local.server.close());
  const connect = () => {
    const [workerEnd, hostEnd] = portPair(Pi.PORT_NAME, { id: EXTENSION_ID });
    Host.serve(hostEnd);
    return workerEnd;
  };
  // A listed model that reasons and whose "off" pi-ai would send, in each format.
  const pick = (key, api, prefer) => {
    const table = Host.PROVIDERS[key].table;
    if (table[prefer] && table[prefer].api === api) return prefer;
    return Object.keys(table).find((id) => table[id].api === api && table[id].reasoning === true && !(table[id].thinkingLevelMap && table[id].thinkingLevelMap.off === null));
  };
  const cases = [
    { name: 'OpenRouter chat completions', provider: 'openrouter', id: pick('openrouter', 'openai-completions', 'nvidia/nemotron-3.5-lightning'), base: local.base + '/v1', path: '/v1/chat/completions',
      unset: (body) => ['reasoning', 'reasoning_effort', 'thinking', 'enable_thinking'].filter((field) => field in body),
      replayed: (body) => body.messages.some((m) => m.role === 'assistant' && JSON.stringify(m).includes('OWN-REASONING')) },
    { name: 'Anthropic messages', provider: 'anthropic', id: pick('anthropic', 'anthropic-messages', ''), base: local.base, path: '/v1/messages',
      unset: (body) => ['thinking', 'output_config'].filter((field) => field in body),
      replayed: (body) => body.messages.some((m) => m.role === 'assistant' && Array.isArray(m.content) && m.content.some((b) => b.type === 'thinking' && b.thinking === 'OWN-REASONING' && b.signature === 'OWN-SIGNATURE')) },
    { name: 'OpenRouter Anthropic messages', provider: 'openrouter', id: pick('openrouter', 'anthropic-messages', ''), base: local.base, path: '/v1/messages',
      unset: (body) => ['thinking', 'output_config'].filter((field) => field in body),
      replayed: (body) => body.messages.some((m) => m.role === 'assistant' && Array.isArray(m.content) && m.content.some((b) => b.type === 'thinking' && b.signature === 'OWN-SIGNATURE')) },
    { name: 'Google generative AI', provider: 'gemini', id: pick('gemini', 'google-generative-ai', 'gemini-2.5-flash'), base: local.base + '/v1beta', path: null,
      unset: (body) => (JSON.stringify(body).includes('thinkingConfig') ? ['thinkingConfig'] : []),
      replayed: (body) => body.contents.some((c) => c.role === 'model' && c.parts.some((p) => p.functionCall && p.thoughtSignature === GEMINI_SIGNATURE)) }
  ];
  for (const c of cases) {
    assert.ok(c.id, c.name + ': the tables list a reasoning model');
    const listed = await Pi.askOverPort(connect, { type: 'model', request: { provider: c.provider, id: c.id } }, 2000);
    assert.equal(Host.PROVIDERS[c.provider].table[c.id].reasoning, true, c.name + ': ' + c.id + ' is listed as a reasoning model');
    const model = Object.assign({}, listed, { baseUrl: c.base });   // the local server in place of the provider
    const readPage = {
      name: 'read_page', label: 'Read the page', description: 'Returns the text of the page.',
      parameters: { type: 'object', properties: { full: { type: 'boolean' } } },
      execute: async () => ({ content: [{ type: 'text', text: 'ok\nhello' }], details: {} })
    };
    // As the pi loop starts its agent (ai/agent-loop-pi.js start).
    const agent = new Pi.Agent({
      initialState: { systemPrompt: 'You are a test.', model, thinkingLevel: 'off', tools: [readPage] },
      streamFn: Pi.portStreamFn({ connect }),
      getApiKey: () => 'k',
      toolExecution: 'sequential'
    });
    const from = local.requests.length;
    await agent.prompt('Read the page.');
    assert.equal(agent.state.errorMessage, undefined, c.name + ': no error (' + agent.state.errorMessage + ')');
    const sent = local.requests.slice(from).filter((r) => (c.path ? r.url === c.path : /:streamGenerateContent/.test(r.url)));
    assert.equal(sent.length, 2, c.name + ': two requests');
    for (const request of sent) assert.deepEqual(c.unset(request.body), [], c.name + ': no reasoning setting is sent for ' + c.id);
    assert.ok(c.replayed(sent[1].body), c.name + ': the reasoning of the first reply goes back with it');
  }
});

// Found live: at its default, a model spent all 11,301 tokens of a summary
// (ai/agent-loop-pi.js summarise) on reasoning, and nothing was left to use.
test('a call that asks for no reasoning gets an explicit off, or the lowest level of a model that has no off', async (t) => {
  const Pi = workerRealm().global.FsbPi;
  const Host = offscreenRealm().global.FsbPiHost;
  const local = await reasoningProvider();
  t.after(() => local.server.close());
  const connect = () => {
    const [workerEnd, hostEnd] = portPair(Pi.PORT_NAME, { id: EXTENSION_ID });
    Host.serve(hostEnd);
    return workerEnd;
  };
  const pick = (key, api, off) => {
    const table = Host.PROVIDERS[key].table;
    return Object.keys(table).find((id) => table[id].api === api && table[id].reasoning === true && ((table[id].thinkingLevelMap || {}).off === null) === !off);
  };
  const chat = local.base + '/v1';
  const cases = [
    ['openrouter', 'nvidia/nemotron-3.5-lightning', chat, (body) => assert.deepEqual(body.reasoning, { effort: 'none' })],
    ['openrouter', pick('openrouter', 'openai-completions', false), chat, (body) => assert.ok(body.reasoning && body.reasoning.effort && body.reasoning.effort !== 'none', JSON.stringify(body.reasoning))],
    ['anthropic', pick('anthropic', 'anthropic-messages', true), local.base, (body) => assert.equal(body.thinking.type, 'disabled')],
    ['anthropic', pick('anthropic', 'anthropic-messages', false), local.base, (body) => assert.equal(body.output_config.effort, 'low')],
    ['gemini', 'gemini-2.5-pro', local.base + '/v1beta', (body) => assert.equal(body.generationConfig.thinkingConfig.thinkingBudget, 128)],
    ['lmstudio', 'some-local-model', chat, (body) => assert.deepEqual(['reasoning', 'reasoning_effort', 'thinking'].filter((field) => field in body), [])]
  ];
  for (const [provider, id, baseUrl, check] of cases) {
    assert.ok(id, provider + ': the tables list such a model');
    const listed = await Pi.askOverPort(connect, { type: 'model', request: { provider, id } }, 2000);
    const context = Pi.normalizeContext({ systemPrompt: 'You are a test.', messages: [{ role: 'user', content: 'hi', timestamp: Date.now() }] });
    const reply = await Pi.portStreamFn({ connect })(Object.assign({}, listed, { baseUrl }), context, { apiKey: 'k', maxRetries: 0, maxTokens: 6000, temperature: 0, reasoning: 'off' }).result();
    assert.notEqual(reply.stopReason, 'error', id + ': ' + reply.errorMessage);
    check(local.requests[local.requests.length - 1].body);
  }
});

test('the host answers only this extension, and refuses what it cannot send', async () => {
  const offscreen = offscreenRealm();
  const Host = offscreen.global.FsbPiHost;
  const listeners = [];
  const runtime = { id: EXTENSION_ID, onConnect: { addListener: (fn) => listeners.push(fn) } };
  Host.install(runtime);
  let dropped = false;
  listeners[0]({ name: Host.PORT_NAME, sender: { id: 'another-extension' }, disconnect: () => { dropped = true; }, onMessage: { addListener: () => assert.fail('served a stranger') }, onDisconnect: { addListener: () => {} } });
  assert.ok(dropped, 'a port from another extension is closed at once');
  // A content script and a frame on a page carry the extension's own id, and
  // both have a tab. Neither may spend the user's key: only the worker asks.
  const knock = (sender) => {
    const seen = { dropped: false, served: false };
    listeners[0]({ name: Host.PORT_NAME, sender, disconnect: () => { seen.dropped = true; }, onMessage: { addListener: () => { seen.served = true; } }, onDisconnect: { addListener: () => {} } });
    return seen;
  };
  assert.deepEqual(knock({ id: EXTENSION_ID, tab: { id: 7 }, url: 'https://example.org/' }), { dropped: true, served: false }, 'a content script is closed at once');
  assert.deepEqual(knock({ id: EXTENSION_ID, tab: { id: 7 }, url: 'chrome-extension://' + EXTENSION_ID + '/ui/heads-up.html' }), { dropped: true, served: false }, 'and so is a frame of FSB\'s on a page');
  assert.deepEqual(knock(undefined), { dropped: true, served: false }, 'and a port with no sender');
  assert.deepEqual(knock({ id: EXTENSION_ID }), { dropped: false, served: true }, 'the worker is served');
  assert.deepEqual(knock({ id: EXTENSION_ID, url: 'chrome-extension://' + EXTENSION_ID + '/_generated_background_page.html' }), { dropped: false, served: true });
  let other = false;
  listeners[0]({ name: 'fsb-voice', sender: { id: EXTENSION_ID }, disconnect: () => { other = true; }, onMessage: { addListener: () => { other = true; } }, onDisconnect: { addListener: () => {} } });
  assert.equal(other, false, 'a port of another name is left to its own host');
  assert.throws(() => Host.resolveModel({ provider: 'nope', id: 'm' }), /Unknown provider/);
  assert.throws(() => Host.resolveModel({ provider: 'custom', id: 'm' }), /No endpoint/);
  assert.throws(() => Host.resolveModel({ provider: 'xai', id: '' }), /No model/);
  const listed = Host.resolveModel({ provider: 'openrouter', id: 'nvidia/nemotron-3-ultra-550b-a55b:free' });
  assert.equal(listed.api, 'openai-completions');
  assert.ok(listed.contextWindow > 0, 'a listed model keeps its table facts');
  const xai = Host.resolveModel({ provider: 'xai', id: Object.keys(Host.PROVIDERS.xai.table)[0] });
  assert.equal(xai.api, 'openai-completions', 'xAI goes out as chat completions, as FSB has always sent it');
  assert.equal(xai.compat, undefined, 'without the Responses settings');
  const unlisted = Host.resolveModel({ provider: 'xai', id: 'grok-4-1-fast', contextWindow: 2000000 });
  assert.equal(unlisted.contextWindow, 2000000, 'an unlisted model takes the window FSB knows');
  assert.equal(unlisted.baseUrl, 'https://api.x.ai/v1');
  const local = Host.resolveModel({ provider: 'lmstudio', id: 'qwen', baseUrl: 'http://localhost:1234/v1/chat/completions' });
  assert.equal(local.baseUrl, 'http://localhost:1234/v1', 'an endpoint given with its path is cut back to the base');
});
