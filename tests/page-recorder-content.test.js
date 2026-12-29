'use strict';

// Content-side page recorder: masking, filtering, batching/acks, back-pressure,
// settle + keyframes, heavy-page policy, reconnect and re-injection. Runs the
// real extension/content/page-recorder.js in a vm sandbox with a fake capture
// kit and a fake runtime port.

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const SOURCE = fs.readFileSync(path.join(__dirname, '..', 'extension', 'content', 'page-recorder.js'), 'utf8');
const recorderApi = require('../extension/utils/mcp-session-recorder.js');

const tick = (ms = 0) => new Promise((resolve) => setTimeout(resolve, ms));

function makeElement(attrs, extra) {
  return Object.assign({
    nodeType: 1,
    tagName: 'INPUT',
    getAttribute(name) { return Object.prototype.hasOwnProperty.call(attrs, name) ? attrs[name] : null; },
    labels: (extra && extra.labels) || []
  }, extra || {});
}

function makeKit(log, options) {
  const opts = options || {};
  return {
    createRecorder(config) {
      let seq = 0;
      let current = null;
      const emit = () => {
        if (!current) return;
        const chunk = { seq: seq++, t0: current[0].t, t1: current[current.length - 1].t, keyframe: current[0].type === 'ext:dom-snapshot', events: current };
        current = null;
        config.onChunk(chunk);
      };
      const recorder = {
        transport: {
          send(type, payload) {
            if (type === 'ext:dom-snapshot') emit();
            (current = current || []).push({ t: config.now(), type, payload });
            log.sent.push({ type, payload });
          },
          flush: emit
        },
        mark(kind, data) { log.marks.push({ kind, data }); },
        overlay(payload) { log.overlays.push(payload); },
        flush: emit
      };
      log.recorder = recorder;
      return recorder;
    },
    createCapture(config) {
      log.captureConfig = config;
      const capture = {
        start() {
          log.starts += 1;
          const html = opts.snapshotHtml || '<p>page</p>';
          config.transport.send('ext:dom-snapshot', { html, streamSessionId: 's' + log.starts, snapshotId: log.starts });
        },
        stop() { log.stops += 1; config.transport.flush(); },
        pause() { log.pauses += 1; },
        getNodeId(el) { return el && el.__nid ? el.__nid : null; },
        emitMutations(mutations) { config.transport.send('ext:dom-mutations', { mutations, streamSessionId: 's', snapshotId: 1 }); }
      };
      log.capture = capture;
      return capture;
    },
    STREAM: { SNAPSHOT: 'ext:dom-snapshot', MUTATIONS: 'ext:dom-mutations' }
  };
}

function createSandbox(options) {
  const opts = options || {};
  const log = { posted: [], ports: [], marks: [], overlays: [], sent: [], starts: 0, stops: 0, pauses: 0 };
  const runtime = {
    id: 'ext-id',
    connect() {
      const port = {
        posted: [],
        onMessage: portEvent(),
        onDisconnect: portEvent(),
        postMessage(message) { port.posted.push(JSON.parse(JSON.stringify(message))); log.posted.push(message); },
        disconnect() { port.disconnected = true; },
        deliver(message) { port.onMessage.listeners.forEach((fn) => fn(message)); },
        drop() { port.onDisconnect.listeners.forEach((fn) => fn()); }
      };
      log.ports.push(port);
      return port;
    }
  };
  function portEvent() {
    return {
      listeners: [],
      addListener(fn) { this.listeners.push(fn); },
      removeListener(fn) { this.listeners = this.listeners.filter(listener => listener !== fn); }
    };
  }
  const windowListeners = {};
  // Unref'd timers: the recorder polls the overlay on an interval and the
  // test process must still be able to exit.
  const unref = (handle) => { if (handle && typeof handle.unref === 'function') handle.unref(); return handle; };
  const sandbox = {
    console,
    setTimeout: (fn, ms) => unref(setTimeout(fn, ms)),
    clearTimeout,
    setInterval: (fn, ms) => unref(setInterval(fn, ms)),
    clearInterval,
    Promise, JSON, Math, Date, Object, Array, Map, Set, RegExp, String, Number,
    chrome: { runtime },
    location: { origin: 'https://shop.example', pathname: '/checkout', href: 'https://shop.example/checkout?token=x' },
    document: {
      contentType: 'text/html',
      readyState: 'complete',
      body: {},
      documentElement: {},
      addEventListener() {},
      removeEventListener() {}
    },
    window: {
      addEventListener(name, fn) { (windowListeners[name] = windowListeners[name] || []).push(fn); },
      removeEventListener(name, fn) { windowListeners[name] = windowListeners[name].filter(listener => listener !== fn); }
    },
    performance: { timeOrigin: 1_700_000_000_000, now: () => Date.now() - 1_700_000_000_000 + (opts.clockSkew || 0) },
    MutationObserver: class { constructor(cb) { log.activity = cb; } observe() {} disconnect() {} }
  };
  sandbox.globalThis = sandbox;
  sandbox.FsbPageCaptureKit = makeKit(log, opts);
  vm.createContext(sandbox);
  const load = () => vm.runInContext(SOURCE, sandbox, { filename: 'page-recorder.js' });
  load();
  return { sandbox, log, load, runtime, windowListeners };
}

function startConfig(extra) {
  return Object.assign({
    type: 'start',
    recordingId: 'rec_1',
    trackId: 'primary',
    segment: 0,
    patterns: recorderApi.SENSITIVE_FIELD_PATTERNS,
    limits: { batchMs: 5, keyframeMinGapMs: 0, settleQuietMs: 10, settleMaxMs: 200 }
  }, extra || {});
}

