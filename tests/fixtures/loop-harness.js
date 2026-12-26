'use strict';

/**
 * Scripted end-to-end harness for the autopilot agent loop.
 *
 * It runs the real loop (the extension's own source files) against a scripted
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
 * The loop (ai/agent-loop-pi.js) sends its model calls
 * over a chrome.runtime port to the offscreen document. Here the far end of
 * that port is a scripted host: it answers the model question itself and
 * streams each scripted reply through pi-ai's faux provider, so the loop reads
 * real deltas. Call loadPi() once before the first world.
 *
 * Before a trim the loop asks the model for a summary. That request is
 * not a step of the run, so it has a queue (model.pushSummary) and a record
 * (model.summaries) of its own. One that was not scripted gets a provider
 * error, and the run then trims without a summary. The short title of a long
 * task goes the same way: model.pushTitle, model.titles, and a provider error
 * when none was scripted, which leaves the task without one.
 *
 * alert(), confirm(), prompt() and "Leave site?" stop a page until somebody
 * answers: world.ask(tabId, type, message) puts one up and resolves with the
 * answer world.answer(tabId, accepted) gives. Meanwhile nothing sent to the
 * page is heard. A page with `unsaved: true` asks "Leave site?" before it goes
 * to another address. FSB hears of them through chrome.debugger, as in Chrome
 * (extension/utils/dialog-watch.js), until world.loseDebugger().
 */

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const EXTENSION_ROOT = path.join(__dirname, '..', '..', 'extension');
const LOADERS = ['worker', 'require'];
const KEY_FIELDS = { xai: 'apiKey', openai: 'openaiApiKey', anthropic: 'anthropicApiKey', gemini: 'geminiApiKey', openrouter: 'openrouterApiKey', custom: 'customApiKey' };
const realImmediate = setImmediate;
const scriptCache = new Map();

// The files the autopilot loop needs, in the order background.js loads them.
// The order is read from background.js so the harness follows the real one.
const PI_LOOP_FILE = 'ai/agent-loop-pi.js';
const GUARDED = [PI_LOOP_FILE];   // background.js loads it inside a try
const BASE_FILES = [
  'ai/lattice-runtime-adapter.js', 'ai/universal-provider.js', 'ai/tool-definitions.js', 'ai/engine-config.js', 'ai/cost-tracker.js',
  'ai/session-schema.js', 'ai/screenshot-attachments.js', 'ai/tool-executor.js'
];
const PI_FILES = BASE_FILES.concat([PI_LOOP_FILE]);

// pi-ai is ESM; its faux provider plays the model.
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
// Reply builders. A turn is provider-neutral; piStep turns it into the message
// pi-ai's faux provider plays.
// --------------------------------------------------------------------------
const turn = (text, calls, extra) => Object.assign({ kind: 'turn', text: text || '', calls: calls || [] }, extra || {});
const say = (text, extra) => turn(text, [], extra);
// A model gives visual_reason with every action, so call() fills one in for the
// tools that require it. Name the field in `args` to choose it, undefined to leave it out.
const REASON = 'Working on the task';
const needsReason = new Set(require('../../extension/ai/tool-definitions.js').TOOL_REGISTRY
  .filter((tool) => (tool.inputSchema.required || []).includes('visual_reason')).map((tool) => tool.name).concat('settings'));
const call = (name, args, id) => ({ name, args: Object.assign(needsReason.has(name) ? { visual_reason: REASON } : {}, args), id });
// fail(status, body) is an HTTP error with that text; fail(undefined, text) is a failed fetch.
const fail = (status, message, extra) => Object.assign({ kind: 'error', status, message: message === undefined ? (typeof status === 'number' ? '' : 'Failed to fetch') : message }, extra || {});
const hang = () => ({ kind: 'hang' });
const after = (ms, reply) => ({ kind: 'after', ms, reply });

