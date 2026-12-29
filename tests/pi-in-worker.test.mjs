// The autopilot's engine in one worker, as Safari runs it.
//
// Chrome keeps the two pi bundles apart: the agent loop's half in the service
// worker (dist/pi/agent.js) and the provider calls in its offscreen document
// (dist/offscreen/pi-host.js), with a chrome.runtime port between them
// (tests/pi-bundles.test.mjs). Safari has no such document, so its build loads
// both into the worker (scripts/build-safari.mjs) and the loop joins them with
// a pair of ports of its own (utils/port-pair.js, ai/agent-loop-pi.js).
//
// Here that worker is one realm with no window, no document and no process.
// The shipped files load in the order Safari's worker loads them, and the
// loop's own `connect`, cut from its source, opens every port:
//
// - nothing but the three globals is added, and the host leaves a page's port alone;
// - a model call goes the whole way in each of the three stream formats;
// - Stop ends the provider request;
// - with no host in the worker a call says so at once and opens nothing.
//
// Run: node tests/pi-in-worker.test.mjs (after npm run build when the sources change).

import assert from 'node:assert/strict';
import test from 'node:test';
import http from 'node:http';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { readWorkerSource } from './helpers/worker-source.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const source = (rel) => readFileSync(path.join(ROOT, 'extension', rel), 'utf8');
const EXTENSION_ID = 'fsbtestextensionid';
// What Safari's worker loads, in its order: the pair is inlined ahead of
// background.js, the host is loaded as the worker starts, and the loop
// (ai/agent-loop-pi.js, which background.js loads) then loads its bundle.
const LOADS = ['utils/port-pair.js', 'dist/offscreen/pi-host.js', 'dist/pi/agent.js'];

// The loop's `connect`, as shipped: from its declaration to the line that closes it.
function shippedConnect() {
  const loop = source('ai/agent-loop-pi.js');
  const from = loop.indexOf('  const connect = () => {\n');
  const to = loop.indexOf('\n  };\n', from);
  assert.ok(from > 0 && to > from, 'ai/agent-loop-pi.js declares connect');
  const text = loop.slice(from, to + 5);
  assert.ok(text.includes('root.FsbPortPair.create(Pi.PORT_NAME)') && text.includes('chrome.runtime.connect({ name: Pi.PORT_NAME })'));
  return '(function (root, Pi) {\n' + text + '\n  return connect;\n})(globalThis, globalThis.FsbPi)';
}

/**
 * Safari's worker: one realm for both bundles, with what a service worker has
 * and nothing of a page or of Node. `without` leaves files out; `platform`
 * stands for utils/platform-adapter.js.
 */