test('says hello with only origin and path, then waits for the host', () => {
  const { log } = createSandbox();
  const hello = log.ports[0].posted[0];
  assert.equal(hello.type, 'hello');
  assert.equal(hello.href, 'https://shop.example/checkout');
  assert.equal(hello.resume, null);
  assert.equal(log.starts, 0);
});

test('starts capture with cssom styles, masking, and FSB overlays skipped', async () => {
  const { log } = createSandbox();
  log.ports[0].deliver(startConfig());
  const config = log.captureConfig;
  assert.equal(config.styleMode, 'cssom');
  assert.equal(config.maskInputs, true);
  assert.equal(typeof config.maskInputFn, 'function');
  // Recording-sized limits: the kit's relay defaults would drop whole
  // stylesheets from any snapshot over about 819 KiB.
  assert.equal(config.snapshotBudgetBytes, 4 * 1024 * 1024);
  assert.equal(config.messageLimitBytes, 8 * 1024 * 1024);
  const overlay = { closest: (selector) => (selector === '[data-fsb-overlay]' ? {} : null) };
  const pageNode = { closest: () => null };
  assert.equal(config.skipElement(overlay), true);
  assert.equal(config.skipElement(pageNode), false);
  await tick(20);
  const batch = log.ports[0].posted.find((m) => m.type === 'batch');
  assert.ok(batch, 'the first snapshot is posted as a batch');
  assert.equal(batch.chunks[0].keyframe, true);
  assert.equal(batch.chunks[0].trackId, 'primary');
});

test('page dialogs are never recorded: the interceptor stays off and dialog events are dropped', () => {
  const { sandbox, log } = createSandbox();
  log.ports[0].deliver(startConfig());
  assert.equal(sandbox.__phantomStreamDisableDialogInterceptor, true,
    'set before capture starts, so the kit does not wrap alert, confirm and prompt in the page');
  const sentBefore = log.sent.length;
  log.captureConfig.transport.send('ext:dom-dialog', { dialog: { type: 'prompt', result: 'my-passphrase', state: 'closed' } });
  assert.equal(log.sent.length, sentBefore, 'a dialog event, real or faked by the page, never reaches the recorder');
  assert.ok(!JSON.stringify(log.sent).includes('my-passphrase'));
});

test('masks sensitive fields and keeps ordinary typed text', () => {
  const { sandbox } = createSandbox();
  const t = sandbox.__fsbPageRecorder._test;
  const mask = (attrs, extra) => t.maskInputValue('secret 42', makeElement(attrs, extra));
  assert.equal(mask({ type: 'password' }), '****** **');
  assert.equal(mask({ type: 'text', name: 'cc-number' }), '****** **');
  assert.equal(mask({ type: 'text', autocomplete: 'one-time-code' }), '****** **');
  assert.equal(mask({ type: 'text', id: 'paymentPin' }), '****** **');
  assert.equal(mask({ type: 'text' }, { labels: [{ textContent: 'Security code' }] }), '****** **');
  assert.equal(mask({ type: 'text', name: 'shipping-address' }), 'secret 42');
  assert.equal(mask({ type: 'text', name: 'opinion' }), 'secret 42', 'pin needs token boundaries');
});

test('masking follows a field’s current inline and computed text security before content scripts load', () => {
  const { sandbox } = createSandbox();
  const mask = field => sandbox.__fsbPageRecorder._test.maskInputValue('sample', field);
  const style = value => ({ getPropertyValue: key => key === '-webkit-text-security' ? value : '' });
  const input = makeElement({ type: 'text' }, { style: style('disc') });
  const textarea = makeElement({}, { tagName: 'TEXTAREA' });
  let css = 'square';
  sandbox.window.getComputedStyle = field => style(field === textarea ? css : 'none');
  assert.equal(mask(input), '******');
  assert.equal(mask(textarea), '******');
  css = 'none';
  assert.equal(mask(textarea), 'sample');
  sandbox.FSB = { isSecretField: field => field === textarea };
  assert.equal(mask(textarea), '******', 'loaded content scripts supply the shared guard');
  assert.equal(mask(makeElement({ type: 'text', name: 'paymentPin' })), '******');
});

test('default patterns stay in sync with the MCP session recorder', () => {
  const { sandbox } = createSandbox();
  const defaults = sandbox.__fsbPageRecorder._test.DEFAULT_PATTERNS;
  assert.equal(defaults.target.source, recorderApi.SENSITIVE_FIELD_PATTERNS.target.source);
  assert.equal(defaults.target.flags, recorderApi.SENSITIVE_FIELD_PATTERNS.target.flags);
  assert.equal(defaults.pinToken.source, recorderApi.SENSITIVE_FIELD_PATTERNS.pinToken.source);
  assert.equal(defaults.pinToken.flags, recorderApi.SENSITIVE_FIELD_PATTERNS.pinToken.flags);
});

test('drops FSB data-fsb-* attribute ops and redacts quoted caption text', () => {
  const { sandbox } = createSandbox();
  const t = sandbox.__fsbPageRecorder._test;
  const payload = { mutations: [
    { op: 'attr', nid: '1', attr: 'data-fsb-id', val: 'e12' },
    { op: 'attr', nid: '1', attr: 'class', val: 'open' },
    { op: 'add', parentNid: 'body', html: '<div></div>' }
  ] };
  const kept = t.stripFsbAttributeOps('ext:dom-mutations', payload).mutations;
  assert.deepEqual(kept.map((op) => op.attr || op.op), ['class', 'add']);
  assert.equal(t.redactQuoted('Typing "hunter2" into the password box'), 'Typing "…" into the password box');
  assert.equal(t.redactQuoted('Clicking “Place order”'), 'Clicking “…”');
});