// One request (the context the loop sent over the port) as a flat list a test
// can read. A tool result reads as a user turn.
function normalizeRequest(context) {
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

// The requests a run makes beside its steps, told by their own system prompts:
// the summary before a trim (loop-context.js SUMMARY_SYSTEM) and the title of a
// long task (agent-loop-pi.js titleFor).
const ASIDES = [['summary', /^You are a context summarization assistant\./], ['title', /^Summarize this browser automation task in under 10 words\./]];
function asideOf(context) {
  const first = ((context && context.messages) || [])[0];
  const found = first && first.role === 'system' ? ASIDES.find(([, opening]) => opening.test(String(first.content))) : null;
  return found ? found[0] : null;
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
  const opts = Object.assign({ loader: 'worker', provider: 'xai', model: 'grok-4-1-fast', files: PI_FILES }, options || {});
  if (!LOADERS.includes(opts.loader)) throw new Error('unknown loader "' + opts.loader + '" (use ' + LOADERS.join(' or ') + ')');
  const clock = createClock(opts.now);
  const world = {
    loader: opts.loader, provider: opts.provider, clock,
    violations: [], lifecycle: [], overlay: [], overlayEnds: [], persisted: [], runtimeMessages: [], cdpCalls: [], cleanups: [],
    logs: [], usage: [], console: [], tabs: new Map(), nextTabId: 100, keepAliveStarts: 0, disposers: [], loadErrors: [], sessions: [], injections: [],
    ports: [], piMessages: [], modelAsks: []
  };
  if (opts.files.includes(PI_LOOP_FILE) && !faux) throw new Error('call loadPi() before creating a world');

  // ---- scripted model --------------------------------------------------
  const queue = [];
  const asides = { summary: [], title: [] };
  const model = world.model = {
    requests: [],
    summaries: [],   // the summary requests, in order; `before` is how many requests the run had made
    push(...replies) { queue.push(...replies); return model; },
    titles: [],      // the title requests, the same way
    pushSummary(...replies) { asides.summary.push(...replies); return model; },
    pushTitle(...replies) { asides.title.push(...replies); return model; },
    remaining: () => queue.length,
    bodies: () => model.requests.map((r) => r.body),
    normalized: () => model.requests.map((r) => normalizeRequest(r.body))
  };
  // ---- the offscreen host, scripted --------------------------------------
  // A reply spec as the faux provider's step: turn, error, hang, after, or a
  // function of the request. `extra.pi` sets fields of the reply message
  // itself (stopReason, rawStopReason, errorMessage).
  // `seen.usage` takes a reply's own `usage`, with a `cost` as pi-ai sends it. Faux puts its own estimate on
  // every message; streamPi writes the scripted count over it, by default a
  // small one.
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
    const request = { provider: opts.provider, model: message.model, body: message.context, options: message.options, at: clock.now() };
    const aside = asideOf(message.context);
    const replies = aside ? asides[aside] : queue;
    const record = aside === 'summary' ? model.summaries : (aside === 'title' ? model.titles : model.requests);
    record.push(aside ? Object.assign(request, { before: model.requests.length }) : request);
    const n = record.length;
    const send = (event) => { try { port.postMessage({ type: 'event', event: wirePiEvent(event) }); } catch (_error) { /* the worker left */ } };
    if (aside && replies.length === 0) {
      send({ type: 'error', reason: 'error', error: faux.fauxAssistantMessage('', { stopReason: 'error', errorMessage: '503: scripted model: no ' + aside + ' was scripted' }) });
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
        event.message.usage = { input: u.input, output: u.output, cacheRead: 0, cacheWrite: 0, totalTokens: u.input + u.output, cost: Object.assign({ input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0, totalFromProvider: false }, u.cost) };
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
    const windowId = s.windowId || 1;
    const index = Number.isInteger(s.index) ? s.index : Array.from(world.tabs.values()).filter((t) => t.windowId === windowId).length;
    const tab = { id: s.id || world.nextTabId++, url: s.url || 'https://example.test/', title: s.title || 'Example', windowId, index, active: s.active !== false, pinned: s.pinned === true, status: 'complete' };
    tab.page = Object.assign({ receiver: true, text: 'Example page text', snapshot: '# Example\n- [e1] button "Go"', on: {}, log: [], messages: [] }, s.page || {});
    world.tabs.set(tab.id, tab);
    return tab;
  }
  world.addTab = addTab;
  // A tab comes forward in its window, as chrome.tabs.update({ active: true })
  // or a click on the tab does: the others go behind, and onActivated fires.
  function activate(tab) {
    for (const other of world.tabs.values()) if (other.windowId === tab.windowId) other.active = other === tab;
    chrome.tabs.onActivated.fire({ tabId: tab.id, windowId: tab.windowId });
  }
  world.activate = (tabId) => activate(world.tabs.get(tabId));
  world.opened = [];          // what chrome.tabs.create was asked for
  world.focusedWindow = 1;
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
  // ---- the browser's own boxes -----------------------------------------
  world.debuggerHeld = true;
  const debuggerSays = (tabId, method, params) => { if (world.debuggerHeld) chrome.debugger.onEvent.fire({ tabId }, method, params); };
  world.ask = (tabId, type, message, defaultPrompt) => {
    const tab = getTab(tabId);
    let reply = null;
    const answered = new Promise((resolve) => { reply = resolve; });
    tab.page.box = { answered, reply };
    debuggerSays(tabId, 'Page.javascriptDialogOpening', { url: tab.url, message: message || '', type, hasBrowserHandler: true, defaultPrompt: defaultPrompt || '' });
    return answered;
  };
  world.answer = (tabId, accepted, userInput) => {
    const { page } = getTab(tabId);
    const box = page.box;
    if (!box) throw new Error('no box is open on tab ' + tabId);
    page.box = null;
    debuggerSays(tabId, 'Page.javascriptDialogClosed', { result: accepted, userInput: userInput || '' });
    box.reply(accepted);
  };
  world.loseDebugger = () => {
    world.debuggerHeld = false;
    for (const tabId of world.tabs.keys()) chrome.debugger.onDetach.fire({ tabId }, 'canceled_by_user');
  };
  // What is sent to a page that stands still is heard after the answer, or
  // never, when the page has left by then.
  async function heard(tab) {
    const from = tab.page.documents || 0;
    while (tab.page.box) await tab.page.box.answered;
    if ((tab.page.documents || 0) !== from) throw new Error('A listener indicated an asynchronous response by returning true, but the message channel closed before a response was received');
  }
  // To another address, or the same one again. The tab says that it is
  // loading, and to where, while its page asks "Leave site?".
  function go(tab, url) {
    const commit = () => {
      tab.url = url;
      tab.page.documents = (tab.page.documents || 0) + 1;
      if (typeof tab.page.onNavigate === 'function') tab.page.onNavigate(tab);
      if (tab.page.loadMs > 0) { tab.status = 'loading'; clock.setTimeout(() => { tab.status = 'complete'; }, tab.page.loadMs); }
    };
    if (!tab.page.unsaved) { commit(); return; }
    Object.assign(tab, { status: 'loading', pendingUrl: url });
    world.ask(tab.id, 'beforeunload').then((leaves) => {
      Object.assign(tab, { status: 'complete', pendingUrl: undefined });
      if (!leaves) return;
      tab.page.unsaved = false;
      commit();
    });
  }

  async function tabMessage(tabId, message) {
    const tab = getTab(tabId);
    tab.page.messages.push(clone(message));
    if (tab.page.box) await heard(tab);
    if (!tab.page.receiver) throw new Error('Could not establish connection. Receiving end does not exist.');
    const ctx = { tab, world, navigate: (url) => { tab.url = url; } };
    if (message.action === 'executeAction') {
      tab.page.log.push({ verb: message.tool, params: clone(message.params), at: clock.now() });
      const handler = tab.page.on[message.tool] || DEFAULT_ACTIONS[message.tool] || (() => ({ success: true }));
      const result = await handler(message.params || {}, ctx);
      return Object.assign({}, result, { tool: message.tool, executionTime: 5 });
    }
    if (message.action === 'getOutline') {
      if (tab.page.on.getOutline) return tab.page.on.getOutline(message.options || {}, ctx);
      return { success: true, outline: tab.page.snapshot, mode: 'outline', refGeneration: 1, elementCount: 1, totalElements: 1, truncated: false };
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
      onUpdated: listeners(), onRemoved: listeners(), onActivated: listeners(),
      async get(tabId) {
        const t = getTab(tabId);
        return Object.assign({ id: t.id, url: t.url, title: t.title, windowId: t.windowId, index: t.index, active: t.active, pinned: t.pinned, status: t.status }, t.pendingUrl ? { pendingUrl: t.pendingUrl } : {});
      },
      async query() { return Array.from(world.tabs.values()).map((t) => ({ id: t.id, url: t.url, title: t.title, windowId: t.windowId, active: t.active, pinned: t.pinned })); },
      async update(tabId, props) {
        const t = getTab(tabId);
        if (props && props.url) go(t, props.url);
        if (props && props.active) activate(t);
        return { id: t.id, url: t.url, windowId: t.windowId };
      },
      async create(props) {
        const p = props || {};
        world.opened.push(clone(p));
        const t = addTab({ url: p.url || 'about:blank', active: false, windowId: p.windowId, index: p.index });
        if (p.active) activate(t);
        return { id: t.id, url: t.url };
      },
      async remove(tabId) { world.tabs.delete(tabId); },
      async goBack(tabId) { const t = getTab(tabId); if (t.page.back) go(t, t.page.back); },
      async goForward(tabId) { getTab(tabId); },
      async reload(tabId) { getTab(tabId); },
      sendMessage: (tabId, message) => new Promise((resolve, reject) => { tabMessage(tabId, message).then(resolve, reject); })
    },
    scripting: {
      async executeScript(details) {
        const tab = getTab(details.target.tabId);
        if (tab.page.box) await heard(tab);
        if (details.files) { world.injections.push({ tabId: tab.id, files: details.files.slice() }); return [{ result: null }]; }
        const handler = tab.page.on.executeScript || (() => ({ success: true, result: 'ok' }));
        return [{ result: await handler(details.args || [], { tab, world }) }];
      }
    },
    storage: { local, session, onChanged: storageChanged },
    debugger: { onEvent: listeners(), onDetach: listeners(), async sendCommand() { return {}; } },
    windows: {
      async update(windowId, props) { if (props && props.focused) world.focusedWindow = windowId; },
      async get(windowId) { return { id: windowId, focused: world.focusedWindow === windowId }; }
    }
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
      maxIterations: s.maxIterations || 100, actionHistory: [], iterationCount: 0,
      lastUrl: null, allowedTabs: s.allowedTabs || [tabId], animatedActionHighlights: true, conversationId: s.conversationId || null,
      commandCount: 1, commands: [s.task || 'Do the task'],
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
  world.startPi = (spec) => {
    const sessionId = world.newSession(spec);
    const options = world.loopOptions(sessionId, Object.assign({ source: (spec && spec.source) || undefined }, spec && spec.options));
    world.started = Promise.resolve(world.get('FsbPiLoop').run(sessionId, options));
    return sessionId;
  };
  // What background.js handleStopAutomation does to a live session.
  world.userStop = async (sessionId, options) => {
    const sess = activeSessions.get(sessionId);
    if (!sess) return false;
    sess.status = 'stopped';
    sess.quiet = !!(options && options.quiet);
    // The loop's unread messages go back with the stop's terminal message.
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
  world.problems = () => world.violations.concat(queue.length ? ['unused scripted replies: ' + queue.length] : [], Object.keys(asides).filter((kind) => asides[kind].length).map((kind) => 'unused scripted replies for a ' + kind + ': ' + asides[kind].length));
  return world;
}

module.exports = {
  EXTENSION_ROOT, LOADERS, BASE_FILES, PI_LOOP_FILE, PI_FILES, createWorld, createClock, cutFunction, readExtension, importOrder,
  normalizeRequest, portPair, loadPi, clone, turn, say, call, fail, hang, after
};
