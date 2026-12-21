'use strict';

/**
 * Scripted end-to-end harness for the autopilot agent loop.
 *
 * It runs a real loop (the extension's own source files) against a scripted
 * model, a fake `chrome`, a fake page and a virtual clock, so a whole run
 * finishes in milliseconds and every request the loop sends can be inspected.
 *
 * Two loaders run the same scenario:
 *   worker  - a fresh `vm` realm that loads classic scripts the way the service
 *             worker does (shared global scope, `importScripts`, no `require`)
 *   require - CommonJS in the test's own realm, the path the unit tests use
 *
 * The scripted model is strict: an unexpected request or an unused reply fails
 * the scenario. A reply sees only the request it answers, never loop state.
 *
 * The pi engine (ai/agent-loop-pi.js, files: PI_FILES) sends its model calls
 * over a chrome.runtime port to the offscreen document. Here the far end of
 * that port is a scripted host: it answers the model question itself and
 * streams each scripted reply through pi-ai's faux provider, so the loop reads
 * real deltas. Call loadPi() once before the first pi world.
 *
 * Before a trim the pi engine asks the model for a summary. That request is
 * not a step of the run, so it has a queue (model.pushSummary) and a record
 * (model.summaries) of its own. One that was not scripted gets a provider
 * error, and the run then trims without a summary.
 */

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const EXTENSION_ROOT = path.join(__dirname, '..', '..', 'extension');
const LOADERS = ['worker', 'require'];
const WIRES = { openai: 'xai', anthropic: 'anthropic', gemini: 'gemini' };
const KEY_FIELDS = { xai: 'apiKey', openai: 'openaiApiKey', anthropic: 'anthropicApiKey', gemini: 'geminiApiKey', openrouter: 'openrouterApiKey', custom: 'customApiKey' };
const realImmediate = setImmediate;
const scriptCache = new Map();

// The files the autopilot loop needs, in the order background.js loads them.
// The order is read from background.js so the harness follows the real one.
// The old loop (ai/agent-loop.js) and the modules only it used are gone.
// The loop's provider calls universal-provider.js. background.js gets it
// through ai-integration.js and ai-providers.js; the worker loader loads it
// directly (PROVIDER_FILE), and under require loop-provider.js requires it.
const NEXT_LOOP_FILE = 'ai/agent-loop-next.js';
const PI_LOOP_FILE = 'ai/agent-loop-pi.js';
const GUARDED = [NEXT_LOOP_FILE, PI_LOOP_FILE];   // background.js loads these inside a try
const PROVIDER_FILE = 'ai/universal-provider.js';
const BASE_FILES = [
  'ai/lattice-provider-bridge.js', 'ai/lattice-step-emitter.js', 'ai/lattice-runtime-adapter.js', 'ai/tool-definitions.js', 'ai/engine-config.js', 'ai/cost-tracker.js',
  'ai/session-schema.js', 'ai/tool-use-adapter.js', 'ai/screenshot-attachments.js', 'ai/tool-executor.js'
];
const NEXT_FILES = BASE_FILES.concat([NEXT_LOOP_FILE]);
const PI_FILES = BASE_FILES.concat([PI_LOOP_FILE]);

// pi-ai is ESM; its faux provider plays the model for the pi engine.
let faux = null;
async function loadPi() {
  if (!faux) faux = await import('@earendil-works/pi-ai/providers/faux');
  return faux;
}

function readExtension(rel, overrides) {
  const source = fs.readFileSync(path.join(EXTENSION_ROOT, rel), 'utf8');
  const change = overrides && overrides[rel];
  return change ? change(source) : source;
}

// `wanted` in the order background.js loads it. A file background.js does not
// load is an error, unless it is named in `mayBeUnlisted`: those go last.
function importOrder(wanted, mayBeUnlisted) {
  const order = [];
  const re = /importScripts\('([^']+)'\)/g;
  const source = readExtension('background.js');
  let m;
  while ((m = re.exec(source)) !== null) if (wanted.includes(m[1]) && !order.includes(m[1])) order.push(m[1]);
  const missing = wanted.filter((f) => !order.includes(f));
  const unexpected = missing.filter((f) => !(mayBeUnlisted || []).includes(f));
  if (unexpected.length) throw new Error('background.js no longer loads: ' + unexpected.join(', '));
  return order.concat(missing);
}

// Cuts one top-level function out of a source file: from its declaration to the
// first line that is a lone closing brace.
// The conversation store background.js writes answers to.
const conversationLog = require(path.join(EXTENSION_ROOT, 'utils/conversation-log.js'));

function cutFunction(source, name) {
  const start = source.search(new RegExp('^(async )?function ' + name + '\\(', 'm'));
  if (start < 0) throw new Error('function ' + name + ' not found');
  const end = source.indexOf('\n}\n', start);
  if (end < 0) throw new Error('end of function ' + name + ' not found');
  return source.slice(start, end + 2);
}

function clone(value) {
  return value === undefined ? undefined : JSON.parse(JSON.stringify(value));
}