test('acks clear unacked batches; heavy back-pressure pauses then keyframes', async () => {
  const { log } = createSandbox();
  log.ports[0].deliver(startConfig({ limits: { batchMs: 5, pauseUnackedBytes: 50, keyframeMinGapMs: 0 } }));
  await tick(20);
  assert.equal(log.pauses, 1, 'over the unacked limit the capture pauses');
  assert.ok(log.marks.some((m) => m.kind === 'gap' && m.data.reason === 'backpressure'));
  const port = log.ports[0];
  const startsBefore = log.starts;
  port.posted.filter((m) => m.type === 'batch').forEach((m) => port.deliver({ type: 'ack', seq: m.seq }));
  assert.equal(log.starts, startsBefore + 1, 'draining takes a fresh keyframe');
});

test('a full copy and the changes behind it do not count as back-pressure', async () => {
  // A copy just under the capture budget used to trip the pause limit as soon as
  // the page changed, and draining took another full copy: again and again.
  const limits = createSandbox().sandbox.__fsbPageRecorder._state.limits;
  const full = createSandbox({ snapshotHtml: 'x'.repeat(limits.captureSnapshotBudgetBytes - 1000) });
  full.log.ports[0].deliver(startConfig({ limits: { batchMs: 5 } }));
  await tick(20);
  full.log.capture.emitMutations([{ op: 'text', nid: '1', text: 'y'.repeat(300 * 1024) }]);
  full.log.recorder.flush();
  await tick(20);
  const port = full.log.ports[0];
  const batches = port.posted.filter((m) => m.type === 'batch');
  assert.ok(batches.length >= 2, 'the copy and the changes were both sent before an ack');
  assert.equal(full.log.pauses, 0);
  batches.forEach((m) => port.deliver({ type: 'ack', seq: m.seq }));
  assert.equal(full.log.starts, 1, 'no second full copy');
});

test('settles after the page goes quiet, marks it, and keyframes', async () => {
  const { log } = createSandbox();
  log.ports[0].deliver(startConfig());
  await tick(20);
  const startsBefore = log.starts;
  log.ports[0].deliver({ type: 'settle', actionId: 'call-7' });
  await tick(150);
  const settled = log.marks.find((m) => m.kind === 'action-settled');
  assert.ok(settled);
  assert.equal(settled.data.actionId, 'call-7');
  assert.equal(log.starts, startsBefore + 1);
});

test('skips keyframes that would land too soon after the last one', async () => {
  const { log } = createSandbox();
  log.ports[0].deliver(startConfig({ limits: { batchMs: 5, keyframeMinGapMs: 60_000, settleQuietMs: 10 } }));
  await tick(20);
  const startsBefore = log.starts;
  log.ports[0].deliver({ type: 'settle', actionId: 'a' });
  await tick(150);
  assert.equal(log.starts, startsBefore, 'small diffs within the gap reuse the last keyframe');
  log.ports[0].deliver({ type: 'keyframe', force: true });
  assert.equal(log.starts, startsBefore + 1, 'a forced keyframe always runs');
});

test('heavy first snapshots turn keyframes off; huge ones fall back to markers only', async () => {
  const heavy = createSandbox({ snapshotHtml: 'x'.repeat(2000) });
  heavy.log.ports[0].deliver(startConfig({ limits: { batchMs: 5, heavySnapshotBytes: 500, keyframeMinGapMs: 0 } }));
  await tick(20);
  assert.equal(heavy.sandbox.__fsbPageRecorder._state.keyframesEnabled, false);

  const huge = createSandbox({ snapshotHtml: 'y'.repeat(4000) });
  huge.log.ports[0].deliver(startConfig({ limits: { batchMs: 5, markersOnlySnapshotBytes: 1000 } }));
  await tick(20);
  const port = huge.log.ports[0];
  assert.equal(port.posted.filter((m) => m.type === 'batch').length, 0, 'the oversized snapshot never leaves the page');
  assert.ok(port.posted.some((m) => m.type === 'marker' && m.kind === 'gap' && m.data.reason === 'snapshot-too-large'));
  assert.equal(huge.sandbox.__fsbPageRecorder._state.markersOnly, true);
});

test('a burst of changes after a small snapshot is not taken for a page too large to record', async () => {
  const { sandbox, log } = createSandbox();
  log.ports[0].deliver(startConfig({ limits: { batchMs: 5, markersOnlySnapshotBytes: 1000 } }));
  await tick(20);
  // The kit snapshots again mid-stream; the changes that follow within the
  // chunk window share that keyframe chunk.
  log.recorder.transport.send('ext:dom-snapshot', { html: '<p>small</p>', streamSessionId: 's9', snapshotId: 9 });
  log.capture.emitMutations([{ op: 'text', nid: '1', text: 'z'.repeat(5000) }]);
  log.recorder.flush();
  await tick(20);
  assert.equal(sandbox.__fsbPageRecorder._state.markersOnly, false, 'the recording keeps going');
  const chunks = log.ports[0].posted.filter((m) => m.type === 'batch').flatMap((batch) => batch.chunks);
  assert.ok(chunks.some((chunk) => chunk.keyframe && chunk.events.length === 2), 'the keyframe chunk and its burst are recorded');
  assert.ok(!log.ports[0].posted.some((m) => m.type === 'marker' && m.kind === 'gap'), 'no gap is marked');
});

test('a snapshot the capture kit had to empty falls back to markers only', async () => {
  const { sandbox, log } = createSandbox();
  log.ports[0].deliver(startConfig());
  await tick(20);
  log.recorder.transport.send('ext:dom-snapshot', { html: '', nodeIds: [], truncated: true, streamSessionId: 's9', snapshotId: 9 });
  log.recorder.flush();
  await tick(20);
  assert.equal(sandbox.__fsbPageRecorder._state.markersOnly, true);
  assert.ok(log.ports[0].posted.some((m) => m.type === 'marker' && m.kind === 'gap' && m.data.reason === 'snapshot-too-large'));
});