function workerRealm({ without = [], platform = { id: 'safari', caps: { builtInAI: true, offscreen: false } } } = {}) {
  const connects = [];
  const listeners = [];
  const sandbox = {
    console, setTimeout, clearTimeout, setInterval, clearInterval, queueMicrotask, structuredClone,
    AbortController, AbortSignal, Event, EventTarget, TextEncoder, TextDecoder, URL, URLSearchParams,
    atob, btoa, performance, crypto,
    fetch, Headers, Request, Response, ReadableStream, WritableStream, TransformStream, Blob, FormData, File,
    navigator: { userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.5 Safari/605.1.15', language: 'en-US' },
    chrome: {
      runtime: {
        id: EXTENSION_ID,
        onConnect: { addListener: (fn) => listeners.push(fn) },
        connect: (info) => { connects.push(info); throw new Error('nobody answers a runtime port here'); }
      }
    },
    FsbPlatform: platform
  };
  sandbox.self = sandbox;
  const context = vm.createContext(sandbox);
  const global = vm.runInContext('globalThis', context);
  const before = new Set(Object.getOwnPropertyNames(global));
  for (const rel of LOADS) if (!without.includes(rel)) vm.runInContext(source(rel), context, { filename: rel });
  const added = Object.getOwnPropertyNames(global).filter((name) => !before.has(name)).sort();
  return { context, global, added, connects, listeners, connect: vm.runInContext(shippedConnect(), context, { filename: 'ai/agent-loop-pi.js (connect)' }) };
}

// ---- a local provider: each format answers a read_page call, then text ------------------
const sse = (res, events) => {
  res.writeHead(200, { 'content-type': 'text/event-stream' });
  for (const [name, data] of events) res.write((name ? 'event: ' + name + '\n' : '') + 'data: ' + (typeof data === 'string' ? data : JSON.stringify(data)) + '\n\n');
  res.end();
};

function provider() {
  const requests = [];
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (chunk) => { body += chunk; });
    req.on('end', () => {
      const url = req.url.replace(/\?beta=true$/, '');   // the Anthropic SDK adds it
      requests.push({ url, headers: req.headers, body: body ? JSON.parse(body) : null });
      const turn = requests.filter((r) => r.url === url).length;
      if (url === '/v1/chat/completions') {
        const head = { id: 'c' + turn, object: 'chat.completion.chunk', created: 1, model: 'local-chat' };
        const chunk = (delta, finish) => Object.assign({}, head, { choices: [{ index: 0, delta, finish_reason: finish || null }] });
        const usage = Object.assign({}, head, { choices: [], usage: { prompt_tokens: 40, completion_tokens: 6, total_tokens: 46 } });
        sse(res, turn === 1
          ? [[null, chunk({ role: 'assistant', content: '' })],
            [null, chunk({ tool_calls: [{ index: 0, id: 'call_1', type: 'function', function: { name: 'read_page', arguments: '{"full":true}' } }] })],
            [null, chunk({}, 'tool_calls')], [null, usage], [null, '[DONE]']]
          : [[null, chunk({ role: 'assistant', content: 'The page says ' })], [null, chunk({ content: 'hello.' })], [null, chunk({}, 'stop')], [null, usage], [null, '[DONE]']]);
        return;
      }
      if (url === '/v1/messages') {
        const start = ['message_start', { type: 'message_start', message: { id: 'msg_' + turn, type: 'message', role: 'assistant', model: 'local-claude', content: [], stop_reason: null, usage: { input_tokens: 40, output_tokens: 1 } } }];
        const stop = (reason) => [['message_delta', { type: 'message_delta', delta: { stop_reason: reason }, usage: { output_tokens: 6 } }], ['message_stop', { type: 'message_stop' }]];
        sse(res, turn === 1
          ? [start, ['content_block_start', { type: 'content_block_start', index: 0, content_block: { type: 'tool_use', id: 'toolu_1', name: 'read_page', input: {} } }],
            ['content_block_delta', { type: 'content_block_delta', index: 0, delta: { type: 'input_json_delta', partial_json: '{"full": true}' } }],
            ['content_block_stop', { type: 'content_block_stop', index: 0 }]].concat(stop('tool_use'))
          : [start, ['content_block_start', { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } }],
            ['content_block_delta', { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'The page says hello.' } }],
            ['content_block_stop', { type: 'content_block_stop', index: 0 }]].concat(stop('end_turn')));
        return;
      }
      if (/^\/v1beta\/models\/[^:]+:streamGenerateContent/.test(url)) {
        const usage = { promptTokenCount: 40, candidatesTokenCount: 6, totalTokenCount: 46 };
        sse(res, turn === 1
          ? [[null, { candidates: [{ index: 0, content: { role: 'model', parts: [{ functionCall: { name: 'read_page', args: { full: true } } }] }, finishReason: 'STOP' }], usageMetadata: usage }]]
          : [[null, { candidates: [{ index: 0, content: { role: 'model', parts: [{ text: 'The page says hello.' }] }, finishReason: 'STOP' }], usageMetadata: usage }]]);
        return;
      }
      res.writeHead(404, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ error: { message: 'no route ' + url } }));
    });
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve({ server, requests, base: 'http://127.0.0.1:' + server.address().port })));
}