// --------------------------------------------------------------------------
// Virtual clock. Timers fire in due order; time jumps straight to the next one.
// --------------------------------------------------------------------------
function createClock(startAt) {
  let now = startAt || Date.UTC(2026, 0, 5, 12, 0, 0);
  let seq = 0;
  const timers = new Map();
  function add(fn, ms, args, every) {
    const id = ++seq;
    const wait = Math.max(0, Number(ms) || 0);
    timers.set(id, { id, at: now + wait, order: id, fn, args, every: every ? Math.max(1, wait) : 0 });
    return id;
  }
  function nextTimer(oneShotOnly) {
    let best = null;
    for (const t of timers.values()) {
      if (oneShotOnly && t.every) continue;
      if (!best || t.at < best.at || (t.at === best.at && t.order < best.order)) best = t;
    }
    return best;
  }
  return {
    now: () => now,
    setTimeout: (fn, ms, ...args) => add(fn, ms, args, false),
    setInterval: (fn, ms, ...args) => add(fn, ms, args, true),
    clearTimeout: (id) => { timers.delete(id); },
    clearInterval: (id) => { timers.delete(id); },
    pendingOneShots: () => Array.from(timers.values()).filter((t) => !t.every).length,
    // Fires the earliest timer that is due before the next one-shot timer, so
    // intervals tick in between but never keep an otherwise finished run alive.
    fireNext() {
      const oneShot = nextTimer(true);
      if (!oneShot) return false;
      const t = nextTimer(false);
      now = Math.max(now, t.at);
      if (t.every) { t.at = now + t.every; t.order = ++seq; } else timers.delete(t.id);
      t.fn(...t.args);
      return true;
    }
  };
}

function installVirtualDate(scope, clock) {
  const RealDate = scope.Date;
  class VirtualDate extends RealDate {
    constructor(...args) { if (args.length === 0) super(clock.now()); else super(...args); }
    static now() { return clock.now(); }
  }
  scope.Date = VirtualDate;
  return () => { scope.Date = RealDate; };
}

// --------------------------------------------------------------------------
// Reply builders. A turn is provider-neutral; the model converts it to the
// wire shape of the provider under test when it answers.
// --------------------------------------------------------------------------
const turn = (text, calls, extra) => Object.assign({ kind: 'turn', text: text || '', calls: calls || [] }, extra || {});
const say = (text, extra) => turn(text, [], extra);
// A model gives visual_reason with every action, so call() fills one in for the
// tools that require it. Name the field in `args` to choose it, undefined to leave it out.
const REASON = 'Working on the task';
const needsReason = new Set(require('../../extension/ai/tool-definitions.js').TOOL_REGISTRY
  .filter((tool) => (tool.inputSchema.required || []).includes('visual_reason')).map((tool) => tool.name));
const call = (name, args, id) => ({ name, args: Object.assign(needsReason.has(name) ? { visual_reason: REASON } : {}, args), id });
// fail(status, body) is an HTTP error with that response body; fail(undefined, text) is a failed fetch.
const fail = (status, message, extra) => Object.assign({ kind: 'error', status, message: message === undefined ? (typeof status === 'number' ? '' : 'Failed to fetch') : message }, extra || {});
const hang = () => ({ kind: 'hang' });
const after = (ms, reply) => ({ kind: 'after', ms, reply });
const raw = (body) => ({ kind: 'raw', body });

function toWire(provider, t, n) {
  const calls = t.calls.map((c, i) => ({ id: c.id || ('call_' + n + '_' + (i + 1)), name: c.name, args: c.args, rawArguments: c.rawArguments }));
  const usage = t.usage || { input: 1000 + n, output: 50 };
  if (provider === 'anthropic') {
    const content = [];
    if (t.text) content.push({ type: 'text', text: t.text });
    for (const c of calls) content.push({ type: 'tool_use', id: c.id, name: c.name, input: c.args });
    return { id: 'msg_' + n, type: 'message', role: 'assistant', content, stop_reason: t.stop || (calls.length ? 'tool_use' : 'end_turn'), usage: { input_tokens: usage.input, output_tokens: usage.output } };
  }
  if (provider === 'gemini') {
    const parts = [];
    if (t.text) parts.push({ text: t.text });
    for (const c of calls) parts.push({ functionCall: Object.assign({ name: c.name, args: c.args }, t.geminiIds ? { id: c.id } : {}) });
    return { candidates: [{ content: { role: 'model', parts }, finishReason: t.stop || 'STOP' }], usageMetadata: { promptTokenCount: usage.input, candidatesTokenCount: usage.output } };
  }
  const message = { role: 'assistant', content: t.text || null };
  if (calls.length) {
    message.tool_calls = calls.map((c) => ({ id: c.id, type: 'function', function: { name: c.name, arguments: c.rawArguments !== undefined ? c.rawArguments : JSON.stringify(c.args) } }));
  }
  return { id: 'chatcmpl_' + n, choices: [{ index: 0, finish_reason: t.stop || (calls.length ? 'tool_calls' : 'stop'), message }], usage: Object.assign({ prompt_tokens: usage.input, completion_tokens: usage.output }, usage.cached !== undefined ? { prompt_tokens_details: { cached_tokens: usage.cached } } : {}) };
}