test('reconnects after a service-worker restart and resends unacked batches', async () => {
  const { log } = createSandbox();
  log.ports[0].deliver(startConfig());
  await tick(20);
  const firstBatches = log.ports[0].posted.filter((m) => m.type === 'batch');
  assert.ok(firstBatches.length >= 1);
  log.ports[0].drop();
  await tick(400);
  assert.equal(log.ports.length, 2, 'a new port was opened');
  const second = log.ports[1].posted;
  assert.equal(second[0].type, 'hello');
  assert.equal(second[0].resume.recordingId, 'rec_1');
  assert.equal(second[0].resume.lastAckedSeq, -1);
  assert.deepEqual(second.filter((m) => m.type === 'batch').map((m) => m.seq), firstBatches.map((m) => m.seq));
});

test('an out-of-order ACK leaves later batches available for retry until the gap closes', () => {
  const { log, sandbox } = createSandbox();
  const port = log.ports[0];
  port.deliver(startConfig());
  port.deliver({ type: 'keyframe', force: true });
  const state = sandbox.__fsbPageRecorder._state;
  assert.deepEqual([...state.unacked.keys()], [0, 1]);
  port.deliver({ type: 'ack', seq: 1 });
  assert.equal(state.lastAckedSeq, -1);
  assert.deepEqual([...state.unacked.keys()], [0, 1]);
  port.deliver({ type: 'ack', seq: 0 });
  assert.equal(state.lastAckedSeq, 1);
  assert.equal(state.unackedBytes, 0);
});

test('stops for good when the extension context is gone', async () => {
  const { log, runtime, sandbox } = createSandbox();
  log.ports[0].deliver(startConfig());
  await tick(20);
  delete runtime.id;
  log.ports[0].drop();
  await tick(400);
  assert.equal(log.ports.length, 1, 'no reconnect without an extension');
  assert.equal(sandbox.__fsbPageRecorder.isStopped(), true);
});

test('re-injection rebinds a running recorder and replaces a stopped one', async () => {
  const { log, load, sandbox } = createSandbox();
  const first = sandbox.__fsbPageRecorder;
  load();
  assert.equal(sandbox.__fsbPageRecorder, first, 'a running recorder is kept');
  assert.equal(log.ports.length, 1);
  log.ports[0].deliver({ type: 'stop', reason: 'session-ended' });
  assert.equal(first.isStopped(), true);
  load();
  assert.notEqual(sandbox.__fsbPageRecorder, first, 'a stopped recorder is replaced');
  assert.equal(log.ports.length, 2);
});

test('stopping repeatedly on one document releases listeners, timers and recording data after its final flush', () => {
  const { log, load, sandbox, windowListeners } = createSandbox();
  for (let i = 0; i < 4; i++) {
    if (i) load();
    const state = sandbox.__fsbPageRecorder._state;
    const port = log.ports[i];
    port.deliver(startConfig());
    port.deliver({ type: 'mark', kind: 'action-start' });
    port.deliver({ type: 'settle', actionId: 'last' });
    assert.ok(state.actionTimers.size > 0);
    log.capture.emitMutations([{ op: 'attr', attr: 'title', value: 'last update' }]);
    port.deliver({ type: 'stop', reason: 'track-ended' });
    assert.ok(port.posted.some(message => message.type === 'batch' && JSON.stringify(message).includes('last update')));
    assert.equal(state.actionTimers.size + state.unacked.size + state.pending.length, 0);
    assert.equal(state.capture, null);
    assert.equal(state.recorder, null);
    assert.equal(windowListeners.pagehide.length + windowListeners.pageshow.length, 0);
    assert.equal(port.onMessage.listeners.length + port.onDisconnect.listeners.length, 0);
  }
});

test('leaving the page flushes the open chunk and capture before the document goes', async () => {
  const { log, windowListeners } = createSandbox();
  log.ports[0].deliver(startConfig({ limits: { batchMs: 10_000 } }));
  await tick(20);
  log.capture.emitMutations([{ op: 'text', nid: '3', text: 'Order placed' }]);
  log.recorder.mark('action-start', { actionId: 'last' });
  const stopsBefore = log.stops;
  windowListeners.pagehide.forEach((fn) => fn({ persisted: false }));
  assert.equal(log.stops, stopsBefore + 1, 'capture stops so its final mutations flush');
  const batches = log.ports[0].posted.filter((m) => m.type === 'batch');
  const sent = JSON.stringify(batches);
  assert.ok(sent.includes('Order placed'), 'the last mutations left the page');
  assert.ok(sent.includes('"type":"ext:dom-mutations"'));
  windowListeners.pagehide.forEach((fn) => fn({ persisted: true }));
  assert.equal(log.stops, stopsBefore + 1, 'a bfcache hide keeps capture running');
});

test('samples the agent highlight by node id and the status without typed text', async () => {
  const { log, sandbox } = createSandbox();
  log.ports[0].deliver(startConfig());
  await tick(20);
  sandbox.FSB = {
    actionGlowOverlay: { currentGeometry: { x: 1, y: 2, w: 3, h: 4 }, targetElement: { __nid: '42' } },
    overlayState: { lifecycle: 'running', phase: 'acting', display: { title: 'Typing "hunter2"' } }
  };
  const overlay = sandbox.__fsbPageRecorder._test.readOverlay();
  // Objects built inside the vm carry its prototypes; compare their JSON.
  assert.deepEqual(JSON.parse(JSON.stringify(overlay.glow)), { state: 'active', nid: '42' });
  assert.equal(overlay.progress.label, 'Typing "…"');
  log.ports[0].deliver({ type: 'mark', kind: 'action-start', data: { tool: 'type_text' } });
  await tick(300);
  assert.ok(log.overlays.some((o) => o.glow && o.glow.nid === '42'));
  assert.ok(log.marks.some((m) => m.kind === 'action-start'));
});