test('both bundles and the pair load into one worker, and only the worker itself reaches the host', () => {
  const worker = workerRealm();
  assert.deepEqual(worker.added, ['FsbPi', 'FsbPiHost', 'FsbPortPair'], 'three globals, and neither bundle leaks a name into the other');
  for (const name of ['window', 'document', 'process', 'Buffer', 'require', 'module']) assert.equal(typeof worker.global[name], 'undefined', 'the worker has no ' + name);
  assert.equal(worker.global.FsbPi.PORT_NAME, worker.global.FsbPiHost.PORT_NAME, 'both halves name the port alike');

  // In a worker the host finds chrome.runtime and listens there too. Nothing
  // of FSB's asks it that way in Safari, and a page must not be able to: a
  // content script or a frame of FSB's on a page could spend the user's key.
  assert.equal(worker.listeners.length, 1, 'the host registered for runtime ports');
  const knock = (sender) => {
    const seen = { dropped: false, served: false };
    worker.listeners[0]({ name: 'fsb-pi', sender, disconnect: () => { seen.dropped = true; }, onMessage: { addListener: () => { seen.served = true; } }, onDisconnect: { addListener: () => {} } });
    return seen;
  };
  const refused = { dropped: true, served: false };
  assert.deepEqual(knock({ id: EXTENSION_ID, tab: { id: 3 }, url: 'https://example.org/' }), refused, 'a content script');
  assert.deepEqual(knock({ id: EXTENSION_ID, tab: { id: 3 }, url: 'safari-web-extension://0A1B2C3D/ui/heads-up.html' }), refused, 'the bar\'s frame on a page');
  assert.deepEqual(knock({ id: EXTENSION_ID, tab: { id: 9 }, url: 'safari-web-extension://0A1B2C3D/ui/control_panel.html' }), refused, 'the Control Panel, which is a tab');
  assert.deepEqual(knock({ id: 'another-extension' }), refused, 'another extension');
});

test('a model call goes loop to pair to host to provider and back, in each format, without a runtime port', async (t) => {
  const worker = workerRealm();
  const Pi = worker.global.FsbPi;
  const local = await provider();
  t.after(() => local.server.close());

  const end = worker.connect();
  assert.deepEqual([end.name, typeof end.postMessage, typeof end.disconnect], ['fsb-pi', 'function', 'function'], 'connect gives the loop one end of a pair');
  end.disconnect();

  const cases = [
    { name: 'chat completions', request: { provider: 'custom', id: 'local-chat', baseUrl: local.base + '/v1' }, path: '/v1/chat/completions', api: 'openai-completions' },
    { name: 'Anthropic messages', request: { provider: 'anthropic', id: 'local-claude', baseUrl: local.base }, path: '/v1/messages', api: 'anthropic-messages' },
    { name: 'Google generative AI', request: { provider: 'gemini', id: 'local-gemini', baseUrl: local.base + '/v1beta' }, path: '/v1beta/models/local-gemini:streamGenerateContent?alt=sse', api: 'google-generative-ai' }
  ];
  for (const c of cases) {
    const model = await Pi.askOverPort(worker.connect, { type: 'model', request: c.request }, 2000);
    assert.equal(model.api, c.api, c.name + ': the host names the model');
    const pages = [];
    const agent = new Pi.Agent({
      initialState: {
        systemPrompt: 'You are a test.', model,
        tools: [{
          name: 'read_page', label: 'Read the page', description: 'Returns the text of the page.',
          parameters: { type: 'object', properties: { full: { type: 'boolean' } } },
          execute: async (_id, args) => { pages.push(args); return { content: [{ type: 'text', text: 'ok\nhello' }], details: {} }; }
        }]
      },
      streamFn: Pi.portStreamFn({ connect: worker.connect }),
      getApiKey: () => 'test-key-' + c.api,
      toolExecution: 'sequential'
    });
    await agent.prompt({ role: 'user', content: 'Read the page.', timestamp: Date.now(), fromUser: true });
    const last = agent.state.messages[agent.state.messages.length - 1];
    assert.equal(agent.state.errorMessage, undefined, c.name + ': no error (' + agent.state.errorMessage + ')');
    assert.deepEqual(JSON.parse(JSON.stringify(pages)), [{ full: true }], c.name + ': the tool ran once with its arguments');
    assert.equal(last.stopReason, 'stop', c.name + ': the second reply ends the run');
    assert.equal(last.content.filter((b) => b.type === 'text').map((b) => b.text).join(''), 'The page says hello.');
    const sent = local.requests.filter((r) => r.url === c.path);
    assert.equal(sent.length, 2, c.name + ': two requests reached the provider');
    assert.ok(JSON.stringify(sent[1].body).includes('ok\\nhello'), c.name + ': the tool result went back');
    const key = sent[0].headers.authorization || sent[0].headers['x-api-key'] || sent[0].headers['x-goog-api-key'] || '';
    assert.ok(key.includes('test-key-' + c.api), c.name + ': the key went in a header');
  }
  assert.deepEqual(worker.connects, [], 'chrome.runtime.connect was never called');
});