// One request body, any wire shape, as a flat list a test can read.
function normalizeRequest(provider, body) {
  const out = { system: '', turns: [], toolNames: [], maxOutput: null };
  const text = (v) => (typeof v === 'string' ? v : (v === null || v === undefined ? '' : JSON.stringify(v)));
  if (provider === 'anthropic') {
    out.system = (body.system || []).map((b) => b.text || '').join('\n');
    out.toolNames = (body.tools || []).map((t) => t.name);
    out.maxOutput = body.max_tokens;
    for (const m of body.messages || []) {
      const blocks = Array.isArray(m.content) ? m.content : [{ type: 'text', text: m.content }];
      out.turns.push({
        role: m.role,
        text: blocks.filter((b) => b.type === 'text').map((b) => b.text).join('\n'),
        calls: blocks.filter((b) => b.type === 'tool_use').map((b) => ({ id: b.id, name: b.name, args: b.input })),
        results: blocks.filter((b) => b.type === 'tool_result').map((b) => ({ id: b.tool_use_id, content: text(Array.isArray(b.content) ? b.content.filter((x) => x.type === 'text').map((x) => x.text).join('\n') : b.content) })),
        images: blocks.reduce((n, b) => n + (b.type === 'image' ? 1 : 0) + (Array.isArray(b.content) ? b.content.filter((x) => x.type === 'image').length : 0), 0)
      });
    }
    return out;
  }
  if (provider === 'gemini') {
    out.system = body.systemInstruction ? body.systemInstruction.parts.map((p) => p.text || '').join('\n') : '';
    out.toolNames = ((body.tools || [])[0] || { functionDeclarations: [] }).functionDeclarations.map((t) => t.name);
    out.maxOutput = body.generationConfig ? body.generationConfig.maxOutputTokens : null;
    let n = 0;
    for (const c of body.contents || []) {
      const parts = c.parts || [];
      out.turns.push({
        role: c.role === 'model' ? 'assistant' : 'user',
        text: parts.filter((p) => typeof p.text === 'string').map((p) => p.text).join('\n'),
        calls: parts.filter((p) => p.functionCall).map((p) => ({ id: p.functionCall.id || ('gemini_' + (++n)), name: p.functionCall.name, args: p.functionCall.args })),
        results: parts.filter((p) => p.functionResponse).map((p) => ({ id: p.functionResponse.id || null, name: p.functionResponse.name, content: text(p.functionResponse.response) })),
        images: parts.filter((p) => p.inlineData).length + parts.reduce((k, p) => k + ((p.functionResponse && p.functionResponse.parts) || []).length, 0)
      });
    }
    return out;
  }
  out.toolNames = (body.tools || []).map((t) => t.function.name);
  out.maxOutput = body.max_completion_tokens !== undefined ? body.max_completion_tokens : body.max_tokens;
  for (const m of body.messages || []) {
    if (m.role === 'system') { out.system += (out.system ? '\n' : '') + text(m.content); continue; }
    const parts = Array.isArray(m.content) ? m.content : null;
    out.turns.push({
      role: m.role === 'tool' ? 'user' : m.role,
      text: m.role === 'tool' ? '' : (parts ? parts.filter((p) => p.type === 'text').map((p) => p.text).join('\n') : text(m.content)),
      calls: (m.tool_calls || []).map((c) => ({ id: c.id, name: c.function.name, args: c.function.arguments })),
      results: m.role === 'tool' ? [{ id: m.tool_call_id, name: m.name, content: text(m.content) }] : [],
      images: parts ? parts.filter((p) => p.type === 'image_url').length : 0
    });
  }
  return out;
}

// One pi request (the context the pi engine sent over the port) in the same
// flat form. A tool result reads as a user turn, as in the chat shape.
function normalizePiRequest(context) {
  const out = { system: '', turns: [], toolNames: [], maxOutput: null };
  const blocks = (m) => (Array.isArray(m.content) ? m.content : [{ type: 'text', text: String(m.content === undefined ? '' : m.content) }]);
  const text = (m) => blocks(m).filter((b) => b && b.type === 'text').map((b) => b.text).join('\n');
  const images = (m) => blocks(m).filter((b) => b && b.type === 'image').length;
  for (const m of (context && context.messages) || []) {
    if (m.role === 'system') {
      out.system += (out.system ? '\n' : '') + text(m);
      for (const tool of m.toolsAdded || []) out.toolNames.push(tool.name);
      continue;
    }
    if (m.role === 'assistant') {
      out.turns.push({ role: 'assistant', text: text(m), calls: blocks(m).filter((b) => b && b.type === 'toolCall').map((b) => ({ id: b.id, name: b.name, args: b.arguments })), results: [], images: 0 });
    } else if (m.role === 'toolResult') {
      out.turns.push({ role: 'user', text: '', calls: [], results: [{ id: m.toolCallId, name: m.toolName, content: text(m), isError: !!m.isError }], images: images(m) });
    } else {
      out.turns.push({ role: 'user', text: text(m), calls: [], results: [], images: images(m) });
    }
  }
  return out;
}

// The request the pi engine makes before a trim, told by its own system prompt (loop-context.js SUMMARY_SYSTEM).
function isSummaryRequest(context) {
  const first = ((context && context.messages) || [])[0];
  return !!first && first.role === 'system' && /^You are a context summarization assistant\./.test(String(first.content));
}

// A chrome.runtime port pair. Messages are copied as JSON and arrive in order,
// including those posted just before a disconnect; a port that disconnected
// hears nothing more, and the other side hears onDisconnect.
function portPair(name, senderId) {
  const make = () => ({ name, sender: { id: senderId }, onMessage: listeners(), onDisconnect: listeners(), closed: false });
  const ends = [make(), make()];
  const link = (from, to) => {
    from.postMessage = (message) => {
      if (from.closed) throw new Error('Attempting to use a disconnected port object');
      const copy = clone(message);
      Promise.resolve().then(() => { if (!to.closed) to.onMessage.fire(copy, to); });
    };
    from.disconnect = () => {
      if (from.closed) return;
      from.closed = true;
      Promise.resolve().then(() => { if (!to.closed) { to.closed = true; to.onDisconnect.fire(to); } });
    };
  };
  link(ends[0], ends[1]);
  link(ends[1], ends[0]);
  return ends;
}

// An event of pi-ai's stream as the offscreen host posts it: deltas without
// the partial message (offscreen/pi-host.js wireEvent).
function wirePiEvent(event) {
  const out = { type: event.type };
  if (typeof event.contentIndex === 'number') out.contentIndex = event.contentIndex;
  if (event.type === 'text_delta' || event.type === 'thinking_delta' || event.type === 'toolcall_delta') out.delta = event.delta;
  if (event.type === 'text_end' || event.type === 'thinking_end') out.content = event.content;
  if (event.type === 'toolcall_start') {
    const block = event.partial && event.partial.content ? event.partial.content[event.contentIndex] : null;
    out.id = block && block.id ? block.id : '';
    out.toolName = block && block.name ? block.name : '';
  }
  if (event.type === 'toolcall_end') out.toolCall = event.toolCall;
  if (event.type === 'done') { out.reason = event.reason; out.message = event.message; }
  if (event.type === 'error') { out.reason = event.reason; out.error = event.error; }
  return out;
}