test('stamps events on the wall clock when the page clock lags it', async () => {
  // Chrome's monotonic clock stops while the computer sleeps, so a page left
  // open across a sleep reads hours behind Date.now(), which host markers use.
  const opts = { clockSkew: -3_600_000 };
  const { log } = createSandbox(opts);
  const near = (t) => Math.abs(t - Date.now()) < 1000;
  assert.ok(near(log.ports[0].posted[0].perfNow), 'the hello reports wall-clock time');
  log.ports[0].deliver(startConfig());
  await tick(20);
  const first = log.ports[0].posted.find((m) => m.type === 'batch');
  assert.ok(near(first.chunks[0].events[0].t), 'the first snapshot is on the wall clock');
  // A sleep during the session: the page clock falls another hour behind.
  opts.clockSkew -= 3_600_000;
  log.capture.emitMutations([{ op: 'text', nid: '3', text: 'after sleep' }]);
  log.recorder.flush();
  await tick(20);
  const later = log.ports[0].posted.filter((m) => m.type === 'batch').pop();
  const event = later.chunks[0].events.find((e) => e.type === 'ext:dom-mutations');
  assert.ok(event && near(event.t), 'events after the sleep stay on the wall clock');
});

// ---------------------------------------------------------------------------
// FSB's overlays as a scene in the overlay events
// ---------------------------------------------------------------------------

// Read-only stand-ins for FSB's overlay hosts on <html> and their shadow roots.
function node(name, attrs, children, extra) {
  const attributes = Object.entries(attrs || {}).map(([attrName, value]) => ({ name: attrName, value: String(value) }));
  return Object.assign({
    nodeType: 1,
    localName: name,
    namespaceURI: 'http://www.w3.org/1999/xhtml',
    attributes,
    childNodes: children || [],
    getAttribute(attrName) { const a = attributes.find((x) => x.name === attrName); return a ? a.value : null; },
    hasAttribute(attrName) { return attributes.some((x) => x.name === attrName); },
    get textContent() { return this.childNodes.map((c) => (c.nodeType === 3 ? c.data : c.textContent)).join(''); }
  }, extra || {});
}
const textNode = (data) => ({ nodeType: 3, data });
function overlayHost(role, rootChildren, options) {
  const opts = options || {};
  const attrs = Object.assign({ 'data-fsb-overlay': 'true', style: 'all:initial!important;position:fixed!important' },
    role ? { 'data-fsb-overlay-role': role } : {}, opts.attrs || {});
  const root = { childNodes: rootChildren };
  const host = node('div', attrs, [], { matches: (selector) => selector === ':popover-open' && !opts.hiddenPopover });
  if (opts.closed) host.closedRoot = root;
  else host.shadowRoot = root;
  return host;
}
const pillCss = node('style', {}, [textNode('.pl-in::after { content: "x"; } .pl-host { color: #f1f5f9; }')]);
function pillRoot(status) {
  return [pillCss, node('div', { class: 'pl-host thinking' }, [
    node('span', { class: 'pl-in a', title: status }, [textNode(status)]),
    node('span', { class: 'pl-time' }, [textNode('0:05')])
  ])];
}

async function startedSandbox(options) {
  const env = createSandbox(options);
  env.log.ports[0].deliver(startConfig());
  await tick(20);
  env.sandbox.chrome.dom = { openOrClosedShadowRoot: (host) => host.closedRoot || null };
  env.scene = (children) => { env.sandbox.document.documentElement = { children }; };
  env.api = env.sandbox.__fsbPageRecorder._test;
  // The vm's objects carry its own prototypes: compare their JSON.
  env.json = (value) => JSON.parse(JSON.stringify(value));
  return env;
}

test('records FSB\'s overlays as ranked layers, never the vault pill, the inspector or a hidden popover', async () => {
  const { scene, api, json } = await startedSandbox();
  const pill = overlayHost('progress-host', pillRoot('Typing "hunter2" into Email'));
  const glow = overlayHost('viewport-glow-host', [node('div', { class: 'viewport-glow-root state-acting' })], { closed: true });
  scene([
    node('head', {}, []), node('body', {}, []),
    pill,
    overlayHost(null, [node('div', { class: 'op' }, [textNode('alice@example.com')])], { attrs: { 'data-fsb-overlay': 'vault-pill' }, closed: true }),
    overlayHost('inspector-panel', [node('div', {}, [textNode('value: hunter2')])]),
    overlayHost('action-glow-host', [node('div', { class: 'box-overlay' })], { hiddenPopover: true, attrs: { popover: 'manual' } }),
    glow
  ]);
  const built = json(api.buildScene());
  const { layers, defs } = built.fsb;
  assert.deepEqual(layers.map((l) => l.z), [api.SCENE_ROLES['viewport-glow-host'], api.SCENE_ROLES['progress-host']],
    'the glow under the pill; no vault pill, inspector or hidden popover');
  layers.forEach((layer) => Object.keys(layer).forEach((field) => assert.equal(typeof layer[field], 'number', field)));
  const pillLayer = layers[1];
  assert.equal(defs[pillLayer.host], 'all:initial!important;position:fixed!important');
  assert.equal(defs[pillLayer.css], '.pl-in::after { content: "x"; } .pl-host { color: #f1f5f9; }', 'CSS is never redacted');
  const markup = defs[pillLayer.html];
  assert.ok(markup.includes('<span class="pl-in a" title="Typing &quot;…&quot; into Email">Typing "…" into Email</span>'), markup);
  assert.ok(!JSON.stringify(built).includes('hunter2'), 'typed text never reaches the scene');
  assert.ok(!JSON.stringify(built).includes('alice@example.com'), 'nor does the vault pill');
  assert.equal(defs[layers[0].html], '<div class="viewport-glow-root state-acting"></div>', 'a closed root is read through chrome.dom');
});