test('Stop ends the provider request', async (t) => {
  const worker = workerRealm();
  const Pi = worker.global.FsbPi;
  let held = null;
  const server = http.createServer((req, res) => {
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    res.write('data: ' + JSON.stringify({ id: 'x', object: 'chat.completion.chunk', created: 1, model: 'm', choices: [{ index: 0, delta: { role: 'assistant', content: 'Thinking' }, finish_reason: null }] }) + '\n\n');
    held = { res, closed: false };
    req.on('close', () => { held.closed = true; });
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => { if (held) held.res.end(); server.close(); });
  const model = await Pi.askOverPort(worker.connect, { type: 'model', request: { provider: 'lmstudio', id: 'slow', baseUrl: 'http://127.0.0.1:' + server.address().port + '/v1' } }, 2000);
  const controller = new AbortController();
  const stream = Pi.portStreamFn({ connect: worker.connect })(model, { messages: [{ role: 'user', content: 'hi', timestamp: Date.now() }] }, { signal: controller.signal, apiKey: '' });
  const seen = [];
  for await (const event of stream) { seen.push(event.type); if (event.type === 'text_delta') controller.abort(); }
  const final = await stream.result();
  assert.equal(final.stopReason, 'aborted', final.errorMessage);
  assert.ok(seen.includes('text_delta'), 'the reply had begun');
  for (let i = 0; i < 50 && !(held && held.closed); i += 1) await new Promise((resolve) => setTimeout(resolve, 20));
  assert.ok(held && held.closed, 'the host dropped the HTTP request');
  assert.deepEqual(worker.connects, []);
});

test('with no host in the worker a call says that the autopilot did not load, and opens nothing', async () => {
  const worker = workerRealm({ without: ['dist/offscreen/pi-host.js'] });
  const Pi = worker.global.FsbPi;
  assert.deepEqual(worker.added, ['FsbPi', 'FsbPortPair']);
  const text = 'The autopilot did not load. Reload FSB and try again.';
  assert.throws(() => worker.connect(), (error) => error.message === text);
  await assert.rejects(Pi.askOverPort(worker.connect, { type: 'model', request: { provider: 'xai', id: 'grok-4-1-fast' } }, 2000), (error) => error.message === text);
  const model = { id: 'm', api: 'openai-completions', provider: 'custom', baseUrl: 'http://127.0.0.1:9/v1' };
  const final = await Pi.portStreamFn({ connect: worker.connect })(model, { messages: [{ role: 'user', content: 'hi', timestamp: Date.now() }] }, {}).result();
  assert.deepEqual([final.stopReason, final.errorMessage], ['error', text]);
  assert.deepEqual(worker.connects, [], 'no port went to a page that does not exist');
});

test('where the browser has an offscreen document the call goes over a runtime port, as before', () => {
  // Chrome: its worker never loads the pair or the host.
  const chrome = workerRealm({ without: ['utils/port-pair.js', 'dist/offscreen/pi-host.js'], platform: { id: 'chrome', caps: { builtInAI: true, offscreen: true } } });
  assert.throws(() => chrome.connect(), /nobody answers a runtime port here/, 'the stand-in for chrome.runtime.connect was reached');
  assert.equal(JSON.stringify(chrome.connects), '[{"name":"fsb-pi"}]');
  // A context with no adapter at all (the suites that cut the loop out) goes the same way.
  const bare = workerRealm({ without: ['utils/port-pair.js', 'dist/offscreen/pi-host.js'], platform: null });
  assert.throws(() => bare.connect(), /nobody answers a runtime port here/);
  assert.equal(JSON.stringify(bare.connects), '[{"name":"fsb-pi"}]');
});

test('Safari\'s build puts the pair and the host into the worker ahead of the loop', () => {
  const build = readFileSync(path.join(ROOT, 'scripts', 'build-safari.mjs'), 'utf8');
  assert.match(build, /path: 'utils\/port-pair\.js',/, 'the pair is inlined');
  assert.match(build, /const WORKER_LOADS = \[\s*\{\s*path: 'dist\/offscreen\/pi-host\.js',/, 'the host is loaded as the worker starts');
  const loop = source('ai/agent-loop-pi.js');
  assert.ok(loop.includes("if (!root.FsbPi) importScripts('dist/pi/agent.js');"), 'the loop loads its bundle itself, on every browser');
  for (const file of ['background.js', 'ai/agent-loop-pi.js']) {
    const text = file === 'background.js' ? readWorkerSource() : source(file);
    assert.ok(!/importScripts\([^)]*(port-pair|offscreen\/pi-host)/.test(text), file + ' loads neither the pair nor the host: Chrome\'s worker never has them');
  }
});