// --------------------------------------------------------------------------
// The world: clock, fake chrome, fake pages, scripted model, loaded loop code.
// --------------------------------------------------------------------------
// `changed` hears each write as chrome.storage.onChanged would: (changes, areaName).
function storageArea(seed, areaName, changed) {
  const data = Object.assign({}, seed || {});
  const tell = (keys, write) => {
    const changes = {};
    for (const k of keys) changes[k] = { oldValue: k in data ? clone(data[k]) : undefined };
    write();
    for (const k of keys) changes[k].newValue = k in data ? clone(data[k]) : undefined;
    if (changed) changed(changes, areaName);
  };
  const read = (keys) => {
    if (keys === null || keys === undefined) return clone(data);
    if (typeof keys === 'string') return keys in data ? { [keys]: clone(data[keys]) } : {};
    const out = {};
    if (Array.isArray(keys)) { for (const k of keys) if (k in data) out[k] = clone(data[k]); return out; }
    for (const k of Object.keys(keys)) out[k] = k in data ? clone(data[k]) : keys[k];
    return out;
  };
  // Like chrome.storage: a promise, or a callback when one is passed.
  const answer = (value, callback) => (typeof callback === 'function' ? void callback(value) : Promise.resolve(value));
  return {
    data,
    get(keys, callback) { return typeof keys === 'function' ? answer(read(null), keys) : answer(read(keys), callback); },
    set(items, callback) { tell(Object.keys(items || {}), () => Object.assign(data, clone(items))); return answer(undefined, callback); },
    remove(keys, callback) { tell([].concat(keys), () => { for (const k of [].concat(keys)) delete data[k]; }); return answer(undefined, callback); }
  };
}

function listeners() {
  const set = new Set();
  return { addListener: (fn) => set.add(fn), removeListener: (fn) => set.delete(fn), hasListener: (fn) => set.has(fn), fire: (...args) => { for (const fn of Array.from(set)) fn(...args); }, size: () => set.size };
}