test('what the user says to a running task stays out of the recorded pill, whatever marks its language quotes with', async () => {
  const { scene, api, json } = await startedSandbox();
  const line = (name, text) => node('span', { class: name }, text ? [textNode(text)] : []);
  scene([overlayHost('progress-host', [node('div', { class: 'pl-host voice said' }, [
    line('pl-out a words', 'Verstanden. Nur Wasserkocher'), line('pl-in a', 'Reading the page'),
    line('pl-said words', '„nur Wasserkocher“'), line('pl-live words', '')
  ])])]);
  const built = json(api.buildScene());
  assert.ok(!/wasserkocher/i.test(JSON.stringify(built)));
  const markup = built.fsb.defs[built.fsb.layers[0].html];
  assert.ok(markup.includes('<span class="pl-out a words">…</span><span class="pl-in a">Reading the page</span>'
    + '<span class="pl-said words">…</span><span class="pl-live words"></span>'), markup);
});

test('keeps per-frame motion at rest, a range\'s live position and no other live value', async () => {
  const { scene, api, json } = await startedSandbox();
  const svg = node('svg', { viewBox: '0 0 10 10' }, [node('rect', { class: 'pl-bead', style: 'opacity: 1; stroke-dasharray: 9 90' })],
    { namespaceURI: 'http://www.w3.org/2000/svg' });
  scene([overlayHost('replay-player-host', [
    node('div', { class: 'bar bar-top', style: 'opacity: 1; background: linear-gradient(90deg, red, blue)' }),
    node('span', { class: 'pl-fill', style: 'transform: translateX(42%)' }),
    node('span', { class: 'pl-fill', style: 'transform: scaleX(0.5)' }),
    node('span', { class: 'pl-mark', style: 'opacity: 0.6; filter: drop-shadow(0 0 2px orange)' }),
    svg,
    node('br', {}),
    node('input', { type: 'range', class: 'fsb-replay-scrubber', value: '0' }, [], { value: '1200' }),
    node('input', { type: 'text' }, [], { value: 'typed by the page' }),
    node('span', {}, [textNode('a < b & "c"')])
  ])]);
  const { fsb } = json(api.buildScene());
  const markup = fsb.defs[fsb.layers[0].html];
  assert.equal(markup, [
    '<div class="bar bar-top"></div>',
    '<span class="pl-fill"></span>',
    '<span class="pl-fill" style="transform: scaleX(0.5)"></span>',
    '<span class="pl-mark"></span>',
    '<svg viewBox="0 0 10 10"><rect class="pl-bead"></rect></svg>',
    '<br>',
    '<input type="range" class="fsb-replay-scrubber" value="1200">',
    '<input type="text">',
    '<span>a &lt; b &amp; "…"</span>'
  ].join(''));
});

test('runs the pill\'s timer from a clock while it runs and keeps a finished time as text', async () => {
  const { scene, api, json, sandbox } = await startedSandbox();
  const pill = overlayHost('progress-host', pillRoot('Thinking'));
  scene([pill]);
  sandbox.FSB = { progressOverlay: { host: pill, _startTime: sandbox.performance.now() - 5000, _frozen: false } };
  let { fsb } = json(api.buildScene());
  assert.ok(Math.abs(fsb.layers[0].clock - (Date.now() - 5000)) < 100, 'the recording time the timer read 0:00');
  assert.ok(fsb.defs[fsb.layers[0].html].includes('<span class="pl-time" data-fsb-replay-clock=""></span>'));
  sandbox.FSB.progressOverlay._frozen = true;
  ({ fsb } = json(api.buildScene()));
  assert.equal(fsb.layers[0].clock, undefined);
  assert.ok(fsb.defs[fsb.layers[0].html].includes('<span class="pl-time">0:05</span>'));
  sandbox.FSB.progressOverlay = { host: overlayHost('progress-host', []), _startTime: 1, _frozen: false };
  ({ fsb } = json(api.buildScene()));
  assert.equal(fsb.layers[0].clock, undefined, 'only the pill FSB is running has a clock');
});

test('sends a scene only when it changes, each string once, and only what the recorder took', async () => {
  const opts = {};
  const { scene, api, json, log, sandbox } = await startedSandbox(opts);
  let status = 'Clicking';
  const pill = overlayHost('progress-host', []);
  const replay = overlayHost('replay-player-host', []);
  let replayTime = '0:01';
  Object.defineProperty(pill.shadowRoot, 'childNodes', { get: () => pillRoot(status) });
  Object.defineProperty(replay.shadowRoot, 'childNodes', { get: () => [node('span', { class: 'fsb-replay-time' }, [textNode(replayTime)])] });
  scene([pill, replay]);
  const sent = () => log.overlays.map(json).filter((o) => o.fsb);
  const before = sent().length;
  api.sampleOverlay();
  const first = sent().slice(before);
  assert.equal(first.length, 1);
  // Six references, five strings: both hosts share one style; the pill's CSS,
  // the replay controls' empty CSS and the two markups.
  assert.equal(Object.keys(first[0].fsb.defs).length, 5);
  const [pillFirst, replayFirst] = first[0].fsb.layers;
  assert.equal(pillFirst.host, replayFirst.host, 'the shared host style travels once');
  api.sampleOverlay();
  assert.equal(sent().length, before + 1, 'nothing changed, nothing sent');

  status = 'Typing';
  api.sampleOverlay();
  const second = sent().pop();
  const [pillBefore, pillAfter] = [first[0], second].map((o) => o.fsb.layers.find((l) => l.z === api.SCENE_ROLES['progress-host']));
  assert.equal(pillAfter.css, pillBefore.css, 'the CSS keeps its id');
  assert.notEqual(pillAfter.html, pillBefore.html);
  assert.deepEqual(Object.keys(second.fsb.defs), [String(pillAfter.html)], 'only the new markup travels');

  // Not taken: nothing counts as sent, so the next scene carries it again.
  const take = log.recorder.overlay;
  log.recorder.overlay = () => false;
  status = 'Scrolling';
  api.sampleOverlay();
  log.recorder.overlay = take;
  const count = sent().length;
  api.sampleOverlay();
  assert.equal(sent().length, count + 1);
  const retried = sent().pop();
  assert.ok(Object.values(retried.fsb.defs).some((text) => text.includes('Scrolling')));

  // Backpressure: nothing is sent until the capture resumes.
  sandbox.__fsbPageRecorder._state.paused = true;
  status = 'Waiting';
  api.sampleOverlay();
  assert.equal(sent().length, count + 1);
  sandbox.__fsbPageRecorder._state.paused = false;

  // The replay controls repaint their clock every frame: at most once a second.
  api.sampleOverlay();
  const settled = sent().length;
  replayTime = '0:02';
  api.sampleOverlay();
  assert.equal(sent().length, settled, 'held within the second');
  opts.clockSkew = 1100;
  api.sampleOverlay();
  assert.equal(sent().length, settled + 1);
  assert.ok(Object.values(sent().pop().fsb.defs).some((text) => text.includes('0:02')));
});

test('keeps the last scene while a screenshot hides the overlays, and clears it when the page goes away', async () => {
  const { scene, api, json, log, sandbox, windowListeners } = await startedSandbox();
  let status = 'Clicking';
  const pill = overlayHost('progress-host', []);
  Object.defineProperty(pill.shadowRoot, 'childNodes', { get: () => pillRoot(status) });
  scene([pill]);
  api.sampleOverlay();
  const count = log.overlays.length;
  sandbox.document.querySelector = (selector) => (selector === 'style[id^="fsb-screenshot-hide-"]' ? {} : null);
  status = 'Typing';
  api.sampleOverlay();
  assert.equal(log.overlays.length, count);
  sandbox.document.querySelector = () => null;
  api.sampleOverlay();
  assert.equal(log.overlays.length, count + 1);
  windowListeners.pagehide.forEach((fn) => fn({ persisted: false }));
  const last = json(log.overlays[log.overlays.length - 1]);
  assert.deepEqual(last, { glow: null, progress: null, fsb: { v: 1, defs: {}, layers: [] } });
});