function createWorld(options) {
  const opts = Object.assign({ loader: 'worker', provider: 'xai', model: 'grok-4-1-fast', files: NEXT_FILES }, options || {});
  if (!LOADERS.includes(opts.loader)) throw new Error('unknown loader "' + opts.loader + '" (use ' + LOADERS.join(' or ') + ')');
  const clock = createClock(opts.now);
  const world = {
    loader: opts.loader, provider: opts.provider, clock,
    violations: [], lifecycle: [], overlay: [], overlayEnds: [], persisted: [], runtimeMessages: [], cdpCalls: [], cleanups: [],
    logs: [], usage: [], console: [], tabs: new Map(), nextTabId: 100, keepAliveStarts: 0, disposers: [], loadErrors: [], sessions: [], injections: [],
    ports: [], piMessages: [], modelAsks: []
  };
  if (opts.files.includes(PI_LOOP_FILE) && !faux) throw new Error('call loadPi() before creating a pi world');

  // ---- scripted model --------------------------------------------------
  const queue = [];
  const summaryQueue = [];
  const model = world.model = {
    requests: [],
    summaries: [],   // the pi engine's summary requests, in order; `before` is how many requests the run had made
    push(...replies) { queue.push(...replies); return model; },
    pushSummary(...replies) { summaryQueue.push(...replies); return model; },
    remaining: () => queue.length,
    bodies: () => model.requests.map((r) => r.body),
    normalized: () => model.requests.map((r) => (r.pi ? normalizePiRequest(r.body) : normalizeRequest(r.provider, r.body)))
  };
  function answer(spec, request, n) {
    if (typeof spec === 'function') return answer(spec(clone(request.body), n), request, n);
    if (spec.kind === 'after') return new Promise((resolve) => clock.setTimeout(() => resolve(answer(spec.reply, request, n)), spec.ms));
    if (spec.kind === 'hang') return new Promise(() => {});
    if (spec.kind === 'error') {
      // The shape extension/offscreen/lattice-host.js sends for a failed fetch.
      const http = typeof spec.status === 'number';
      const message = http ? request.provider + ' provider failed with ' + spec.status + (spec.message ? ': ' + spec.message : '') : spec.message;
      return Promise.resolve({ ok: false, error: { kind: spec.errorKind || 'fetch_error', message, status: http ? spec.status : undefined, providerError: http && spec.message ? spec.message : undefined } });
    }
    if (spec.kind === 'raw') return Promise.resolve({ ok: true, response: { rawResponse: clone(spec.body) } });
    return Promise.resolve({ ok: true, response: { rawResponse: toWire(request.provider, spec, n) } });
  }
  function handleModelRequest(envelope) {
    const request = { provider: envelope.provider, config: clone(envelope.config), body: clone(envelope.requestBody), mode: envelope.mode, at: clock.now(), requestId: envelope.requestId };
    model.requests.push(request);
    if (queue.length === 0) {
      world.violations.push('unexpected model request #' + model.requests.length);
      return Promise.resolve({ ok: false, error: { kind: 'adapter_error', message: 'scripted model: no reply left', status: 599 } });
    }
    return answer(queue.shift(), request, model.requests.length);
  }

  // ---- the pi engine's offscreen host, scripted ------------------------
  // A reply spec as the faux provider's step: turn, error, hang, after, or a
  // function of the request. `extra.pi` sets fields of the reply message
  // itself (stopReason, rawStopReason, errorMessage).
  // `seen.usage` takes a reply's own `usage`. Faux puts its own estimate on
  // every message; streamPi writes the scripted count over it, by default the
  // same small count the scripted model of the next loop reports.
  function piStep(spec, request, n, seen) {
    const F = faux;
    if (typeof spec === 'function') return piStep(spec(clone(request.body), n), request, n, seen);
    if (spec.kind === 'after') return new Promise((resolve) => clock.setTimeout(() => resolve(piStep(spec.reply, request, n, seen)), spec.ms));
    if (spec.usage) seen.usage = spec.usage;
    if (spec.kind === 'hang') return new Promise(() => {});
    if (spec.kind === 'error') {
      const text = typeof spec.status === 'number' ? spec.status + ': ' + (spec.message || 'request failed') : spec.message;
      return F.fauxAssistantMessage('', Object.assign({ stopReason: 'error', errorMessage: text }, spec.pi || {}));
    }
    if (spec.kind !== 'turn') throw new Error('the pi host cannot play a "' + spec.kind + '" reply');
    const content = [];
    if (spec.thinking) content.push(F.fauxThinking(spec.thinking));
    if (spec.text) content.push(F.fauxText(spec.text));
    spec.calls.forEach((c, i) => content.push(F.fauxToolCall(c.name, c.args, { id: c.id || ('call_' + n + '_' + (i + 1)) })));
    const stopReason = spec.stop || (spec.calls.length ? 'toolUse' : 'stop');
    const message = F.fauxAssistantMessage(content, Object.assign({ stopReason }, spec.pi || {}));
    return Object.assign(message, spec.pi || {});
  }
  async function streamPi(port, message, signal) {
    const request = { provider: opts.provider, pi: true, model: message.model, body: message.context, options: message.options, at: clock.now() };
    const summary = isSummaryRequest(message.context);
    const replies = summary ? summaryQueue : queue;
    if (summary) model.summaries.push(Object.assign(request, { before: model.requests.length })); else model.requests.push(request);
    const n = (summary ? model.summaries : model.requests).length;
    const send = (event) => { try { port.postMessage({ type: 'event', event: wirePiEvent(event) }); } catch (_error) { /* the worker left */ } };
    if (summary && replies.length === 0) {
      send({ type: 'error', reason: 'error', error: faux.fauxAssistantMessage('', { stopReason: 'error', errorMessage: '503: scripted model: no summary was scripted' }) });
      return;
    }
    if (replies.length === 0) {
      world.violations.push('unexpected model request #' + n);
      send({ type: 'error', reason: 'error', error: faux.fauxAssistantMessage('', { stopReason: 'error', errorMessage: '599: scripted model: no reply left' }) });
      return;
    }
    const spec = replies.shift();
    const core = faux.createFauxCore({ api: 'faux', provider: opts.provider });
    const seen = {};
    core.setResponses([() => piStep(spec, request, n, seen)]);
    const events = core.streamSimple(message.model, message.context, Object.assign({}, message.options, { signal }));
    for await (const event of events) {
      if (port.closed) return;
      if (event.type === 'done') {
        const u = seen.usage || { input: 1000 + n, output: 50 };
        event.message.usage = { input: u.input, output: u.output, cacheRead: 0, cacheWrite: 0, totalTokens: u.input + u.output, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } };
      }
      send(event);
      if (event.type === 'done' || event.type === 'error') return;
    }
  }
  function servePi(port) {
    const controller = new AbortController();
    let started = false;
    port.onDisconnect.addListener(() => controller.abort());
    port.onMessage.addListener((message) => {
      if (started || !message) return;
      started = true;
      world.piMessages.push(message.type);
      if (message.type === 'stream') { streamPi(port, message, controller.signal).catch((error) => world.violations.push('pi host: ' + error.message)); return; }
      if (message.type !== 'model') { port.postMessage({ type: 'answer', error: 'Unknown request: ' + message.type }); return; }
      const asked = message.request || {};
      world.modelAsks.push(clone(asked));
      if (opts.piModelError) { port.postMessage({ type: 'answer', error: opts.piModelError }); return; }
      port.postMessage({ type: 'answer', value: Object.assign({
        id: asked.id, name: asked.id, api: 'faux', provider: asked.provider, baseUrl: asked.baseUrl || 'https://faux.test',
        reasoning: false, input: ['text', 'image'], cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
        contextWindow: opts.piContextWindow || asked.contextWindow || 128000, maxTokens: asked.maxTokens || 16384
      }, opts.piModel) });
    });
  }

  // ---- fake page and tabs ----------------------------------------------
  function addTab(spec) {
    const s = spec || {};
    const tab = { id: s.id || world.nextTabId++, url: s.url || 'https://example.test/', title: s.title || 'Example', windowId: 1, active: s.active !== false, status: 'complete' };
    tab.page = Object.assign({ receiver: true, text: 'Example page text', snapshot: '# Example\n- [e1] button "Go"', on: {}, log: [], messages: [] }, s.page || {});
    world.tabs.set(tab.id, tab);
    return tab;
  }
  world.addTab = addTab;
  world.page = (tabId) => world.tabs.get(tabId).page;
  const DEFAULT_ACTIONS = {
    click: (p) => ({ success: true, clicked: p.selector || p.text || null, hadEffect: true, verification: { verified: true, changes: { textContentChanged: true } } }),
    type: (p) => ({ success: true, typed: p.text, actualValue: p.text, hadEffect: true, verification: { verified: true, changes: { valueChanged: true } } }),
    readPage: (p, ctx) => ({ success: true, text: ctx.tab.page.text, charCount: ctx.tab.page.text.length }),
    scroll: () => ({ success: true, scrollY: 600, pageHeight: 4000, atTop: false, atBottom: false, hasMoreBelow: true })
  };
  function getTab(tabId) {
    const tab = world.tabs.get(tabId);
    if (!tab) throw new Error('No tab with id: ' + tabId + '.');
    return tab;
  }
  async function tabMessage(tabId, message) {
    const tab = getTab(tabId);
    tab.page.messages.push(clone(message));
    if (!tab.page.receiver) throw new Error('Could not establish connection. Receiving end does not exist.');
    const ctx = { tab, world, navigate: (url) => { tab.url = url; } };
    if (message.action === 'executeAction') {
      tab.page.log.push({ verb: message.tool, params: clone(message.params), at: clock.now() });
      const handler = tab.page.on[message.tool] || DEFAULT_ACTIONS[message.tool] || (() => ({ success: true }));
      const result = await handler(message.params || {}, ctx);
      return Object.assign({}, result, { tool: message.tool, executionTime: 5 });
    }
    if (message.action === 'getMarkdownSnapshot') {
      if (tab.page.on.getMarkdownSnapshot) return tab.page.on.getMarkdownSnapshot(message.options || {}, ctx);
      return { success: true, markdownSnapshot: tab.page.snapshot, refGeneration: 1, elementCount: 1 };
    }
    if (tab.page.on[message.action]) return tab.page.on[message.action](message, ctx);
    return { success: true };
  }

  // ---- fake chrome -----------------------------------------------------
  const storageChanged = listeners();
  const local = storageArea(Object.assign({ modelProvider: opts.provider, modelName: opts.model, [KEY_FIELDS[opts.provider] || 'apiKey']: 'test-key' }, opts.local || {}), 'local', storageChanged.fire);
  const session = storageArea(opts.session || {}, 'session', storageChanged.fire);
  const chrome = world.chrome = {
    runtime: {
      id: 'fsb-harness', lastError: undefined, onMessage: listeners(),
      getPlatformInfo: (cb) => { if (cb) cb({ os: 'mac' }); },
      sendMessage(message) {
        if (message && message.type === 'lattice-provider-execute') return handleModelRequest(message);
        world.runtimeMessages.push(clone(message));
        return Promise.resolve(undefined);
      },
      connect(info) {
        const name = (info && info.name) || '';
        const [worker, host] = portPair(name, 'fsb-harness');
        world.ports.push({ name, worker, host });
        if (name === 'fsb-pi') servePi(host);
        return worker;
      }
    },
    tabs: {
      onUpdated: listeners(), onRemoved: listeners(),
      async get(tabId) { const t = getTab(tabId); return { id: t.id, url: t.url, title: t.title, windowId: t.windowId, active: t.active, status: t.status }; },
      async query() { return Array.from(world.tabs.values()).map((t) => ({ id: t.id, url: t.url, title: t.title, windowId: t.windowId, active: t.active })); },
      async update(tabId, props) {
        const t = getTab(tabId);
        if (props && props.url) {
          t.url = props.url;
          if (typeof t.page.onNavigate === 'function') t.page.onNavigate(t);
          if (t.page.loadMs > 0) { t.status = 'loading'; clock.setTimeout(() => { t.status = 'complete'; }, t.page.loadMs); }
        }
        if (props && props.active) t.active = true;
        return { id: t.id, url: t.url };
      },
      async create(props) { const t = addTab({ url: (props && props.url) || 'about:blank', active: !!(props && props.active) }); return { id: t.id, url: t.url }; },
      async remove(tabId) { world.tabs.delete(tabId); },
      async goBack(tabId) { getTab(tabId); },
      async goForward(tabId) { getTab(tabId); },
      async reload(tabId) { getTab(tabId); },
      sendMessage: (tabId, message) => new Promise((resolve, reject) => { tabMessage(tabId, message).then(resolve, reject); })
    },
    scripting: {
      async executeScript(details) {
        const tab = getTab(details.target.tabId);
        if (details.files) { world.injections.push({ tabId: tab.id, files: details.files.slice() }); return [{ result: null }]; }
        const handler = tab.page.on.executeScript || (() => ({ success: true, result: 'ok' }));
        return [{ result: await handler(details.args || [], { tab, world }) }];
      }
    },
    storage: { local, session, onChanged: storageChanged },
    windows: { async update() {} }
  };

  // ---- background.js stand-ins the loop calls --------------------------
  const logger = new Proxy({}, { get: (t, key) => (typeof key !== 'string' || key === 'then' ? undefined : (...args) => { world.logs.push({ level: key, args }); }) });
  const activeSessions = world.activeSessions = new Map();
  const lifecycleBus = new EventTarget();
  const hostFakes = {
    chrome,
    automationLogger: logger,
    initializeAnalytics: () => ({ trackUsage: (...args) => world.usage.push(args) }),
    // background.js sends every terminal message to the UI and mirrors it on an
    // in-worker bus, which is how the MCP bridge client hears it.
    fsbAutomationLifecycleBus: lifecycleBus,
    fsbBroadcastAutomationLifecycle: (message) => {
      world.lifecycle.push(Object.assign({ at: clock.now() }, clone(message)));
      if (message && message.action) lifecycleBus.dispatchEvent(new CustomEvent(message.action, { detail: message }));
      return Promise.resolve();
    },
    FsbConversationLog: conversationLog,
    sendSessionStatus: async (tabId, status) => { world.overlay.push(Object.assign({ tabId, at: clock.now() }, clone(status))); },
    setTimeout: clock.setTimeout, clearTimeout: clock.clearTimeout, setInterval: clock.setInterval, clearInterval: clock.clearInterval,
    FSB_LATTICE_RUNTIME_ADAPTER_ENABLED: true   // background.js turns the runtime adapter on
  };
  Object.assign(hostFakes, opts.globals || {});
  const capture = (level) => (...args) => { world.console.push({ level, text: args.map((a) => (typeof a === 'string' ? a : (a && a.message) || JSON.stringify(a))).join(' ') }); };
  const fakeConsole = { log: capture('log'), info: capture('info'), debug: capture('debug'), warn: capture('warn'), error: capture('error') };

  // ---- load the loop's source files ------------------------------------
  const files = importOrder(opts.files, GUARDED);
  world.files = files;
  world.dispose = () => { while (world.disposers.length) world.disposers.pop()(); };
  try {
    loadFiles();
  } catch (error) {
    world.dispose();   // a failed load must not leave the fakes installed
    throw error;
  }
  function loadFiles() {
  if (opts.loader === 'worker') {
    const sandbox = Object.assign({}, hostFakes, {
      console: fakeConsole, EventTarget, Event, CustomEvent: typeof CustomEvent === 'function' ? CustomEvent : undefined,
      AbortController, AbortSignal, URL, URLSearchParams, TextEncoder, TextDecoder, structuredClone, queueMicrotask, performance,
      crypto: { randomUUID: () => require('crypto').randomUUID() }
    });
    const context = vm.createContext(sandbox);
    vm.runInContext('var self = globalThis;', context);
    const loaded = new Set();
    const load = (rel) => {
      if (loaded.has(rel)) return;
      loaded.add(rel);
      const source = readExtension(rel, opts.overrides);
      let script = opts.overrides && opts.overrides[rel] ? null : scriptCache.get(rel);
      if (!script) { script = new vm.Script(source, { filename: 'extension/' + rel }); if (!(opts.overrides && opts.overrides[rel])) scriptCache.set(rel, script); }
      script.runInContext(context);
    };
    sandbox.importScripts = (...rels) => { for (const rel of rels) load(rel); };
    sandbox.__virtualNow = clock.now;
    vm.runInContext('(' + installVirtualDate.toString() + ')(globalThis, { now: __virtualNow }); delete globalThis.__virtualNow;', context);
    load(PROVIDER_FILE);
    for (const rel of files) {
      if (!GUARDED.includes(rel)) { load(rel); continue; }
      try { load(rel); } catch (error) { world.loadErrors.push(error); }   // background.js guards this load
    }
    world.loaded = loaded;
    world.get = (name) => vm.runInContext('typeof ' + name + ' === "undefined" ? undefined : ' + name, context);
    world.evaluate = (source) => vm.runInContext('(' + source + ')', context);
    world.setGlobal = (name, value) => { sandbox[name] = value; };
    world.globalNames = () => Array.from(new Set(Object.keys(sandbox).concat(vm.runInContext('Object.getOwnPropertyNames(globalThis)', context))));
  } else {
    const exportsByName = {};
    const cache = new Map();
    const saved = {};
    const hostGlobals = Object.assign({}, hostFakes, { console: fakeConsole });
    for (const key of Object.keys(hostGlobals)) { saved[key] = Object.getOwnPropertyDescriptor(globalThis, key); globalThis[key] = hostGlobals[key]; }
    const before = new Set(Object.getOwnPropertyNames(globalThis));
    world.disposers.push(installVirtualDate(globalThis, clock));
    world.disposers.push(() => {
      for (const key of Object.getOwnPropertyNames(globalThis)) if (!before.has(key)) delete globalThis[key];
      for (const key of Object.keys(saved)) { if (saved[key]) Object.defineProperty(globalThis, key, saved[key]); else delete globalThis[key]; }
    });
    const loadCjs = (file) => {
      if (cache.has(file)) return cache.get(file).exports;
      const module = { exports: {} };
      cache.set(file, module);
      const rel = path.relative(EXTENSION_ROOT, file).split(path.sep).join('/');
      const wrapper = vm.runInThisContext('(function (exports, require, module, __filename, __dirname) {' + readExtension(rel, opts.overrides) + '\n})', { filename: file });
      const localRequire = (request) => (request.startsWith('.') ? loadCjs(path.resolve(path.dirname(file), request)) : require(request));
      wrapper.call(module.exports, module.exports, localRequire, module, file, path.dirname(file));
      return module.exports;
    };
    for (const rel of files) {
      try { Object.assign(exportsByName, loadCjs(path.join(EXTENSION_ROOT, rel))); } catch (error) { if (!GUARDED.includes(rel)) throw error; world.loadErrors.push(error); }
    }
    world.loaded = new Set(Array.from(cache.keys()).map((f) => path.relative(EXTENSION_ROOT, f).split(path.sep).join('/')));
    world.get = (name) => (name in exportsByName ? exportsByName[name] : globalThis[name]);
    world.evaluate = (source) => new Function('__scope', 'with (__scope) { return (' + source + '); }')(new Proxy(exportsByName, { has: (t, k) => typeof k === 'string' && k in t }));
    world.setGlobal = (name, value) => { globalThis[name] = value; };
    world.globalNames = () => Object.getOwnPropertyNames(globalThis).filter((k) => !before.has(k));
  }
  }

  // ---- today's session and options shapes (background.js handleStartAutomation)
  const background = readExtension('background.js', opts.overrides);
  world.cut = (name) => world.evaluate(cutFunction(background, name));
  world.persistSession = async (sessionId, sess) => { world.persisted.push({ sessionId, status: sess.status, at: clock.now() }); await session.set({ ['session_' + sessionId]: { sessionId, task: sess.task, tabId: sess.tabId, status: sess.status, startTime: sess.startTime, conversationId: sess.conversationId || null, commandCount: sess.commandCount || 1 } }); };
  world.endSessionOverlays = async (sess, reason) => { world.overlayEnds.push({ tabId: sess.tabId, reason, at: clock.now() }); };
  world.cleanupSession = async (sessionId, cleanupOptions) => {
    const sess = activeSessions.get(sessionId);
    world.cleanups.push({ sessionId, at: clock.now() });
    if (sess) {
      sess.isTerminating = true;
      if (sess._stopAbortController) { sess._stopAbortController.abort(); sess._stopAbortController = null; }
      if (!(cleanupOptions && cleanupOptions.preserveFinalOverlay)) await world.endSessionOverlays(sess, 'cleanup');
    }
    const attachments = world.get('FsbScreenshotAttachments');
    if (attachments && typeof attachments.discard === 'function') attachments.discard(sessionId);
    activeSessions.delete(sessionId);
    await session.remove('session_' + sessionId);
  };
  world.executeCDPToolDirect = async (request, tabId) => {
    world.cdpCalls.push({ tool: request && request.tool, params: clone(request && request.params), tabId });
    const handler = opts.cdp || (() => ({ success: true }));
    return handler(request, tabId, world);
  };
  world.newSession = (spec) => {
    const s = spec || {};
    const sessionId = s.sessionId || ('session_' + clock.now() + (activeSessions.size ? '_' + activeSessions.size : ''));
    const tabId = s.tabId || Array.from(world.tabs.keys())[0];
    const sessionData = Object.assign({
      task: s.task || 'Do the task', tabId, originalTabId: tabId, status: 'running', startTime: clock.now(),
      maxIterations: s.maxIterations || 100, actionHistory: [], stateHistory: [], failedAttempts: {}, failedActionDetails: {},
      lastDOMHash: null, lastDOMSignals: null, stuckCounter: 0, consecutiveNoProgressCount: 0, iterationCount: 0,
      urlHistory: [], lastUrl: null, actionSequences: [], sequenceRepeatCount: {}, allowedTabs: s.allowedTabs || [tabId],
      tabHistory: [], navigationMessage: '', animatedActionHighlights: true, conversationId: s.conversationId || null,
      commandCount: 1, commands: [s.task || 'Do the task'], domSettings: { domOptimization: true, maxDOMElements: 2000, prioritizeViewport: true },
      totalCost: 0, totalInputTokens: 0, totalOutputTokens: 0
    }, s.agentId ? { agentId: s.agentId } : {}, s.extra || {});
    activeSessions.set(sessionId, sessionData);
    world.sessions.push(sessionId);
    return sessionId;
  };
  world.loopOptions = (sessionId, extra) => Object.assign({
    activeSessions, persistSession: world.persistSession, sendSessionStatus: hostFakes.sendSessionStatus,
    endSessionOverlays: world.endSessionOverlays, cleanupSession: world.cleanupSession,
    startKeepAlive: () => { world.keepAliveStarts += 1; }, executeCDPToolDirect: world.executeCDPToolDirect,
    handleDataTool: null, signInOnLoginPage: async () => null
  }, extra || {});
  world.startNext = (spec) => {
    const sessionId = world.newSession(spec);
    const options = world.loopOptions(sessionId, Object.assign({ source: (spec && spec.source) || undefined }, spec && spec.options));
    world.started = Promise.resolve(world.get('FsbLoop').run(sessionId, options));
    return sessionId;
  };
  world.startPi = (spec) => {
    const sessionId = world.newSession(spec);
    const options = world.loopOptions(sessionId, Object.assign({ source: (spec && spec.source) || undefined }, spec && spec.options));
    world.started = Promise.resolve(world.get('FsbPiLoop').run(sessionId, options));
    return sessionId;
  };
  // What background.js handleStopAutomation does to a live session.
  world.userStop = async (sessionId) => {
    const sess = activeSessions.get(sessionId);
    if (!sess) return false;
    sess.status = 'stopped';
    // The pi engine's unread messages go back with the stop's terminal message.
    const pi = world.get('FsbPiLoop');
    const unread = pi && typeof pi.takeUnread === 'function' ? pi.takeUnread(sessionId) : [];
    await world.endSessionOverlays(sess, 'stopped');
    await world.cleanupSession(sessionId);
    hostFakes.fsbBroadcastAutomationLifecycle(Object.assign({ action: 'automationComplete', sessionId, tabId: sess.tabId, conversationId: sess.conversationId || null, historySessionId: sessionId, outcome: 'stopped', reason: 'user_stopped', stopped: true }, unread.length ? { unread } : {}));
    return true;
  };

  // Runs until nothing is scheduled any more. Real ticks let promise chains
  // drain; virtual timers fire one at a time in between.
  world.run = async (limit) => {
    let fired = 0;
    for (;;) {
      await new Promise((resolve) => realImmediate(resolve));
      if (clock.fireNext()) { if (++fired > (limit || 20000)) throw new Error('virtual clock: run did not settle after ' + fired + ' timers'); continue; }
      await new Promise((resolve) => realImmediate(resolve));
      if (clock.pendingOneShots() === 0) return fired;
    }
  };
  world.terminals = (sessionId) => world.lifecycle.filter((m) => (!sessionId || m.sessionId === sessionId) && (m.action === 'automationComplete' || m.action === 'automationError'));
  world.actions = (tabId) => world.page(tabId || Array.from(world.tabs.keys())[0]).log.map((entry) => entry.verb);
  // Scripted-model strictness: every reply used, no request left unanswered.
  world.problems = () => world.violations.concat(queue.length ? ['unused scripted replies: ' + queue.length] : [], summaryQueue.length ? ['unused scripted summaries: ' + summaryQueue.length] : []);
  return world;
}

module.exports = {
  EXTENSION_ROOT, LOADERS, WIRES, BASE_FILES, NEXT_LOOP_FILE, NEXT_FILES, PI_LOOP_FILE, PI_FILES, createWorld, createClock, cutFunction, readExtension, importOrder,
  normalizeRequest, normalizePiRequest, portPair, loadPi, toWire, clone, turn, say, call, fail, hang, after, raw
};