test('the scene follows the overlays visual-feedback.js draws', () => {
  // A rename there must fail here, not silently drop an overlay from recordings.
  const feedback = fs.readFileSync(path.join(__dirname, '..', 'extension', 'content', 'visual-feedback.js'), 'utf8');
  const { SCENE_ROLES } = createSandbox().sandbox.__fsbPageRecorder._test;
  for (const role of Object.keys(SCENE_ROLES)) assert.ok(feedback.includes("'" + role + "'"), role);
  for (const name of ['bar bar-top', 'pl-bead', 'pl-cap', 'pl-ping', 'pl-mark', 'pl-fill', 'pl-time', 'fsb-replay-scrubber']) {
    assert.ok(feedback.includes(name), name);
  }
  // The rAF loops that paint the motion the recorder leaves at rest.
  assert.match(feedback, /pillSetStyle\(q\.fill, q\.last, 'fill', 'transform', 'translateX\(/);
  assert.match(feedback, /bar\.style\.background = `linear-gradient/);
  // The pill's timer, which the player runs from the recorded clock.
  assert.match(feedback, /this\._startTime = performance\.now\(\);\n\s+this\._frozen = false;/);
  assert.match(feedback, /if \(isFinal && !this\._frozen\) \{\n\s+this\._frozen = true;/);
  assert.match(feedback, /this\.host = markOverlayElement\(document\.createElement\('div'\), 'progress-host'\);/);
});

// The capture kit's size loops, from the bundle the recorder injects. They shed
// one part of an over-budget page at a time, and used to measure the whole page
// again after each part: one click on GitHub waited 11 s, and a page adding 6,000 rows froze for 28 s.
function sizeLoops(names, context) {
  const kit = fs.readFileSync(path.join(__dirname, '..', 'extension', 'dist', 'content', 'page-recorder-capture.js'), 'utf8');
  const source = names.map((name) => {
    const start = kit.search(new RegExp('^    function ' + name + '\\(', 'm'));
    assert.notEqual(start, -1, name + ' is in the bundle');
    return kit.slice(start, kit.indexOf('\n    }\n', start) + 7);
  }).join('\n');
  const measured = { bytes: 0 };
  const sandbox = Object.assign({
    TextEncoder: class { encode(text) { measured.bytes += text.length; return new TextEncoder().encode(text); } },
    LISTED_PARTS: Array.from(kit.match(/var LISTED_PARTS = \[([^\]]+)\]/)[1].matchAll(/"(\w+)"/g), (m) => m[1])
  }, context);
  vm.runInNewContext(source, sandbox);
  return { sandbox, measured };
}

const jsonBytes = (value) => Buffer.byteLength(JSON.stringify(value), 'utf8');

test('the capture kit measures a payload part by part to the exact JSON size', () => {
  const { sandbox } = sizeLoops(['wireByteLength', 'createPayloadMeter', 'cloneWireLength'], {});
  const meter = sandbox.createPayloadMeter();
  const payload = {
    html: '<p title="a\\b">caf\u00e9 \u65e5\u672c \ud83d\ude00 \ud800</p>\n', nodeIds: ['1', '22'], bodyNid: 'body', truncated: false,
    shadowRoots: [], frames: [{ frameNid: '4', html: '"' }], stylesheets: ['https://a.example/x.css', undefined],
    inlineStyles: ['', 'p{}'], styleSources: [{ cssText: 'a{content:"\u2028"}', media: undefined }], media: undefined,
    htmlAttrs: {}, title: '', scrollY: 1.5, width: NaN, styleStrategy: null
  };
  assert.equal(meter.payload(payload), jsonBytes(payload));
  payload.styleSources.pop();
  payload.stylesheets.pop();
  payload.truncated = true;
  payload.nodeIds = ['1'];
  assert.equal(meter.payload(payload), jsonBytes(payload), 'and again after parts were shed');
  assert.equal(sandbox.cloneWireLength(payload.html, payload.nodeIds) + meter.payload({ ...payload, html: '', nodeIds: [] }), jsonBytes(payload));
});

test('shedding stylesheets from a heavy page measures each one once', () => {
  const { sandbox, measured } = sizeLoops(
    ['wireByteLength', 'createPayloadMeter', 'cloneWireLength', 'markSnapshotPayloadTruncated', 'fitSnapshotPayloadForBudget'],
    { snapshotBudgetBytes: 300_000, messageLimitBytes: 600_000 }
  );
  const page = {
    html: '<p>page</p>', nodeIds: ['1'], shadowRoots: [], frames: [], stylesheets: [], inlineStyles: [], htmlAttrs: {}, bodyAttrs: {},
    styleSources: Array.from({ length: 200 }, (_, i) => ({ sourceId: 's' + i, cssText: String(i % 10).repeat(10_000) }))
  };
  const fitted = sandbox.fitSnapshotPayloadForBudget(page, null, null, new Set());
  assert.ok(jsonBytes(fitted) <= 300_000 && jsonBytes(fitted) > 280_000, 'keeps every sheet that fits');
  assert.equal(fitted.truncated, true);
  assert.equal(page.styleSources.length, 200, 'the caller keeps its list');
  assert.ok(measured.bytes < 1.1 * jsonBytes(page), 'measured ' + measured.bytes + ' bytes of a ' + jsonBytes(page) + '-byte page');
});

test('a burst of page changes is measured once and split at the message limit', () => {
  const sent = [];
  const { sandbox, measured } = sizeLoops(['wireByteLength', 'boundMutationDiffForBudget', 'mutationPayloadForBudget', 'sendMutationDiffs'], {
    messageLimitBytes: 50_000, streamSessionId: 's1', currentSnapshotId: 7, staleFlushCount: 0,
    STREAM: { MUTATIONS: 'ext:dom-mutations' }, DIFF_OP: {}, logger: { warn() {} },
    safeSend(type, payload) { sent.push(payload); }
  });
  const diffs = Array.from({ length: 3000 }, (_, i) => ({ op: 'attr', nid: String(i), attr: 'data-n', val: '\u00e9'.repeat(i % 40) }));
  diffs.splice(1500, 0, { op: 'attr', nid: 'big', attr: 'x', val: 'z'.repeat(60_000) });
  sandbox.sendMutationDiffs(diffs);
  const kept = diffs.filter((d) => d.nid !== 'big');
  assert.deepEqual(JSON.parse(JSON.stringify(sent.flatMap((p) => p.mutations))), kept, 'every change that fits, in order');
  sent.forEach((payload, i) => {
    assert.ok(jsonBytes(payload) <= 50_000);
    if (!sent[i + 1]) return;
    const next = { ...payload, mutations: payload.mutations.concat([sent[i + 1].mutations[0]]) };
    assert.ok(jsonBytes(next) > 50_000, 'message ' + i + ' was full');
  });
  assert.ok(measured.bytes < 5 * jsonBytes(diffs), 'measured ' + measured.bytes + ' bytes of ' + jsonBytes(diffs));
});

test('an empty style tag is recorded as empty, not as a rule for every element', () => {
  // The computed fallback gives every element one element's width and height.
  // GitHub has 14 empty <style> tags, and its playback was a blank page.
  const { sandbox } = sizeLoops(['wireByteLength', 'cssRulesToText', 'sourceFromStyleSheetEntry'], {
    ownerKindForStyleNode: () => 'style', styleOwnerHref: () => '', styleOwnerMedia: () => '', styleOwnerDisabled: () => false,
    makeStyleSourceId: (scope, order, kind) => 'document:' + order + ':' + kind, cloneStyleScope: (scope) => scope,
    sanitizeCssTextForSource: (css) => css, fallbackCssForScope: () => '*{width:1425px;height:5469px}', fetchStylesheet: null
  });
  const source = (sheet) => sandbox.sourceFromStyleSheetEntry({ sheet, ownerNode: { tagName: 'STYLE', textContent: '' } }, { kind: 'document' }, 5);
  const empty = source({ cssRules: [] });
  assert.equal(empty.sourceId, 'document:5:style');
  assert.equal(empty.cssText, '');
  assert.equal(empty.fallback, null);
  assert.equal(source({ cssRules: [{ cssText: 'p { color: red; }' }] }).cssText, 'p { color: red; }');
  const blocked = source({ get cssRules() { throw new Error('SecurityError'); } });
  assert.equal(blocked.fallback.reason, 'computed-fallback', 'a sheet that cannot be read keeps the fallback');
});
