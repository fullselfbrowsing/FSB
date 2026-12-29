/**
 * Behaviour + parity tests for the toolbar action icon (extension/utils/action-icon.js).
 *
 * Without it nothing says what the module draws or when it draws it.
 *
 * Covers:
 *   ICON-01: every state still tracks its own canonical source (drift guard)
 *   ICON-02: the icon reads no phase at all -- it diverges from the overlay
 *   ICON-03: the resting frame is always the full-strength glyph
 *   ICON-04: watchdog alarm is armed only while a loop is owed
 *   ICON-05: the four forms -- orbit / sweep / ring / breathe -- and their geometry
 *   ICON-06: the breathe loops for as long as a watch is armed
 *   ICON-07: a state change restarts cleanly at frame 0
 *   ICON-08: service-worker eviction recovery
 *   ICON-09: the highest-ranked claim wins: breathe > ring > orbit > sweep
 *   ICON-10: a watch armed mid-run takes the icon over immediately
 *   ICON-11: claims are per tab, so one tab ending does not clear another
 *   ICON-12: the animation clock starts with the loop, not before it
 *   ICON-13: the glyphs are decoded once per worker, not once per state
 *   ICON-14: tools classify by what they DO, reusing the registry's _readOnly flag
 *   ICON-15: FSB verbs classify identically to their MCP tool names
 *   ICON-16: activity decays on a TTL; capability and watch claims do not
 *   ICON-17: disabled autopilot action highlights suppress toolbar activity
 *   ICON-18: Ring is exclusive to balanced capability invocation lifecycles
 *   ICON-19: exact-pixel interning and deadline scheduling skip only invisible work
 *   ICON-20: setIcon is serialized, phase-correct, and failure-backoff bounded
 *   ICON-21: the animation preference is authoritative across every ingress
 *   ICON-22: each tab reports its motion and start time to the status pill
 *   ICON-23: FSB's Light theme puts every state on the white tile, edged so it shows on a
 *            white toolbar; nothing else does
 *   ICON-24: the status pill keeps the icon's clock
 *   ICON-25: on Safari, where FSB cannot act on the focused tab, the black tile gives way
 *            to its lifted twin, which Safari's greyed-out icon still shows with letters
 *   ICON-26: when a task or an agent says it is done, what it still holds rests at once
 *
 * ICON-01 reads the canonical sources directly, so a timing or palette change in
 * visual-feedback.js that the icon does not follow fails here. ICON-14/15 derive
 * their expectations from TOOL_REGISTRY rather than restating it, so a new tool
 * cannot silently land in the wrong animation.
 *
 * Approach: run action-icon.js in a node vm sandbox with a stubbed worker
 * environment (OffscreenCanvas / createImageBitmap / fetch / chrome / timers /
 * Date). The fake 2d context records every draw op, so geometry is asserted
 * directly rather than inferred from pixels.
 *
 * Run: node tests/action-icon-behavior.test.js
 */

'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { readWorkerSource } = require('./helpers/worker-source.js');

const ROOT = path.join(__dirname, '..');
const ICON_PATH = path.join(ROOT, 'extension/utils/action-icon.js');
const GLOW_PATH = path.join(ROOT, 'extension/content/visual-feedback.js');
const MESSAGING_PATH = path.join(ROOT, 'extension/content/messaging.js');
// The autopilot's tool layer (the loop that replaced ai/agent-loop.js).
const AGENT_LOOP_PATH = path.join(ROOT, 'extension/ai/loop-tools.js');

const ICON_SRC = fs.readFileSync(ICON_PATH, 'utf8');
const GLOW_SRC = fs.readFileSync(GLOW_PATH, 'utf8');
const MESSAGING_SRC = fs.readFileSync(MESSAGING_PATH, 'utf8');
const AGENT_LOOP_SRC = fs.readFileSync(AGENT_LOOP_PATH, 'utf8');

// Mirrors the module's own locked constants.
const BEAD_FRACTION = 0.12;
const FADE_FRACTION = 0.02;
const BEAD_SEGMENTS = 24;
const ORBIT_WIDTH_RATIO = 0.10;
// The tile's corner radius as a share of its side, the same 30/128 the PNGs are
// cut with (scripts/build-icon-corners.mjs).
const CORNER_RATIO = 30 / 128;
const FRAME_INTERVAL_MS = 66;
const WATCHDOG = 'fsb-action-icon-watchdog';
const ACTIVITY_TTL_MS = 60000;
const BREATHE_MIN_ALPHA = 0.45;
const BREATHE_GLOW_RATIO = 0.15625;
const BREATHE_GLOW_ALPHA = 0.95;
const INTENT_KEY = 'fsbActionIconIntent';
const ANIMATIONS_KEY = 'animatedActionHighlights';
// The level the lifted tile raises every channel to (TILES.lifted).
const LIFT_FLOOR = '#1a1a1a';

let passed = 0;
let failed = 0;

function assert(cond, msg) {
  if (cond) { passed += 1; console.log('  PASS', msg); }
  else { failed += 1; console.error('  FAIL', msg); }
}

function assertEq(actual, expected, msg) {
  const ok = actual === expected;
  if (ok) { passed += 1; console.log('  PASS', msg); }
  else { failed += 1; console.error('  FAIL', msg, '\n        expected:', expected, '\n        actual:  ', actual); }
}

function assertClose(actual, expected, tol, msg) {
  const ok = Math.abs(actual - expected) <= tol;
  if (ok) { passed += 1; console.log('  PASS', msg); }
  else { failed += 1; console.error('  FAIL', msg, '\n        expected:', expected, '+/-', tol, '\n        actual:  ', actual); }
}

// ---------------------------------------------------------------------------
// Stubbed service-worker environment
// ---------------------------------------------------------------------------

// chrome.storage's get: one key, a list of keys, or null for everything. Only
// keys that are stored come back.
function pickStored(store, keys) {
  const list = keys == null ? Object.keys(store) : (Array.isArray(keys) ? keys : [keys]);
  const out = {};
  for (const k of list) {
    if (Object.prototype.hasOwnProperty.call(store, k)) out[k] = store[k];
  }
  return out;
}

// Safari's tab, window and permission APIs, for the icon's page-access tracking
// (ICON-25). Only a worker given opts.browser gets them; every other worker keeps
// a chrome object without them. `tabs` lists { id, windowId, active, url },
// `focused` names the last focused window and `granted` the allowed site
// patterns. A query for the active tab answers from the tabs as they were when
// it was asked, so deferred queries can be settled in any order.
function makeBrowserMock(spec) {
  spec = spec || {};
  const state = {
    tabs: (spec.tabs || [{ id: 1, windowId: 1, active: true, url: 'https://allowed.example/' }])
      .map((t) => Object.assign({}, t)),
    focused: typeof spec.focused === 'number' ? spec.focused : 1,
    granted: (spec.granted || []).slice()
  };
  const queries = [];
  const containsCalls = [];
  const deferred = [];
  const makeEvent = () => {
    const listeners = [];
    return { listeners, addListener(fn) { listeners.push(fn); } };
  };
  const events = {
    activated: makeEvent(),
    updated: makeEvent(),
    focus: makeEvent(),
    added: makeEvent(),
    removed: makeEvent()
  };
  const activeTab = (windowId) => state.tabs.find((t) => t.active && t.windowId === windowId) || null;
  const api = {
    tabs: {
      query(q) {
        queries.push(q);
        if (spec.queryFails) return Promise.reject(new Error('tabs.query failed'));
        // pruneClosedTabClaims asks for every tab.
        if (!q || !q.active) return Promise.resolve(state.tabs.map((t) => Object.assign({}, t)));
        const windowId = typeof q.windowId === 'number' ? q.windowId : state.focused;
        const answer = state.tabs.filter((t) => t.active && t.windowId === windowId).map((t) => Object.assign({}, t));
        if (!spec.deferQueries) return Promise.resolve(answer);
        return new Promise((resolve) => { deferred.push(() => resolve(answer)); });
      },
      onActivated: events.activated,
      onUpdated: events.updated
    },
    windows: { WINDOW_ID_NONE: -1, onFocusChanged: events.focus }
  };
  if (spec.permissions !== false) {
    api.permissions = {
      contains(p) {
        containsCalls.push(p);
        if (spec.containsFails) return Promise.reject(new Error('permissions.contains failed'));
        const origins = (p && p.origins) || [];
        return Promise.resolve(origins.length > 0 && origins.every((o) => state.granted.includes(o)));
      },
      onAdded: events.added,
      onRemoved: events.removed
    };
  }
  return {
    api,
    state,
    queries,
    containsCalls,
    // Queries about the active tab, not pruneClosedTabClaims' query for every tab.
    activeQueries: () => queries.filter((q) => q && q.active).length,
    resolveQuery: (i) => { if (deferred[i]) deferred[i](); },
    listenerCounts: () => Object.fromEntries(Object.entries(events).map(([k, e]) => [k, e.listeners.length])),
    // The active tab of the focused window (or of `windowId`) now shows `url`;
    // undefined is the Start Page.
    show(url, windowId) {
      const id = typeof windowId === 'number' ? windowId : state.focused;
      const tab = activeTab(id);
      if (tab) tab.url = url;
      else state.tabs.push({ id: 100 + state.tabs.length, windowId: id, active: true, url });
    },
    fire: {
      activated() {
        const tab = activeTab(state.focused);
        for (const fn of events.activated.listeners) fn({ tabId: tab ? tab.id : 1, windowId: state.focused });
      },
      // A change on the focused window's active tab, or on `tab` when given.
      updated(change, tab) {
        const target = tab || activeTab(state.focused) || { id: 1, active: true };
        for (const fn of events.updated.listeners) fn(target.id, change, Object.assign({}, target));
      },
      focus(windowId) {
        if (windowId !== -1) state.focused = windowId;
        for (const fn of events.focus.listeners) fn(windowId);
      },
      added() { for (const fn of events.added.listeners) fn({ origins: [] }); },
      removed() { for (const fn of events.removed.listeners) fn({ origins: [] }); }
    }
  };
}

function makeWorker(opts) {
  opts = opts || {};
  let now = typeof opts.now === 'number' ? opts.now : 1000000;

  const emits = [];
  const pendingIconCalls = [];
  const alarmLog = { created: [], cleared: [] };
  const sessionStore = Object.assign({}, opts.session || {});
  const localStore = Object.assign({}, opts.local || {});
  const storageChangeListeners = [];
  const timers = new Map();
  const timeouts = new Map();
  const errors = [];
  const contexts = {};
  const scratchContexts = {};
  const fetches = [];
  let timerSeq = 0;
  let timeoutSeq = 0;
  let imageSeq = 0;
  let iconInFlight = 0;
  let maxIconInFlight = 0;
  let animationTimerWakes = 0;

  // Records every op. Reads back as ordered groups, one per renderFrame call,
  // because renderFrame opens each frame with clearRect.
  function makeCtx(size) {
    const ops = [];
    let path = [];
    // What the open frame was drawn on, stamped onto its ImageData so an emitted
    // toolbar frame says which tile it shows: the first fill is the plate, the
    // first bitmap draw is the artwork.
    let frameInfo = {};
    const ctx = {
      _ops: ops,
      globalAlpha: 1,
      filter: 'none',
      lineWidth: 0,
      lineCap: 'butt',
      lineJoin: 'miter',
      miterLimit: 10,
      strokeStyle: null,
      fillStyle: null,
      globalCompositeOperation: 'source-over',
      clearRect() { frameInfo = {}; ops.push({ op: 'clearRect' }); },
      drawImage(bitmap, x, y, w, h) {
        const src = bitmap && bitmap.__bitmap ? bitmap.__bitmap : null;
        if (src && !frameInfo.src) frameInfo.src = src;
        ops.push({
          op: 'drawImage', x, y, w, h, alpha: ctx.globalAlpha, filter: ctx.filter,
          composite: ctx.globalCompositeOperation,
          source: bitmap && bitmap.__scratch ? 'scratch' : 'bitmap',
          src
        });
      },
      save() { ops.push({ op: 'save' }); },
      restore() { ops.push({ op: 'restore' }); },
      beginPath() { path = []; ops.push({ op: 'beginPath' }); },
      closePath() { ops.push({ op: 'closePath' }); },
      moveTo(x, y) { path.push({ kind: 'moveTo', x, y }); ops.push({ op: 'moveTo', x, y }); },
      lineTo(x, y) { path.push({ kind: 'lineTo', x, y }); ops.push({ op: 'lineTo', x, y }); },
      arcTo(x1, y1, x2, y2, r) {
        path.push({ kind: 'arcTo', x1, y1, x2, y2, r });
        ops.push({ op: 'arcTo', x1, y1, x2, y2, r });
      },
      rect(x, y, w, h) { path.push({ kind: 'rect', x, y, w, h }); ops.push({ op: 'rect', x, y, w, h }); },
      arc(cx, cy, r, a0, a1) {
        path.push({ kind: 'arc', cx, cy, r, a0, a1 });
        ops.push({ op: 'arc', cx, cy, r, a0, a1 });
      },
      clip() { ops.push({ op: 'clip', path: path.slice() }); },
      fillRect(x, y, w, h) {
        if (!frameInfo.plate) frameInfo.plate = ctx.fillStyle;
        // The lifted tile's floor is the only fill drawn with 'lighten'.
        if (ctx.globalCompositeOperation === 'lighten' && !frameInfo.floor) frameInfo.floor = ctx.fillStyle;
        ops.push({
          op: 'fillRect', x, y, w, h, fillStyle: ctx.fillStyle,
          composite: ctx.globalCompositeOperation
        });
      },
      fill() {
        ops.push({
          op: 'fill', fillStyle: ctx.fillStyle, alpha: ctx.globalAlpha,
          filter: ctx.filter, path: path.slice()
        });
      },
      stroke() {
        ops.push({
          op: 'stroke', lineWidth: ctx.lineWidth, lineCap: ctx.lineCap,
          lineJoin: ctx.lineJoin, miterLimit: ctx.miterLimit,
          strokeStyle: ctx.strokeStyle, alpha: ctx.globalAlpha,
          filter: ctx.filter, path: path.slice()
        });
      },
      createLinearGradient(x0, y0, x1, y1) {
        const stops = [];
        ops.push({ op: 'linear', x0, y0, x1, y1, stops });
        return { __linear: true, addColorStop(off, color) { stops.push({ off, color }); } };
      },
      getImageData() {
        imageSeq += 1;
        const image = { __img: true, size, seq: imageSeq, plate: frameInfo.plate, src: frameInfo.src };
        if (frameInfo.floor) image.floor = frameInfo.floor;
        if (opts.identicalPixels) image.data = new Uint8ClampedArray(size * size * 4);
        return image;
      }
    };
    if (opts.conicGradients !== false) {
      ctx.createConicGradient = function (startAngle, cx, cy) {
        const stops = [];
        ops.push({ op: 'conic', startAngle, cx, cy, stops });
        return { __conic: true, addColorStop(off, color) { stops.push({ off, color }); } };
      };
    }
    if (opts.dropShadows === false) {
      // A context that silently rejects the filter, the way an engine without
      // canvas-filter support would.
      Object.defineProperty(ctx, 'filter', { get() { return 'none'; }, set() {} });
    }
    // The module makes its main context per size first and the glow's scratch
    // surface later, so the second one for a size is the scratch. Without this
    // the scratch would overwrite the main context and groups() would read the
    // wrong op log entirely.
    const isScratch = Object.prototype.hasOwnProperty.call(contexts, size);
    ctx.canvas = { __scratch: isScratch, width: size, height: size };
    if (isScratch) scratchContexts[size] = ctx;
    else contexts[size] = ctx;
    return ctx;
  }

  class OffscreenCanvasStub {
    constructor(w, h) { this.width = w; this.height = h; this._ctx = makeCtx(w); }
    getContext() { return this._ctx; }
  }

  const chrome = {
    runtime: { getURL: (p) => 'chrome-extension://test/' + p },
    action: {
      setIcon(arg) {
        emits.push(arg);
        iconInFlight++;
        maxIconInFlight = Math.max(maxIconInFlight, iconInFlight);
        if (opts.deferSetIcon) {
          return new Promise((resolve, reject) => {
            pendingIconCalls.push({
              resolve() { iconInFlight--; resolve(); },
              reject(err) { iconInFlight--; reject(err || new Error('setIcon rejected')); }
            });
          });
        }
        return Promise.resolve().then(() => { iconInFlight--; });
      }
    },
    storage: {
      session: {
        get: async (k) => {
          // Lets a test act at an exact point in init's sequence of reads.
          if (opts.onSessionGet) opts.onSessionGet(k);
          return pickStored(sessionStore, k);
        },
        set: async (rec) => { Object.assign(sessionStore, rec); }
      },
      local: {
        get: async (k) => {
          // Lets a test act at an exact point in init's sequence of reads.
          if (opts.onLocalGet) opts.onLocalGet(k);
          return pickStored(localStore, k);
        },
        set: async (rec) => { Object.assign(localStore, rec); }
      },
      onChanged: {
        addListener(fn) { storageChangeListeners.push(fn); }
      }
    },
    alarms: {
      create(name, info) { alarmLog.created.push({ name, info }); },
      clear(name) { alarmLog.cleared.push(name); return Promise.resolve(true); }
    }
  };
  // Tabs, windows and permissions, only for a worker that asks for them (ICON-25).
  const browser = opts.browser ? makeBrowserMock(opts.browser) : null;
  if (browser) Object.assign(chrome, browser.api);

  const sandbox = {
    chrome,
    URL,
    OffscreenCanvas: OffscreenCanvasStub,
    createImageBitmap: async (blob) => ({ __bitmap: blob.__url, closed: false, close() { this.closed = true; } }),
    fetch: async (url) => {
      // true fails every glyph; a function fails the URLs it returns true for.
      if (opts.failGlyphs === true || (typeof opts.failGlyphs === 'function' && opts.failGlyphs(url))) {
        throw new Error('glyph fetch failed');
      }
      fetches.push(url);
      // Lets a test act at an exact point inside a frame build.
      if (opts.onFetch) opts.onFetch(url);
      // Lets a test charge real wall-clock to the frame build, which is the only
      // way to tell "clock starts with the loop" from "clock starts before it".
      if (opts.buildDelayMs) now += opts.buildDelayMs;
      return { blob: async () => ({ __url: url }) };
    },
    setInterval(fn, ms) { timerSeq += 1; timers.set(timerSeq, { fn, ms }); return timerSeq; },
    clearInterval(id) { timers.delete(id); },
    // Activity claims expire on a timeout. Held against the fake clock so a test
    // can expire them deterministically via expireTimeouts().
    setTimeout(fn, ms) {
      timeoutSeq += 1;
      timeouts.set(timeoutSeq, { fn, at: now + (ms || 0), ms: ms || 0 });
      return timeoutSeq;
    },
    clearTimeout(id) { timeouts.delete(id); },
    Date: { now: () => now },
    console: {
      log() {},
      warn() {},
      error(...a) { errors.push(a.map(String).join(' ')); }
    }
  };

  // The Safari build's adapter defines FsbPlatform before this module loads.
  if (opts.platform) sandbox.FsbPlatform = opts.platform;

  const context = vm.createContext(sandbox);
  vm.runInContext(ICON_SRC, context, { filename: 'action-icon.js' });

  return {
    api: context.fsbActionIcon,
    emits,
    fetches,
    alarmLog,
    sessionStore,
    localStore,
    errors,
    browser,
    timerCount: () => timers.size + Array.from(timeouts.values()).filter((t) => t.ms < 1000).length,
    timeoutCount: () => Array.from(timeouts.values()).filter((t) => t.ms >= ACTIVITY_TTL_MS).length,
    retryTimerCount: () => Array.from(timeouts.values()).filter((t) => t.ms >= 1000 && t.ms < ACTIVITY_TTL_MS).length,
    killIntervals: () => {
      timers.clear();
      for (const [id, t] of Array.from(timeouts.entries())) {
        if (t.ms < 1000) timeouts.delete(id);
      }
    },
    // The deadline scheduler owns exactly one short timeout at a time.
    timerIds: () => [
      ...Array.from(timers.keys()).map((id) => 'i' + id),
      ...Array.from(timeouts.entries()).filter(([, t]) => t.ms < 1000).map(([id]) => 't' + id)
    ].join(','),
    tick: () => {
      for (const t of Array.from(timers.values())) t.fn();
      for (const [id, t] of Array.from(timeouts.entries())) {
        if (t.ms >= 1000) continue;
        timeouts.delete(id);
        animationTimerWakes++;
        t.fn();
      }
    },
    // Fire every timeout whose deadline has passed on the fake clock.
    expireTimeouts: () => {
      for (const [id, t] of Array.from(timeouts.entries())) {
        if (t.at <= now) { timeouts.delete(id); t.fn(); }
      }
    },
    advance: (ms) => { now += ms; },
    nowValue: () => now,
    animationTimerWakes: () => animationTimerWakes,
    nextAnimationDelay: () => {
      const next = Array.from(timeouts.values()).find((t) => t.ms < 1000);
      return next ? next.ms : null;
    },
    nextRetryDelay: () => {
      const next = Array.from(timeouts.values()).find((t) => t.ms >= 1000 && t.ms < ACTIVITY_TTL_MS);
      return next ? next.ms : null;
    },
    pendingIconCount: () => pendingIconCalls.length,
    maxIconInFlight: () => maxIconInFlight,
    resolveNextIcon: () => {
      const call = pendingIconCalls.shift();
      if (call) call.resolve();
    },
    rejectNextIcon: (err) => {
      const call = pendingIconCalls.shift();
      if (call) call.reject(err);
    },
    setLocal: (key, value) => {
      const oldValue = localStore[key];
      localStore[key] = value;
      const changes = { [key]: { oldValue, newValue: value } };
      for (const listener of storageChangeListeners) listener(changes, 'local');
    },
    // Writes storage.local and raises the change with whatever area name a
    // browser passed, including none at all.
    setLocalAs: (key, value, area) => {
      const oldValue = localStore[key];
      localStore[key] = value;
      const changes = { [key]: { oldValue, newValue: value } };
      for (const listener of storageChangeListeners) listener(changes, area);
    },
    // Ops for one canvas size, split into one group per rendered frame.
    groups: (size) => {
      const ops = (contexts[size] || { _ops: [] })._ops;
      const out = [];
      let cur = null;
      for (const o of ops) {
        if (o.op === 'clearRect') { cur = []; out.push(cur); }
        else if (cur) cur.push(o);
      }
      return out;
    },
    resetOps: (size) => { if (contexts[size]) contexts[size]._ops.length = 0; },
    // The glow's scratch surface keeps its own op log.
    scratchOps: (size) => (scratchContexts[size] || { _ops: [] })._ops,
    resetScratch: (size) => { if (scratchContexts[size]) scratchContexts[size]._ops.length = 0; }
  };
}

// Frame builds await fetch -> blob -> createImageBitmap, so several microtask
// turns have to drain before the frames exist.
const flush = async (n = 12) => { for (let i = 0; i < n; i++) await new Promise((r) => setImmediate(r)); };

// Drive one animated state and hand back its rendered frames, one op group each,
// for BOTH output sizes. A state's frames are built once and cached for the life
// of the worker, so a second call renders nothing -- read both sizes from one go.
async function renderActivity(w, activity, tabId) {
  w.resetOps(16);
  w.resetOps(32);
  w.api.noteActivity(tabId === undefined ? 1 : tabId, activity);
  await flush();
  return { 16: w.groups(16), 32: w.groups(32) };
}

async function renderCapability(w, tabId) {
  w.resetOps(16);
  w.resetOps(32);
  w.api.beginCapability(tabId === undefined ? 1 : tabId);
  await flush();
  return { 16: w.groups(16), 32: w.groups(32) };
}

const opsOf = (group, op) => (group || []).filter((o) => o.op === op);
// Every frame ends by cutting itself with the artwork's rounded alpha: the
// bitmap drawn destination-in over the whole tile. Returns that op, or null.
const cutOf = (group, size) => {
  const last = group && group[group.length - 1];
  return last && last.op === 'drawImage' && last.source === 'bitmap'
    && last.composite === 'destination-in'
    && last.x === 0 && last.y === 0 && last.w === size && last.h === size ? last : null;
};

(async function run() {

  // -------------------------------------------------------------------------
  console.log('\nICON-01: each state tracks its own canonical source');
  // -------------------------------------------------------------------------

  // The icon's own table. Key order is not pinned -- only the values are. Read
  // from the STATES literal alone: other one-line maps (TILES) share its shape.
  const statesStart = ICON_SRC.indexOf('var STATES = {');
  assert(statesStart !== -1, 'the icon declares its STATES table');
  const statesSrc = ICON_SRC.slice(statesStart, ICON_SRC.indexOf('\n  };', statesStart));
  const iconStates = {};
  const stateRe = /^\s{4}(\w+):\s*\{(.+?)\},?$/gm;
  let m;
  while ((m = stateRe.exec(statesSrc)) !== null) {
    const body = m[2];
    const num = (k) => {
      const hit = body.match(new RegExp(k + ':\\s*(\\d+)'));
      return hit ? Number(hit[1]) : undefined;
    };
    const str = (k) => {
      const hit = body.match(new RegExp(k + ":\\s*'([^']+)'"));
      return hit ? hit[1].toLowerCase() : undefined;
    };
    iconStates[m[1]] = {
      duration: num('duration'),
      form: str('form'),
      from: str('from'),
      to: str('to'),
      animated: /animated:\s*true/.test(body),
      bounded: /bounded:/.test(body)
    };
  }
  // The fifth state, ask, is the vault sheet's key badge.
  assertEq(Object.keys(iconStates).length, 5, 'icon defines exactly 5 states');
  // The key IS the form. Under the tool-category model the old phase names
  // (acting / thinking) would misname the animations outright -- orbit means
  // reading now, so a key called "acting" pointing at it is a trap.
  assertEq(
    ['sweep', 'orbit', 'ring', 'breathe', 'ask'].map((s) => iconStates[s] && iconStates[s].form).join(','),
    'sweep,orbit,ring,breathe,ask',
    'every state is keyed by the form it draws'
  );

  // -- acting: still ViewportGlow, the one state that kept overlay parity ----
  const durBody = GLOW_SRC.match(/_getDuration\(\)\s*\{([\s\S]*?)\n\s{4}\}/);
  assert(!!durBody, 'located ViewportGlow._getDuration() in visual-feedback.js');
  const durSrc = durBody ? durBody[1] : '';
  const actingDur = durSrc.match(/this\.state === 'acting'\)\s*return\s*(\d+);/);
  assert(!!actingDur, 'located the acting duration in _getDuration()');
  assertEq(iconStates.orbit.duration, actingDur ? Number(actingDur[1]) : null,
    'acting: period matches ViewportGlow._getDuration()');

  const actingCss = GLOW_SRC.match(
    /\.viewport-glow-root\.state-acting\s*\{[^}]*?--glow-color-1:\s*(#[0-9a-fA-F]{6});[^}]*?--glow-color-2:\s*(#[0-9a-fA-F]{6});/);
  assert(!!actingCss, 'located the .state-acting custom properties');
  assertEq(iconStates.orbit.from, actingCss ? actingCss[1].toLowerCase() : null, 'acting: --glow-color-1 matches');
  assertEq(iconStates.orbit.to, actingCss ? actingCss[2].toLowerCase() : null, 'acting: --glow-color-2 matches');

  // -- the status pill plays the icon's own motions ------------------------
  // The pill on the page is drawn from the same numbers, so the icon and the
  // pill stay one system: same periods, same sweep, same ring and breathe.
  const pillForms = GLOW_SRC.match(/const PILL_FORMS = Object\.freeze\(\{\s*sweep:\s*(\d+),\s*orbit:\s*(\d+),\s*ring:\s*(\d+),\s*breathe:\s*(\d+)\s*\}\)/);
  assert(!!pillForms, 'located the pill motion periods');
  if (pillForms) {
    assertEq(Number(pillForms[1]), iconStates.sweep.duration, 'pill sweep period matches the icon');
    assertEq(Number(pillForms[2]), iconStates.orbit.duration, 'pill orbit period matches the icon');
    assertEq(Number(pillForms[3]), iconStates.ring.duration, 'pill ring period matches the icon');
    assertEq(Number(pillForms[4]), iconStates.breathe.duration, 'pill breathe period matches the icon');
  }

  // Sweep: ease-in-out from -120% to 320% of a 38% fill on the orange gradient.
  const pillSweep = GLOW_SRC.match(/m\.sweepX = (-?\d+) \+ (\d+) \* pillBezier\(0\.42, 0, 0\.58, 1, p\)/);
  assert(!!pillSweep, 'located the pill sweep, ease-in-out as the icon assumes');
  if (pillSweep) {
    const from = Number(pillSweep[1]);
    const to = from + Number(pillSweep[2]);
    assert(ICON_SRC.includes('SWEEP_FROM_PCT = ' + (from / 100).toFixed(2)),
      'icon SWEEP_FROM_PCT tracks the pill sweep start');
    assert(ICON_SRC.includes('SWEEP_TO_PCT = ' + (to / 100).toFixed(2)),
      'icon SWEEP_TO_PCT tracks the pill sweep end');
  }
  const pillFill = GLOW_SRC.match(/\.pl-fill\s*\{[^}]*?width:\s*(\d+)%;[^}]*?background:\s*linear-gradient\(90deg,\s*(#[0-9a-fA-F]{6}),\s*(#[0-9a-fA-F]{6})\)/);
  assert(!!pillFill, 'located the pill track fill');
  if (pillFill) {
    assert(ICON_SRC.includes('SWEEP_FILL_FRACTION = ' + (Number(pillFill[1]) / 100)),
      'icon SWEEP_FILL_FRACTION tracks the pill 38% fill');
    assertEq(iconStates.sweep.from, pillFill[2].toLowerCase(), 'sweep: gradient head matches the pill');
    assertEq(iconStates.sweep.to, pillFill[3].toLowerCase(), 'sweep: gradient tail matches the pill');
  }

  // -- watching: the trigger badge dot cadence ------------------------------
  const badgeAnim = GLOW_SRC.match(/animation:\s*fsb-trigger-badge-dot\s*([\d.]+)s\s*([a-z-]+)\s*infinite/);
  assert(!!badgeAnim, 'located the fsb-trigger-badge-dot animation shorthand');
  assertEq(iconStates.breathe.duration, badgeAnim ? Math.round(Number(badgeAnim[1]) * 1000) : null,
    'watching: period matches the trigger badge dot');
  assertEq(badgeAnim && badgeAnim[2], 'ease-in-out', 'the badge dot is ease-in-out, as the icon assumes');
  assert(iconStates.breathe.animated, 'the breathe animates');
  // Unbounded by request: the breathe runs for as long as a watch is armed, and
  // this constant is the single line that decides it. Flipping it back to a
  // number restores the bounded hold and lets the worker sleep again.
  assert(/var BREATHE_HOLD_MS = null;/.test(ICON_SRC),
    'the breathe is unbounded -- it loops while a watch is armed');

  // -- calling: the ring, now also on the pill -------------------------------
  // The pill plays it from the icon's clock in script, so there is no CSS ring
  // keyframe or 1.6s literal to drift out of step with the icon.
  assert(!/@keyframes\s+\w*[Cc]apRing/.test(GLOW_SRC) && !/1\.6s/.test(GLOW_SRC),
    'the pill ring is clock-driven: no CSS ring keyframe or 1.6s cadence');
  assertEq(iconStates.ring.duration, 1600, 'calling: 1.6s, from the design export');
  assertEq(iconStates.ring.from, '#8b5cf6', 'calling: the capability violet');
  assert(/m\.ring = 0\.9 - 0\.55 \* o;/.test(GLOW_SRC) && /if \(p < 0\.7\)/.test(GLOW_SRC)
    && ICON_SRC.includes('CAP_ALPHA_HIGH = 0.9') && ICON_SRC.includes('CAP_ALPHA_LOW = 0.35')
    && ICON_SRC.includes('CAP_PING_STOP = 0.7'),
    'pill ring alpha 0.9 to 0.35 over 70% matches the icon');
  assert(/stroke: #8b5cf6/.test(GLOW_SRC), 'pill ring uses the capability violet');
  assert(/\(0\.45 \+ 0\.55 \* m\.peak\)/.test(GLOW_SRC) && ICON_SRC.includes('BREATHE_MIN_ALPHA = ' + BREATHE_MIN_ALPHA),
    'pill breathe floor matches the icon');

  // -------------------------------------------------------------------------
  console.log('\nICON-02: the icon no longer reads phase at all');
  // -------------------------------------------------------------------------

  // Deliberate divergence. Every implicit visual session reports phase
  // 'planning', so phase cannot distinguish a read from a click -- the icon is
  // driven by tool class instead. The on-page overlay keeps its own phase map;
  // the two surfaces are no longer expected to agree.
  assert(!/overlayState\.phase|applyOverlayState/.test(ICON_SRC),
    'the icon reads no phase and exposes no applyOverlayState');
  assert(/const glowState = overlayState\.phase === 'calling'/.test(MESSAGING_SRC),
    'the on-page overlay still maps phases -- only the icon opted out');

  // -------------------------------------------------------------------------
  console.log('\nICON-03: the resting frame is the full-strength glyph');
  // -------------------------------------------------------------------------

  {
    const w = makeWorker();
    await w.api.init({ hasLiveSession: () => false });

    // Static cache renders in order: idle, watching, ring:kickoff, each at 16
    // then 32.
    const IDLE_32 = 2;

    assertEq(w.emits.length, 1, 'init emits exactly one resting frame');
    assertEq(w.emits[0].imageData[32].seq, IDLE_32, 'fresh install rests on the UNDIMMED idle frame');
    assert(w.emits[0].imageData[16] && w.emits[0].imageData[32], 'every emit carries both 16 and 32');

    const g32 = w.groups(32);
    assertEq(g32.length, 3, 'two resting frames and one Ring kickoff render at 32');
    const firstDraw = (group) => opsOf(group, 'drawImage')[0] || {};
    assertEq(firstDraw(g32[0]).alpha, 1, 'idle drawn at full alpha');
    assertEq(firstDraw(g32[0]).filter, 'none', 'idle drawn unfiltered');
    assert(g32.every((g) => opsOf(g, 'drawImage').every((d) => !/grayscale/.test(d.filter))),
      'no static frame is desaturated');

    // The artwork's corners are cut (transparent). Every frame rebuilds the
    // square tile with black under it, draws, then cuts itself back to the
    // artwork's alpha, so its corners match the static icon in every state.
    const idle = g32[0] || [];
    const plate = opsOf(idle, 'fillRect')[0];
    assert(!!plate && plate.fillStyle === '#000000' && plate.w === 32 && plate.h === 32
      && plate.composite === 'source-over' && idle.indexOf(plate) < idle.indexOf(firstDraw(idle)),
    'idle paints the black square under the artwork first');
    assert(g32.every((g) => !!cutOf(g, 32)), 'every static frame ends with the corner cut');
    assertEq(typeof w.api.setConnected, 'undefined',
      'the icon API has no connection switch that could dim it');
  }

  {
    // An install upgraded from a build that dimmed the icon while its server
    // relay was down. Neither leftover -- the install-wide flag in local storage
    // or the connected field in the stored intent -- may dim the new icon.
    const w = makeWorker({
      local: { fsbActionIconRelaySeen: true },
      session: { [INTENT_KEY]: { animating: false, claims: {}, resolved: null, connected: false, updatedAt: 1 } }
    });
    await w.api.init({ hasLiveSession: () => false });
    assertEq(w.emits.length, 1, 'legacy relay state still emits exactly one resting frame');
    assertEq(w.emits[0].imageData[32].seq, 2, 'legacy relay state rests on the undimmed idle frame');
    assert(!Object.prototype.hasOwnProperty.call(w.sessionStore[INTENT_KEY] || {}, 'connected'),
      'the rewritten intent drops the legacy connected field');
    assertEq(w.localStore.fsbActionIconRelaySeen, true,
      'the icon does not rewrite the legacy flag');
  }

  // -------------------------------------------------------------------------
  console.log('\nICON-04: watchdog alarm armed only while a loop is owed');
  // -------------------------------------------------------------------------

  {
    const w = makeWorker();
    await w.api.init({ hasLiveSession: () => false });

    const createdFor = () => w.alarmLog.created.filter((a) => a.name === WATCHDOG).length;
    const clearedFor = () => w.alarmLog.cleared.filter((n) => n === WATCHDOG).length;

    assertEq(createdFor(), 0, 'idle worker arms no watchdog');
    assert(clearedFor() >= 1, 'idle init clears any watchdog a previous generation left');

    const armedBeforeSession = createdFor();
    w.api.noteActivity(1, 'orbit');
    await flush();
    assertEq(createdFor(), armedBeforeSession + 1, 'starting an animation arms the watchdog once');
    const lastAlarm = w.alarmLog.created[w.alarmLog.created.length - 1];
    assertEq(lastAlarm && lastAlarm.info && lastAlarm.info.periodInMinutes, 0.5,
      'watchdog uses the 30s periodic floor');

    // The bug this guards: create() on an existing name restarts the period, so
    // re-arming on every state change would defer the watchdog forever.
    w.api.noteActivity(1, 'sweep');
    await flush();
    w.api.noteActivity(1, 'orbit');
    await flush();
    w.api.beginCapability(1);
    await flush();
    assertEq(createdFor(), armedBeforeSession + 1,
      'activity churn does NOT re-create the alarm (no period reset)');

    // A watch outranks the activity, so it takes over rather than going idle.
    w.api.setWatching(true, 2);
    await flush();
    assertEq(w.timerCount(), 1, 'the watch takes over and still owes a loop');

    const clearedBefore = clearedFor();
    w.api.setWatching(false, 2);
    w.api.endCapability(1);
    w.advance(ACTIVITY_TTL_MS + 1);
    w.expireTimeouts();
    await flush();
    assertEq(clearedFor() > clearedBefore, true, 'the last claim ending clears the watchdog');
    assertEq(w.timerCount(), 0, 'the last claim ending stops the frame loop');
  }

  // -------------------------------------------------------------------------
  console.log('\nICON-05a: acting traces the rounded tile\'s outline');
  // -------------------------------------------------------------------------

  {
    const w = makeWorker();
    await w.api.init({ hasLiveSession: () => false });

    const acting = await renderActivity(w, 'orbit');
    assertEq(acting[32].length, Math.round(4000 / 66),
      'acting still builds one 4-second cycle of orbit frames');
    assert(!/createConicGradient|strokeBeadConic|conicGradients/.test(ICON_SRC),
      'Orbit no longer carries a circular/conic-gradient code path');

    assert(ICON_SRC.includes('var CORNER_RATIO = 30 / 128;'),
      'the icon declares the corner radius its PNGs are cut with');

    const close = (a, b, tol = 1e-7) => Math.abs(a - b) <= tol;
    const pointsOf = (stroke) => (stroke && stroke.path || [])
      .filter((p) => p.kind === 'moveTo' || p.kind === 'lineTo');
    const arcEnd = (a) => ({ x: a.cx + a.r * Math.cos(a.a1), y: a.cy + a.r * Math.sin(a.a1) });
    const strokeAlpha = (stroke) => {
      const hit = stroke && String(stroke.strokeStyle).match(/,\s*([\d.]+)\)\s*$/);
      return hit ? Number(hit[1]) : NaN;
    };

    for (const size of [16, 32]) {
      const width = ORBIT_WIDTH_RATIO * size;
      const half = width / 2;
      const far = size - half;
      const side = size - width;
      // The bead's centreline: the rounded tile outline inset by half the stroke,
      // worked out here independently of the module. Its corner arcs share their
      // centres with the tile's own corners, so the bead's outer edge runs exactly
      // along the tile's curve.
      const tileRadius = CORNER_RATIO * size;
      const rc = Math.min(side / 2, Math.max(0, tileRadius - half));
      const straight = side - 2 * rc;
      const quarter = Math.PI / 2 * rc;
      const perimeter = 4 * (straight + quarter);
      const centres = {
        tr: { x: size - tileRadius, y: tileRadius },
        br: { x: size - tileRadius, y: size - tileRadius },
        bl: { x: tileRadius, y: size - tileRadius },
        tl: { x: tileRadius, y: tileRadius }
      };
      const arcAt = (corner, angle) => ({
        x: centres[corner].x + rc * Math.cos(angle),
        y: centres[corner].y + rc * Math.sin(angle)
      });
      const runs = [
        { len: straight, at: (t) => ({ x: half + rc + t, y: half }) },
        { len: quarter, at: (t) => arcAt('tr', -Math.PI / 2 + t / rc) },
        { len: straight, at: (t) => ({ x: far, y: half + rc + t }) },
        { len: quarter, at: (t) => arcAt('br', t / rc) },
        { len: straight, at: (t) => ({ x: far - rc - t, y: far }) },
        { len: quarter, at: (t) => arcAt('bl', Math.PI / 2 + t / rc) },
        { len: straight, at: (t) => ({ x: half, y: far - rc - t }) },
        { len: quarter, at: (t) => arcAt('tl', Math.PI + t / rc) }
      ];
      const pointAt = (distance) => {
        let d = ((distance % perimeter) + perimeter) % perimeter;
        for (const run of runs) {
          if (d <= run.len) return run.at(d);
          d -= run.len;
        }
        return runs[0].at(0);
      };
      const onStraight = (p) => {
        const along = (v) => v >= half + rc - 1e-7 && v <= far - rc + 1e-7;
        if (close(p.y, half) && along(p.x)) return 'top';
        if (close(p.x, far) && along(p.y)) return 'right';
        if (close(p.y, far) && along(p.x)) return 'bottom';
        if (close(p.x, half) && along(p.y)) return 'left';
        return null;
      };
      const cornerOf = (a) => Object.keys(centres)
        .find((k) => close(a.cx, centres[k].x) && close(a.cy, centres[k].y)) || null;
      // A segment that starts inside a corner opens with a moveTo on the curve.
      const onCurve = (p) => Object.keys(centres).some((k) => {
        const c = centres[k];
        const outward = (k[1] === 'r' ? p.x >= c.x - 1e-7 : p.x <= c.x + 1e-7)
          && (k[0] === 'b' ? p.y >= c.y - 1e-7 : p.y <= c.y + 1e-7);
        return outward && close(Math.hypot(p.x - c.x, p.y - c.y), rc);
      });
      const arcStart = (a) => ({ x: a.cx + a.r * Math.cos(a.a0), y: a.cy + a.r * Math.sin(a.a0) });

      const frames = acting[size];
      const firstFrame = frames[0] || [];
      const strokes = opsOf(firstFrame, 'stroke');

      assert(rc > 0 && straight > 0, `${size}px: the orbit has both straight runs and rounded corners`);
      assertEq(opsOf(firstFrame, 'conic').length, 0, `${size}px: Orbit draws no conic gradient`);
      assertEq(strokes.length, BEAD_SEGMENTS, `${size}px: Orbit uses the locked segment count`);
      assert(strokes.every((s) => s.lineCap === 'butt' && s.lineJoin === 'miter'),
        `${size}px: segments use butt caps and miter joins`);
      assert(frames.every((f) => !!cutOf(f, size)), `${size}px: every Orbit frame ends with the corner cut`);

      const firstPoints = pointsOf(strokes[0]);
      const start = firstPoints[0] || { x: NaN, y: NaN };
      assertClose(start.x, size / 2, 1e-7, `${size}px: progress 0 starts at top centre`);
      assertClose(start.y, half, 1e-7, `${size}px: top edge sits half a stroke inside`);

      const lastPath = (strokes[strokes.length - 1] || {}).path || [];
      const lastEntry = lastPath[lastPath.length - 1] || {};
      const end = lastEntry.kind === 'arc' ? arcEnd(lastEntry) : lastEntry;
      const expectedEnd = pointAt(straight / 2 + BEAD_FRACTION * perimeter);
      assert(close(end.x, expectedEnd.x) && close(end.y, expectedEnd.y),
        `${size}px: trailing edge lands exactly 12% of the rounded outline after the start`);

      const firstAlpha = strokeAlpha(strokes[0]);
      const middleAlpha = strokeAlpha(strokes[Math.floor(strokes.length / 2)]);
      const lastAlpha = strokeAlpha(strokes[strokes.length - 1]);
      const expectedEdgeAlpha = (0.5 / BEAD_SEGMENTS) / (FADE_FRACTION / BEAD_FRACTION);
      assertClose(firstAlpha, expectedEdgeAlpha, 1e-9, `${size}px: leading fade is preserved`);
      assertClose(lastAlpha, expectedEdgeAlpha, 1e-9, `${size}px: trailing fade is preserved`);
      assertClose(middleAlpha, 1, 1e-9, `${size}px: bead centre remains fully opaque`);

      let allOnOutline = true;
      let arcsConcentric = true;
      let arcsContinuous = true;
      let noDiagonals = true;
      const visited = new Set();
      for (const frame of frames) {
        for (const stroke of opsOf(frame, 'stroke')) {
          let prev = null;
          for (const entry of stroke.path || []) {
            if (entry.kind === 'arc') {
              const corner = cornerOf(entry);
              if (!corner || !close(entry.r, rc)) arcsConcentric = false;
              if (corner) visited.add(corner);
              const from = arcStart(entry);
              if (!prev || !close(prev.x, from.x, 1e-6) || !close(prev.y, from.y, 1e-6)) arcsContinuous = false;
              prev = arcEnd(entry);
              continue;
            }
            if (entry.kind !== 'moveTo' && entry.kind !== 'lineTo') continue;
            const run = onStraight(entry);
            if (!run && !(entry.kind === 'moveTo' && onCurve(entry))) allOnOutline = false;
            if (run) visited.add(run);
            if (entry.kind === 'lineTo' && prev && !close(prev.x, entry.x) && !close(prev.y, entry.y)) {
              noDiagonals = false;
            }
            prev = entry;
          }
        }
      }
      assert(allOnOutline, `${size}px: every Orbit coordinate lies on the inset outline`);
      assert(arcsConcentric, `${size}px: every corner arc shares its centre with the tile's own rounded corner`);
      assert(arcsContinuous, `${size}px: every arc starts where the path already is, so no stray line joins it`);
      assertClose(rc + half, tileRadius, 1e-9, `${size}px: so the bead's outer edge is the tile's corner curve`);
      assert(noDiagonals, `${size}px: no straight segment shortcuts diagonally across a corner`);
      assertEq(Array.from(visited).sort().join(','), 'bl,bottom,br,left,right,tl,top,tr',
        `${size}px: one cycle visits all four sides and all four corners`);

      const cornerStroke = opsOf(frames[1] || [], 'stroke').find((stroke) =>
        (stroke.path || []).some((p) => p.kind === 'arc' && cornerOf(p) === 'tr'));
      assert(!!cornerStroke, `${size}px: a corner-crossing frame follows the top-right curve`);
      assert(!!cornerStroke && (cornerStroke.path || []).some((p) => onStraight(p) === 'top'),
        `${size}px: and joins it from the top side's straight run`);

      const nextStart = pointsOf(opsOf(frames[1] || [], 'stroke')[0])[0] || { x: NaN, y: NaN };
      assert(close(nextStart.y, half) && nextStart.x > start.x,
        `${size}px: frame progression moves clockwise from top centre`);
    }
  }

  // -------------------------------------------------------------------------
  console.log('\nICON-05b: thinking is the indeterminate sweep bar');
  // -------------------------------------------------------------------------

  {
    const w = makeWorker();
    await w.api.init({ hasLiveSession: () => false });
    const thinking = await renderActivity(w, 'sweep');
    const frames = thinking[32];

    assertEq(frames.length, Math.round(1200 / 66), 'thinking builds one cycle of sweep frames');
    const f0 = frames[0] || [];

    assert(frames.every((f) => !!cutOf(f, 32)), 'every sweep frame ends with the corner cut');
    assertEq(opsOf(f0, 'arc').length, 0, 'the sweep carries no orbit bead');
    assertEq(opsOf(f0, 'fill').length, 2, 'two fills: the track and the moving fill');
    assertEq(opsOf(f0, 'clip').length, 1, 'the fill is clipped to the track, as overflow:hidden does');
    assertEq(opsOf(f0, 'save').length, 1, 'the clip is scoped by save/restore');
    assertEq(opsOf(f0, 'restore').length, 1, 'the clip is released');

    const track = opsOf(f0, 'fill')[0];
    assertEq(track && track.fillStyle, 'rgba(255, 255, 255, 0.1)', 'track uses the canonical track colour');
    const trackRect = track && track.path.find((p) => p.kind === 'rect' || p.kind === 'arcTo');
    assert(!!trackRect, 'track is a real path, not an empty one');

    // Geometry: 59.4% wide, 2px tall at 32, centred on the clear band at y 0.75.
    const trackW = 0.594 * 32;
    const grads = opsOf(f0, 'linear');
    assertEq(grads.length, 1, 'the moving fill uses one linear gradient');
    const g0 = grads[0] || { stops: [] };
    assertEq(g0.stops.length, 2, 'gradient runs head -> tail');
    assertEq(g0.stops[0] && g0.stops[0].color, '#ff8c00', 'gradient head is the canonical #FF8C00');
    assertEq(g0.stops[1] && g0.stops[1].color, '#ff6600', 'gradient tail is the canonical #FF6600');
    assertClose(g0.x1 - g0.x0, 0.38 * trackW, 1e-6, 'gradient spans exactly the 38% fill width');

    // The fill travels -120% -> +320% of its OWN width across the cycle.
    const fillW = 0.38 * trackW;
    const trackX = (32 - trackW) / 2;
    const fillXAt = (i) => {
      const g = opsOf(frames[i] || [], 'linear')[0];
      return g ? g.x0 : NaN;
    };
    assertClose(fillXAt(0), trackX + (-1.2 * fillW), 1e-6, 'progress 0 starts the fill fully off the left');
    const last = frames.length - 1;
    assert(fillXAt(last) > trackX + trackW, 'the fill ends past the right edge of the track');
    let monotonic = true;
    for (let i = 1; i < frames.length; i++) {
      if (!(fillXAt(i) > fillXAt(i - 1))) monotonic = false;
    }
    assert(monotonic, 'the sweep advances monotonically across the cycle');

    // ease-in-out means the midpoint is the midpoint, and the ends are slower.
    const mid = frames.length >> 1;
    const span = fillXAt(last) - fillXAt(0);
    assertClose((fillXAt(mid) - fillXAt(0)) / span, 0.5, 0.06,
      'ease-in-out puts the halfway frame near the halfway position');
    assert((fillXAt(1) - fillXAt(0)) < (fillXAt(mid) - fillXAt(mid - 1)),
      'ease-in-out starts slower than it runs at the midpoint');

    // At 16 the track collapses to a single pixel row and must still be drawn.
    const small = thinking[16][0] || [];
    const smallTrack = opsOf(small, 'fill')[0];
    assert(!!smallTrack, '16px still paints a track');
    const rect16 = smallTrack.path.find((p) => p.kind === 'rect');
    assert(!!rect16 && rect16.h >= 1, '16px track is at least one physical pixel tall');
    assert(!!rect16 && rect16.y + rect16.h <= 16, '16px track stays inside the tile');
  }

  // -------------------------------------------------------------------------
  console.log('\nICON-05c: calling is an inset ring with an inward ping');
  // -------------------------------------------------------------------------

  {
    const w = makeWorker();
    await w.api.init({ hasLiveSession: () => false });
    const calling = await renderCapability(w);
    const frames = calling[32];
    assertEq(frames.length, Math.round(1600 / 66), 'calling builds one cycle of ring frames');

    // Scaled for legibility: the design's 3/128 is 0.75px at 32, and the 1px
    // hairline it floored to did not read as a pulse at toolbar size.
    assertEq(opsOf(frames[0] || [], 'stroke')[0].lineWidth, 2, 'ring is 2px at 32');
    assertEq(opsOf(calling[16][0] || [], 'stroke')[0].lineWidth, 1, 'ring is 1px at 16');

    const f0 = frames[0] || [];
    assertEq(opsOf(f0, 'arc').length, 0, 'the ring carries no orbit bead');
    const s0 = opsOf(f0, 'stroke');
    assertEq(s0.length, 2, 'progress 0 draws the inset ring plus the ping');
    assert(/139, 92, 246/.test(s0[0] && s0[0].strokeStyle || ''), 'ring uses the capability violet');

    // Both strokes trace the tile's rounded outline: roundRectPath records
    // moveTo(x + r, y) and then the four corners as arcTo, clockwise from top-right.
    const boxOf = (stroke) => {
      const path = (stroke && stroke.path) || [];
      const move = path.find((p) => p.kind === 'moveTo');
      const corners = path.filter((p) => p.kind === 'arcTo');
      if (!move || corners.length !== 4) return null;
      const x = corners[3].x1;
      return { x, y: move.y, w: corners[0].x1 - x, h: corners[1].y1 - move.y, r: corners[0].r };
    };
    assert(frames.every((f) => !!cutOf(f, 32)), 'every ring frame ends with the corner cut');
    const ringBox = boxOf(s0[0]);
    const ringHalf = s0[0] ? s0[0].lineWidth / 2 : NaN;
    assert(!!ringBox, 'the ring is a rounded-rectangle stroke');
    assert(!!ringBox && ringBox.x === ringHalf && ringBox.y === ringHalf,
      'the ring is inset by half its own stroke width, so it sits fully inside the tile');
    assert(!!ringBox && ringBox.x + ringBox.w + ringHalf <= 32,
      'the ring stays inside the 32px tile');
    assertClose(ringBox ? ringBox.r : NaN, CORNER_RATIO * 32 - ringHalf, 1e-9,
      'its corners are the tile\'s curve shrunk by the same inset, so its outer edge is the tile\'s edge');

    // Alpha dips to the 70% stop and recovers by 100%.
    const alphaOf = (i) => {
      const st = opsOf(frames[i] || [], 'stroke')[0];
      const hit = st && String(st.strokeStyle).match(/,\s*([\d.]+)\)\s*$/);
      return hit ? Number(hit[1]) : NaN;
    };
    assertClose(alphaOf(0), 0.9, 1e-6, 'ring starts at the 0% alpha of 0.9');
    const dipIdx = Math.round(0.7 * frames.length);
    assertClose(alphaOf(Math.min(dipIdx, frames.length - 1)), 0.35, 0.06,
      'ring dips to 0.35 at the 70% stop');
    assert(alphaOf(frames.length - 1) > alphaOf(dipIdx - 1),
      'ring recovers between the 70% and 100% stops');

    // The ping travels INWARD and fades out, then stops being drawn entirely.
    const pingBox = (i) => boxOf(opsOf(frames[i] || [], 'stroke')[1]);
    const p0 = pingBox(0);
    const pMid = pingBox(Math.round(0.35 * frames.length));
    assert(!!p0 && !!pMid, 'the ping is drawn early in the cycle');
    assert(!!p0 && !!pMid && pMid.x > p0.x && pMid.w < p0.w,
      'the ping contracts inward rather than spreading outward');
    assert(!!p0 && !!pMid && [p0, pMid].every((b) => Math.abs(b.r - (CORNER_RATIO * 32 - b.x)) <= 1e-9),
      'the ping keeps the tile\'s curve at every inset');
    // Full travel is CAP_PING_INSET_RATIO * size; at 32 that is ~4.8px.
    const pLate = pingBox(Math.round(0.65 * frames.length));
    assert(!!pLate && (pLate.x - p0.x) > 4,
      'the ping travels at least 4px inward before it fades out');
    assertEq(opsOf(frames[frames.length - 1] || [], 'stroke').length, 1,
      'after the 70% stop only the ring remains -- the ping has finished');
  }

  // -------------------------------------------------------------------------
  console.log('\nICON-05d: the breathe moves the MARK, never the plate');
  // -------------------------------------------------------------------------

  {
    const w = makeWorker();
    await w.api.init({ hasLiveSession: () => false });
    w.resetOps(16);
    w.resetOps(32);
    w.api.setWatching(true);
    await flush();
    const frames16 = w.groups(16);
    const frames = w.groups(32);
    assertEq(frames.length, Math.round(2400 / 66), 'watching builds one cycle of breathe frames');
    assertEq(frames16.length, frames.length, 'Breathe builds the same cycle at 16px and 32px');

    const f0 = frames[0] || [];
    assertEq(opsOf(f0, 'arc').length, 0, 'breathe draws no bead');
    assertEq(opsOf(f0, 'stroke').length, 0, 'breathe draws no ring');

    // THE regression this guards. The artwork is a flat tile, so fading it fades
    // the whole icon -- the plate has to be repainted solid and the mark
    // composited over it, exactly as the design nests the lockup inside a static
    // black container. The frame's corner cut then rounds the plate with the rest.
    const plateAt = (frameSet, i) => opsOf(frameSet[i] || [], 'fillRect')[0];
    const plate0 = plateAt(frames, 0);
    assert(!!plate0, 'every breathe frame repaints the plate');
    assertEq(plate0 && plate0.fillStyle, '#000000', 'the plate is solid black');
    assertEq(plate0 && plate0.w, 32, 'and covers the whole tile');
    assertEq(plate0 && plate0.composite, 'source-over', 'painted normally, not blended');
    assert(frames.every((f) => !!cutOf(f, 32)) && frames16.every((f) => !!cutOf(f, 16)),
      'every breathe frame ends with the corner cut, at 16px and 32px');

    // The mark is the last ordinary bitmap draw -- the glow pass, when present,
    // precedes it, and only the corner cut follows it.
    const markAt = (frameSet, i) => {
      const draws = opsOf(frameSet[i] || [], 'drawImage')
        .filter((d) => d.source === 'bitmap' && d.composite !== 'destination-in');
      return draws[draws.length - 1] || {};
    };
    const glowAt = (frameSet, i) => opsOf(frameSet[i] || [], 'drawImage').find((d) => d.source === 'scratch');
    const mid = frames.length >> 1;

    assertClose(markAt(frames, 0).alpha, BREATHE_MIN_ALPHA, 1e-6,
      'the mark starts at the stronger 0% opacity trough');
    assertClose(markAt(frames, mid).alpha, 1, 1e-6, 'and peaks at full opacity at 50%');
    assertClose(markAt(frames, frames.length - 1).alpha, BREATHE_MIN_ALPHA, 0.04,
      'and returns to the stronger opacity trough by 100%');
    assertEq(markAt(frames, mid).composite, 'source-over', 'the mark composites normally over the plate');

    // The glow is built from the mark, so it hugs the lettering rather than
    // haloing the square the way a filter on the tile would.
    assert(!glowAt(frames, 0), 'no glow at the trough, matching drop-shadow(0 0 0)');
    const g = glowAt(frames, mid);
    assert(!!g, 'the peak carries a glow pass');
    assertEq(g && g.composite, 'lighter', 'the glow is added, so the black plate contributes nothing');
    assert(g && /blur\(/.test(g.filter), 'the glow is a blur of the mark');
    assertClose(g ? g.alpha : NaN, BREATHE_GLOW_ALPHA, 1e-6,
      'the glow peaks at the strengthened alpha');

    const blurAt = (frameSet, i) => {
      const hit = glowAt(frameSet, i);
      const m = hit && String(hit.filter).match(/blur\(([\d.]+)px\)/);
      return m ? Number(m[1]) : 0;
    };
    assertClose(blurAt(frames16, mid), BREATHE_GLOW_RATIO * 16, 0.01,
      '16px glow blur peaks at 20/128 of the tile');
    assertClose(blurAt(frames, mid), BREATHE_GLOW_RATIO * 32, 0.01,
      '32px glow blur peaks at 20/128 of the tile');
    assertEq(blurAt(frames, 0), 0, 'glow blur starts at zero, not at full size');
    let blurRises = true;
    for (let i = 1; i <= mid; i++) {
      if (!(blurAt(frames, i) >= blurAt(frames, i - 1))) blurRises = false;
    }
    assert(blurRises, 'glow blur grows monotonically into the peak');

    let rises = true;
    for (let i = 1; i <= mid; i++) {
      if (!(markAt(frames, i).alpha >= markAt(frames, i - 1).alpha)) rises = false;
    }
    assert(rises, 'mark opacity rises monotonically into the peak');

    for (const [size, frameSet] of [[16, frames16], [32, frames]]) {
      const sizeMid = frameSet.length >> 1;
      for (const [phase, frameIndex] of [['trough', 0], ['peak', sizeMid]]) {
        const mark = markAt(frameSet, frameIndex);
        assertEq(mark.x, 0, `Breathe keeps the ${size}px ${phase} fixed on the x axis`);
        assertEq(mark.y, 0, `Breathe keeps the ${size}px ${phase} fixed on the y axis`);
        assertEq(mark.w, size, `Breathe does not scale the ${size}px ${phase} width`);
        assertEq(mark.h, size, `Breathe does not scale the ${size}px ${phase} height`);
      }
    }
  }

  {
    // A context that rejects drop-shadow degrades to an alpha-only breathe
    // rather than disabling the icon.
    const w = makeWorker({ dropShadows: false });
    await w.api.init({ hasLiveSession: () => false });
    w.resetOps(32);
    w.api.setWatching(true);
    await flush();
    const frames = w.groups(32);
    const mid = frames.length >> 1;
    const draw = opsOf(frames[mid] || [], 'drawImage')[0] || {};
    assert(frames.length > 0, 'breathe frames still build without drop-shadow support');
    assertEq(draw.filter, 'none', 'no filter is applied when drop-shadow is unsupported');
    assertClose(draw.alpha, 1, 1e-6, 'the opacity half of breathe still runs');
  }

  // -------------------------------------------------------------------------
  console.log('\nICON-05e: asking is a rounded inset ring with a key dot, inside the corner cut');
  // -------------------------------------------------------------------------

  {
    const w = makeWorker();
    await w.api.init({ hasLiveSession: () => false });
    w.resetOps(16);
    w.resetOps(32);
    w.api.setAsking(1, true);
    await flush();
    const frames = w.groups(32);
    assertEq(frames.length, Math.round(1600 / 66), 'asking builds one cycle of frames');
    const f0 = frames[0] || [];
    const ring = opsOf(f0, 'stroke')[0];
    const path = (ring && ring.path) || [];
    const move = path.find((p) => p.kind === 'moveTo');
    const corners = path.filter((p) => p.kind === 'arcTo');
    const half = ring ? ring.lineWidth / 2 : NaN;
    assert(/255, 140, 0/.test(ring && ring.strokeStyle || ''), 'the ask ring uses the design orange');
    assertEq(corners.length, 4, 'the ask ring traces the tile\'s rounded outline, as the capability ring does');
    assert(!!move && move.y === half && corners.length === 4 && corners[3].x1 === half,
      'the ask ring is inset by half its stroke width, so it sits fully inside the tile');
    assertClose(corners[0] ? corners[0].r : NaN, CORNER_RATIO * 32 - half, 1e-9,
      'its corners are the tile\'s curve shrunk by the same inset');
    const dot = opsOf(f0, 'arc')[0];
    assert(!!dot && dot.cx + dot.r <= 32 && dot.cy + dot.r <= 32, 'the key dot sits inside the tile');
    assert(frames.every((f) => !!cutOf(f, 32)), 'every ask frame ends with the corner cut');
    w.api.setAsking(1, false);
  }

  // -------------------------------------------------------------------------
  console.log('\nICON-06: the breathe loops for as long as a watch is armed');
  // -------------------------------------------------------------------------

  {
    const w = makeWorker();
    await w.api.init({ hasLiveSession: () => false });

    // Static cache order is unchanged: seq 2 is idle@32.
    const IDLE_32 = 2;

    w.api.setWatching(true);
    await flush();
    assertEq(w.timerCount(), 1, 'arming a watch starts a breathe loop');
    assert(w.alarmLog.created.some((a) => a.name === WATCHDOG),
      'the breathe arms the watchdog while it owes a loop');

    w.advance(1000);
    w.tick();
    const midEmits = w.emits.length;
    assert(midEmits > 1, 'the breathe repaints while it runs');

    // It does NOT retire itself -- unbounded by request. The cost is that the
    // service worker stays awake for as long as the watch is armed.
    w.advance(61000);
    w.tick();
    await flush();
    assertEq(w.timerCount(), 1, 'the breathe is still looping a minute later');
    assert(w.emits.length > midEmits, 'and still repainting');

    // Only dropping the claim stops it. The breathe MEANS "a watch is armed", so
    // once it is gone there is nothing left to say and the icon goes to idle.
    w.api.setWatching(false);
    await flush();
    assertEq(w.timerCount(), 0, 'disarming stops the loop');
    assert(w.alarmLog.cleared.includes(WATCHDOG), 'and clears the watchdog');
    assertEq(w.emits[w.emits.length - 1].imageData[32].seq, IDLE_32,
      'disarming drops straight to the idle frame');
  }

  {
    // A live session outranks the ambient breathe.
    const w = makeWorker();
    await w.api.init({ hasLiveSession: () => false });
    w.api.noteActivity(1, 'orbit');
    await flush();
    const before = w.emits.length;
    w.api.setWatching(true);
    await flush();
    w.advance(200);   // past a frame boundary; emit() dedupes identical frames
    w.tick();
    assert(w.emits.length > before, 'a loop keeps running across the takeover');
    assertEq(w.sessionStore[INTENT_KEY].resolved, 'breathe',
      'a watch armed mid-run takes the icon over -- it outranks every activity');
    assertEq(w.sessionStore[INTENT_KEY].claims['watch:global'], 'breathe',
      'and is recorded as a claim');
  }

  // -------------------------------------------------------------------------
  console.log('\nICON-07: a state change restarts cleanly at frame 0');
  // -------------------------------------------------------------------------

  {
    const w = makeWorker();
    await w.api.init({ hasLiveSession: () => false });

    w.api.noteActivity(1, 'orbit');   // 4000ms orbit
    await flush();
    assert(w.timerCount() === 1, 'animating runs exactly one interval');

    // Quarter of the way through the acting cycle.
    w.advance(1000);
    w.api.noteActivity(1, 'sweep'); // 1200ms sweep
    await flush();

    const record = w.sessionStore[INTENT_KEY] || {};
    assertEq(record.resolved, 'sweep', 'intent records the resolved state');
    assertEq(record.animating, true, 'intent records that a loop is owed');
    assertEq(record.claims['session:1'], undefined, 'activity claims are not persisted');

    // Every state owns a distinct form, so there is no visual position worth
    // carrying across a change -- the new form starts at its own frame 0.
    const before = w.emits.length;
    w.tick();
    assert(w.emits.length >= before, 'loop keeps emitting after the state change');
  }

  // -------------------------------------------------------------------------
  console.log('\nICON-08: service-worker eviction recovery');
  // -------------------------------------------------------------------------

  {
    // Worker died mid-animation, session is still live -> restart the loop.
    const w = makeWorker({
      session: { [INTENT_KEY]: { animating: true, claims: { 'watch:1': 'breathe' }, resolved: 'breathe', updatedAt: 1 } }
    });
    await w.api.init({ hasLiveSession: () => true });
    await new Promise((r) => setImmediate(r));
    assertEq(w.timerCount(), 1, 'live session revives the frame loop');
    assertEq(w.alarmLog.created.filter((a) => a.name === WATCHDOG).length, 1,
      'revived loop re-arms the watchdog');
  }

  {
    // Worker died mid-animation, but the session is gone -> snap to static.
    const w = makeWorker({
      session: { [INTENT_KEY]: { animating: true, claims: { 'watch:1': 'breathe' }, resolved: 'breathe', updatedAt: 1 } }
    });
    await w.api.init({ hasLiveSession: () => false });
    await flush();
    // A watch claim legitimately outlives its worker -- the trigger runtime owns
    // it and restores it independently, so no live session is needed to justify
    // it. Only session-scoped claims are dropped when the probe says no.
    assertEq(w.timerCount(), 1, 'a restored watch claim revives its breathe');
    assertEq((w.sessionStore[INTENT_KEY] || {}).resolved, 'breathe',
      'and resolves to the breathe');
  }

  {
    // A stored SESSION claim with no live session behind it is dropped.
    const w = makeWorker({
      session: { [INTENT_KEY]: { animating: true, claims: { 'session:1': 'orbit' }, resolved: 'orbit', updatedAt: 1 } }
    });
    await w.api.init({ hasLiveSession: () => false });
    await flush();
    assertEq(w.timerCount(), 0, 'a stale session claim does not resurrect a loop');
    assertEq((w.sessionStore[INTENT_KEY] || {}).animating, false, 'stale intent is corrected on disk');
    assert(w.alarmLog.cleared.includes(WATCHDOG), 'stale intent clears the watchdog');
  }

  {
    // An in-flight promise cannot survive service-worker eviction. Even if an
    // older generation accidentally wrote Ring into session storage, recovery
    // must not resurrect it without a matching promise that can end it.
    const w = makeWorker({
      session: { [INTENT_KEY]: { animating: true, claims: { 'capability:1': 'ring' }, resolved: 'ring', updatedAt: 1 } }
    });
    await w.api.init({ hasLiveSession: () => true });
    await flush();
    assertEq((w.sessionStore[INTENT_KEY] || {}).resolved, null,
      'service-worker recovery discards a stale capability Ring');
    assertEq(w.timerCount(), 0, 'a stale capability claim cannot revive an animation loop');
  }

  {
    // Base frames fail to render -> the icon disables itself AND retires any beat
    // an earlier generation armed, because repair() no-ops once unavailable.
    const w = makeWorker({ failGlyphs: true });
    await w.api.init({ hasLiveSession: () => true });
    assertEq(w.emits.length, 0, 'a failed frame build paints nothing');
    assert(w.alarmLog.cleared.includes(WATCHDOG), 'a failed frame build retires the watchdog');
    assert(w.errors.some((e) => /base frames failed/.test(e)), 'the frame-build failure is reported once');
  }

  {
    // Degraded environment: no OffscreenCanvas -> every method is a silent no-op.
    const w = makeWorker();
    const ctx = vm.createContext({
      chrome: { action: { setIcon() {} }, storage: {}, alarms: {} },
      console: { log() {}, warn() {}, error() {} }
    });
    vm.runInContext(ICON_SRC, ctx, { filename: 'action-icon.js' });
    await ctx.fsbActionIcon.init({});
    ctx.fsbActionIcon.noteActivity(1, 'orbit');
    ctx.fsbActionIcon.setWatching(true);
    await ctx.fsbActionIcon.repair();
    assert(true, 'a worker without OffscreenCanvas degrades silently instead of throwing');
    assertEq(w.errors.filter((e) => /setIcon failed/.test(e)).length, 0, 'no spurious emit failures');
  }

  // -------------------------------------------------------------------------
  console.log('\nICON-09: the highest-ranked claim wins, across tabs and agents');
  // -------------------------------------------------------------------------

  {
    const w = makeWorker();
    await w.api.init({ hasLiveSession: () => false });
    const resolvedNow = () => (w.sessionStore[INTENT_KEY] || {}).resolved;

    // Rank order is breathe > ring > orbit > sweep. Build it from the bottom up.
    w.api.noteActivity(1, 'sweep');
    await flush();
    assertEq(resolvedNow(), 'sweep', 'a lone driving claim resolves to sweep');

    w.api.noteActivity(2, 'orbit');
    await flush();
    assertEq(resolvedNow(), 'orbit', 'reading outranks driving on another tab');

    w.api.beginCapability(3);
    await flush();
    assertEq(resolvedNow(), 'ring', 'an in-flight capability outranks reading');

    // A watch wins over everything, on any tab -- this is the whole point of
    // putting it top: it is the one state the user armed and is waiting on.
    w.api.setWatching(true, 4);
    await flush();
    assertEq(resolvedNow(), 'breathe', 'a watch outranks every activity on every tab');

    // More activity on other tabs cannot displace it.
    w.api.beginCapability(5);
    w.api.noteActivity(6, 'orbit');
    await flush();
    assertEq(resolvedNow(), 'breathe', 'further activity does not displace the watch');

    // Unwind top-down.
    w.api.setWatching(false, 4);
    await flush();
    assertEq(resolvedNow(), 'ring', 'dropping the watch falls back to the top activity');

    w.api.dropTab(3);
    w.api.dropTab(5);
    await flush();
    assertEq(resolvedNow(), 'orbit', 'then to reading');

    w.api.dropTab(2);
    w.api.dropTab(6);
    await flush();
    assertEq(resolvedNow(), 'sweep', 'then to driving');

    w.api.dropTab(1);
    await flush();
    assertEq(resolvedNow(), null, 'no claims left resolves to idle');
  }

  // -------------------------------------------------------------------------
  console.log('\nICON-10: a watch armed mid-run takes over immediately');
  // -------------------------------------------------------------------------

  {
    const w = makeWorker();
    await w.api.init({ hasLiveSession: () => false });

    w.api.noteActivity(1, 'orbit');
    await flush();
    assertEq((w.sessionStore[INTENT_KEY] || {}).resolved, 'orbit', 'a read is running');

    // The old build DROPPED this outright while a session animated, and MCP
    // sessions stay running for 60s -- so an arm inside that window drew nothing
    // at all. It now wins instantly instead of waiting its turn.
    w.api.setWatching(true, 1);
    await flush();
    assertEq((w.sessionStore[INTENT_KEY] || {}).resolved, 'breathe',
      'arming mid-run takes the icon over at once');
    assertEq((w.sessionStore[INTENT_KEY] || {}).claims['watch:1'], 'breathe',
      'the watch is recorded as a claim');
    assertEq(w.timerCount(), 1, 'and it runs a loop');

    // The activity underneath is still there; it resurfaces when the watch goes.
    w.api.setWatching(false, 1);
    await flush();
    assertEq((w.sessionStore[INTENT_KEY] || {}).resolved, 'orbit',
      'the read underneath resurfaces once the watch is disarmed');
  }

  {
    // init() is called at top level in the service worker, so status updates can
    // land while its async body is still running. The old code dropped those
    // outright (`if (unavailable || !ready) return`); a claim must survive.
    const w = makeWorker();
    const booting = w.api.init({ hasLiveSession: () => true });
    w.api.noteActivity(5, 'orbit');
    await booting;
    await flush();
    assertEq((w.sessionStore[INTENT_KEY] || {}).resolved, 'orbit',
      'an activity claim that races init is honoured, not dropped');

    const w2 = makeWorker();
    const booting2 = w2.api.init({ hasLiveSession: () => true });
    w2.api.setWatching(true, 6);
    await booting2;
    await flush();
    assertEq((w2.sessionStore[INTENT_KEY] || {}).claims['watch:6'], 'breathe',
      'and so is a watch that races it');

    const w3 = makeWorker();
    const booting3 = w3.api.init({ hasLiveSession: () => true });
    w3.api.beginCapability(10);
    await booting3;
    await flush();
    assertEq((w3.sessionStore[INTENT_KEY] || {}).resolved, 'ring',
      'a capability begin that races init is honoured');
    w3.api.endCapability(10);
    await flush();
    assertEq((w3.sessionStore[INTENT_KEY] || {}).resolved, null,
      'the matching capability end still clears a startup-race claim');
  }

  {
    // A live arm during boot coexists with a stored claim rather than being
    // clobbered by the restore.
    const w = makeWorker({
      session: { [INTENT_KEY]: { animating: true, claims: { 'watch:5': 'breathe' }, resolved: 'breathe', updatedAt: 1 } }
    });
    const booting = w.api.init({ hasLiveSession: () => true });
    w.api.setWatching(true, 9);
    await booting;
    await flush();
    const merged = (w.sessionStore[INTENT_KEY] || {}).claims || {};
    assertEq(merged['watch:5'], 'breathe', 'the stored watch is restored');
    assertEq(merged['watch:9'], 'breathe', 'and a watch that raced init survives alongside it');
  }

  {
    // A disarm during boot is also authoritative even though the claim has not
    // been restored into memory yet.
    const w = makeWorker({
      session: { [INTENT_KEY]: { animating: true, claims: { 'watch:5': 'breathe' }, resolved: 'breathe', updatedAt: 1 } }
    });
    const booting = w.api.init({ hasLiveSession: () => true });
    w.api.setWatching(false, 5);
    await booting;
    await flush();
    const restored = (w.sessionStore[INTENT_KEY] || {}).claims || {};
    assertEq(restored['watch:5'], undefined,
      'a watch disarmed during init is not resurrected from persisted intent');
    assertEq(w.timerCount(), 0, 'the stale watch does not restart the breathe loop');
  }

  // -------------------------------------------------------------------------
  console.log('\nICON-11: per-tab claims, so one tab ending does not clear another');
  // -------------------------------------------------------------------------

  {
    const w = makeWorker();
    await w.api.init({ hasLiveSession: () => false });

    w.api.setWatching(true, 1);
    w.api.setWatching(true, 2);
    await flush();
    assertEq(w.timerCount(), 1, 'two watches resolve to one breathe');
    const loopBefore = w.timerIds();
    const settledEmits = w.emits.length;

    // The old global boolean turned this into "nothing is watching" and cost a
    // full breathe every time; per-tab claims make it a no-op.
    w.api.setWatching(false, 2);
    await flush();
    assertEq((w.sessionStore[INTENT_KEY] || {}).resolved, 'breathe',
      'tab 1 is still watching, so the resolved state does not change');
    assertEq(w.timerIds(), loopBefore, 'the same loop keeps running -- no restart');
    assertEq(w.emits.length, settledEmits, 'nothing repaints');

    // Only the last watcher going away drops to idle.
    w.api.setWatching(false, 1);
    await flush();
    assertEq((w.sessionStore[INTENT_KEY] || {}).resolved, null, 'the last watcher clears it');
  }

  {
    // A closed tab cannot keep a claim alive.
    const w = makeWorker();
    await w.api.init({ hasLiveSession: () => false });
    w.api.noteActivity(7, 'orbit');
    w.api.noteActivity(8, 'sweep');
    await flush();
    assertEq((w.sessionStore[INTENT_KEY] || {}).resolved, 'orbit', 'tab 7 is reading');

    w.api.dropTab(7);
    await flush();
    assertEq((w.sessionStore[INTENT_KEY] || {}).resolved, 'sweep',
      'closing the reading tab falls back to the driving claim on tab 8');
    assertEq((w.sessionStore[INTENT_KEY] || {}).claims['session:7'], undefined,
      'the closed tab keeps no claims');

    // Tab id suffixes must not match by accident (":8" vs ":18").
    const w2 = makeWorker();
    await w2.api.init({ hasLiveSession: () => false });
    w2.api.setWatching(true, 18);
    await flush();
    w2.api.dropTab(8);
    await flush();
    assertEq((w2.sessionStore[INTENT_KEY] || {}).claims['watch:18'], 'breathe',
      'dropping tab 8 does not strip tab 18');
  }

  // -------------------------------------------------------------------------
  console.log('\nICON-12: the animation clock starts with the loop, not before it');
  // -------------------------------------------------------------------------

  {
    // Charge 900ms of fake wall-clock to the frame build. If startTime were set
    // before the build (the old bug), the cycle would begin 900ms in and a
    // bounded hold would be 900ms short.
    const w = makeWorker({ buildDelayMs: 450 });   // 2 fetches -> 900ms total
    await w.api.init({ hasLiveSession: () => false });
    const staticEmits = w.emits.length;

    w.api.noteActivity(1, 'orbit');
    await flush();

    // Static cache is seqs 1-6; the acting frames follow, frame f at 32 = 8+2f.
    const first = w.emits[staticEmits];
    assert(!!first, 'the loop emitted a frame');
    assertEq(first && first.imageData[32].seq, 8,
      'the first frame shown is frame 0, not a frame partway into the cycle');
  }

  // -------------------------------------------------------------------------
  console.log('\nICON-16: activity decays; capability and watch claims do not');
  // -------------------------------------------------------------------------

  {
    assert(
      new RegExp('\\bvar ACTIVITY_TTL_MS = ' + ACTIVITY_TTL_MS + ';').test(ICON_SRC),
      'the activity lifetime contract is exactly 60 seconds'
    );

    const w = makeWorker();
    await w.api.init({ hasLiveSession: () => false });

    // A tool call is instantaneous, so the claim has to expire on its own --
    // nothing sends an "I stopped reading" signal.
    w.api.noteActivity(1, 'orbit');
    await flush();
    assertEq((w.sessionStore[INTENT_KEY] || {}).resolved, 'orbit', 'the read is claimed');

    w.advance(ACTIVITY_TTL_MS - 100);
    w.expireTimeouts();
    await flush();
    assertEq((w.sessionStore[INTENT_KEY] || {}).resolved, 'orbit', 'still claimed just under the TTL');

    w.advance(200);
    w.expireTimeouts();
    await flush();
    assertEq((w.sessionStore[INTENT_KEY] || {}).resolved, null, 'the claim decays once the TTL passes');
    assertEq(w.timerCount(), 0, 'and the loop stops');

    // A second call of the same kind refreshes the deadline without restarting
    // the animation that is already on screen.
    w.api.noteActivity(1, 'sweep');
    await flush();
    w.advance(ACTIVITY_TTL_MS - 100);
    w.expireTimeouts();
    await flush();
    const beforeRefresh = w.emits.length;
    w.api.noteActivity(1, 'sweep');
    await flush();
    assertEq(w.timerCount(), 1, 'a repeated animation keeps exactly one scheduler live');
    assertEq(w.emits.length, beforeRefresh,
      'a repeated animation extends its deadline without restarting at frame zero');
    w.advance(200);
    w.expireTimeouts();
    await flush();
    assertEq((w.sessionStore[INTENT_KEY] || {}).resolved, 'sweep',
      'a repeated call survives the original 60-second deadline');

    w.advance(ACTIVITY_TTL_MS - 201);
    w.expireTimeouts();
    await flush();
    assertEq((w.sessionStore[INTENT_KEY] || {}).resolved, 'sweep',
      'the refreshed claim remains active immediately before its new deadline');

    w.advance(2);
    w.expireTimeouts();
    await flush();
    assertEq((w.sessionStore[INTENT_KEY] || {}).resolved, null,
      'the refreshed claim expires immediately after its new deadline');

    // A watch claim carries no expiry at all.
    w.api.setWatching(true, 2);
    await flush();
    w.advance(ACTIVITY_TTL_MS * 10);
    w.expireTimeouts();
    await flush();
    assertEq((w.sessionStore[INTENT_KEY] || {}).resolved, 'breathe',
      'the watch outlives every activity TTL');
  }

  {
    // Each tab keeps one tool claim. A newer call on that tab replaces the old
    // form immediately, even when the replacement has a lower global rank, and
    // receives its own full lifetime.
    const w = makeWorker();
    await w.api.init({ hasLiveSession: () => false });
    w.api.noteActivity(1, 'orbit');
    await flush();
    w.advance(ACTIVITY_TTL_MS - 100);
    w.expireTimeouts();

    w.api.noteActivity(1, 'sweep');
    await flush();
    assertEq((w.sessionStore[INTENT_KEY] || {}).resolved, 'sweep',
      'a same-tab call immediately replaces the previous higher-ranked form');

    w.advance(200);
    w.expireTimeouts();
    await flush();
    assertEq((w.sessionStore[INTENT_KEY] || {}).resolved, 'sweep',
      'the replacement receives a fresh 60-second deadline');

    w.advance(ACTIVITY_TTL_MS - 201);
    w.expireTimeouts();
    await flush();
    assertEq((w.sessionStore[INTENT_KEY] || {}).resolved, 'sweep',
      'the replacement remains active immediately before its own deadline');

    w.advance(2);
    w.expireTimeouts();
    await flush();
    assertEq((w.sessionStore[INTENT_KEY] || {}).resolved, null,
      'the replacement expires immediately after its own deadline');
  }

  {
    // Across tabs, rank remains authoritative. A hidden lower-ranked claim keeps
    // its own deadline and can surface when the higher-ranked claim expires.
    const w = makeWorker();
    await w.api.init({ hasLiveSession: () => false });
    w.api.noteActivity(1, 'orbit');
    await flush();
    w.advance(1000);
    w.api.noteActivity(2, 'sweep');
    await flush();
    assertEq((w.sessionStore[INTENT_KEY] || {}).resolved, 'orbit',
      'a newer lower-ranked claim on another tab does not displace Orbit');

    w.advance(ACTIVITY_TTL_MS - 999);
    w.expireTimeouts();
    await flush();
    assertEq((w.sessionStore[INTENT_KEY] || {}).resolved, 'sweep',
      'the still-live lower-ranked claim surfaces when Orbit expires');
  }

  {
    // The inverse ordering proves an already-expired hidden claim is not
    // resurrected when the claim that suppressed it eventually ends.
    const w = makeWorker();
    await w.api.init({ hasLiveSession: () => false });
    w.api.noteActivity(1, 'sweep');
    await flush();
    w.advance(1000);
    w.api.noteActivity(2, 'orbit');
    await flush();

    w.advance(ACTIVITY_TTL_MS - 999);
    w.expireTimeouts();
    await flush();
    assertEq((w.sessionStore[INTENT_KEY] || {}).resolved, 'orbit',
      'expiring a hidden lower-ranked claim leaves the winner unchanged');

    w.advance(1000);
    w.expireTimeouts();
    await flush();
    assertEq((w.sessionStore[INTENT_KEY] || {}).resolved, null,
      'an expired hidden claim does not reappear after the winner ends');
  }

  {
    // Breathe is controlled by the watch and Ring by the invoke promise. Neither
    // has an activity TTL, and Breathe retains priority while both are active.
    const w = makeWorker();
    await w.api.init({ hasLiveSession: () => false });
    w.api.beginCapability(1);
    w.api.setWatching(true, 2);
    await flush();
    assertEq(w.timeoutCount(), 0, 'a capability claim creates no activity timeout');
    w.advance(ACTIVITY_TTL_MS * 10);
    w.expireTimeouts();
    w.api.setWatching(false, 2);
    await flush();
    assertEq((w.sessionStore[INTENT_KEY] || {}).resolved, 'ring',
      'disarming Breathe reveals the still-running capability after many activity TTLs');

    w.api.endCapability(1);
    await flush();
    assertEq((w.sessionStore[INTENT_KEY] || {}).resolved, null,
      'the final capability end removes Ring immediately with no TTL tail');
  }

  {
    // Activity claims are ephemeral, so they must NOT be persisted -- a timer
    // does not survive eviction and a restored claim would never expire.
    const w = makeWorker();
    await w.api.init({ hasLiveSession: () => false });
    w.api.noteActivity(7, 'orbit');
    w.api.beginCapability(9);
    w.api.setWatching(true, 8);
    await flush();
    const stored = (w.sessionStore[INTENT_KEY] || {}).claims || {};
    assertEq(stored['session:7'], undefined, 'an activity claim is never persisted');
    assertEq(stored['capability:9'], undefined, 'a capability claim is never persisted');
    assertEq(stored['watch:8'], 'breathe', 'a watch claim is');
  }

  // -------------------------------------------------------------------------
  console.log('\nICON-13: the glyphs are decoded once per worker, not per state');
  // -------------------------------------------------------------------------

  {
    const w = makeWorker();
    await w.api.init({ hasLiveSession: () => false });
    const afterInit = w.fetches.length;
    assertEq(afterInit, 2, 'init fetches exactly one PNG per output size');

    // Every state's build used to re-fetch and re-decode both sources.
    for (const activity of ['orbit', 'sweep']) {
      w.api.noteActivity(1, activity);
      await flush();
    }
    w.api.beginCapability(1);
    await flush();
    w.api.setWatching(true, 1);
    await flush();

    assertEq(w.fetches.length, afterInit,
      'building all four states re-fetches nothing -- the decode is cached');
  }

  // -------------------------------------------------------------------------
  console.log('\nICON-14: tools classify by what they DO, reusing the _readOnly flag');
  // -------------------------------------------------------------------------

  {
    const { resolveIconActivity, TOOL_REGISTRY } = require(path.join(ROOT, 'extension/ai/tool-definitions.js'));

    // Reading -- orbit. Read-only is tested FIRST, which is why list_tabs and
    // list_triggers land here rather than with their category-mates.
    for (const t of ['read_page', 'get_text', 'get_attribute', 'get_dom_snapshot',
      'get_page_snapshot', 'get_site_guide', 'search_memory', 'list_tabs',
      'list_triggers', 'get_trigger_status', 'read_sheet']) {
      assertEq(resolveIconActivity(t), 'orbit', `${t} reads -> orbit`);
    }
    // Non-registry read-only tools have no _readOnly flag to consult.
    for (const t of ['list_sessions', 'get_logs', 'get_memory_stats', 'search_capabilities',
      'get_task_status', 'list_credentials']) {
      assertEq(resolveIconActivity(t), 'orbit', `${t} reads -> orbit (off-registry)`);
    }

    // Driving the browser -- sweep.
    for (const t of ['navigate', 'search', 'back', 'go_back', 'go_forward', 'refresh',
      'click', 'type_text', 'press_key', 'check_box', 'hover', 'drag_drop', 'focus',
      'scroll', 'scroll_to_bottom', 'open_tab', 'switch_tab', 'close_tab',
      'click_at', 'drag', 'insert_text']) {
      assertEq(resolveIconActivity(t), 'sweep', `${t} drives -> sweep`);
    }

    assertEq(resolveIconActivity('invoke_capability'), null,
      'invoke_capability leaves generic activity to its dedicated lifecycle');

    // Everything else -- sweep, including unknown and malformed names.
    for (const t of ['execute_js', 'run_task', 'stop_task',
      'fill_sheet', 'set_attribute', 'upload_file', 'trigger', 'fill_credential',
      'use_payment_method', 'end_visual_session']) {
      assertEq(resolveIconActivity(t), 'sweep', `${t} -> sweep (default)`);
    }

    assertEq(resolveIconActivity(''), 'sweep', 'an empty name falls to Sweep');
    assertEq(resolveIconActivity(undefined), 'sweep', 'so does a missing one');
    assertEq(resolveIconActivity('not_a_real_tool'), 'sweep', 'and an unknown one');

    // The split is derived, not hand-listed: every registry tool marked
    // _readOnly must classify as orbit, or the two have drifted apart.
    const drifted = TOOL_REGISTRY
      .filter((t) => t._readOnly === true && resolveIconActivity(t.name) !== 'orbit')
      .map((t) => t.name);
    assertEq(drifted.length, 0,
      `every _readOnly tool classifies as orbit (drifted: ${drifted.join(',') || 'none'})`);
  }

  // -------------------------------------------------------------------------
  console.log('\nICON-15: the wire carries FSB verbs, not MCP tool names');
  // -------------------------------------------------------------------------

  {
    const { resolveIconActivity, TOOL_REGISTRY } = require(path.join(ROOT, 'extension/ai/tool-definitions.js'));

    // manual.ts sends `tool: tool._contentVerb || tool._cdpVerb || tool.name`, so
    // roughly half the interaction tools arrive under a different spelling. A
    // name-keyed map would silently classify all of them as the default.
    assertEq(resolveIconActivity('type'), 'sweep', 'type_text arrives as "type"');
    assertEq(resolveIconActivity('toggleCheckbox'), 'sweep', 'check_box arrives as "toggleCheckbox"');
    assertEq(resolveIconActivity('cdpClickAt'), 'sweep', 'click_at arrives as "cdpClickAt"');
    assertEq(resolveIconActivity('siteSearch'), 'sweep', 'search arrives as "siteSearch"');
    assertEq(resolveIconActivity('scrollToBottom'), 'sweep', 'scroll_to_bottom arrives as "scrollToBottom"');
    assertEq(resolveIconActivity('readPage'), 'orbit', 'read_page arrives as "readPage"');
    assertEq(resolveIconActivity('getAttribute'), 'orbit', 'get_attribute arrives as "getAttribute"');
    assertEq(resolveIconActivity('setAttribute'), 'sweep', 'set_attribute arrives as "setAttribute"');

    // Exhaustive: every verb must resolve to the same class as its tool name.
    const mismatched = TOOL_REGISTRY
      .filter((t) => t._contentVerb || t._cdpVerb)
      .filter((t) => resolveIconActivity(t._contentVerb || t._cdpVerb) !== resolveIconActivity(t.name))
      .map((t) => t.name);
    assertEq(mismatched.length, 0,
      `every verb classifies like its tool name (mismatched: ${mismatched.join(',') || 'none'})`);
  }

  // -------------------------------------------------------------------------
  console.log('\nICON-17: the autopilot animation preference gates toolbar activity');
  // -------------------------------------------------------------------------

  {
    const resolveCall = 'const activity = classifyIcon(call.name);';
    // With the run's id since the icon rests when that run is over (ICON-26).
    const activityCall = 'if (activity) icon.noteActivity(run.session.tabId, activity, run.sessionId);';
    const resolveIndex = AGENT_LOOP_SRC.indexOf(resolveCall);
    const callIndex = AGENT_LOOP_SRC.indexOf(activityCall);
    const tryIndex = AGENT_LOOP_SRC.lastIndexOf('try {', callIndex);
    const gateIndex = AGENT_LOOP_SRC.lastIndexOf('session.animatedActionHighlights !== false', callIndex);
    assert(callIndex >= 0, 'the autopilot still reports classified toolbar activity');
    assert(resolveIndex >= 0 && resolveIndex < callIndex,
      'the autopilot skips generic activity when classification returns null');
    assert(gateIndex > tryIndex && gateIndex < callIndex,
      'an explicit false animation preference gates the autopilot activity call');
    assert(AGENT_LOOP_SRC.includes('animateActionIcon: session.animatedActionHighlights'),
      'the same preference is passed to the dedicated capability lifecycle');
    assertEq((AGENT_LOOP_SRC.match(/session\.animatedActionHighlights !== false/g) || []).length, 1,
      'the preference uses one strict false gate so true and legacy undefined values remain enabled');
  }

  // -------------------------------------------------------------------------
  console.log('\nICON-18: Ring belongs only to balanced capability lifecycles');
  // -------------------------------------------------------------------------

  {
    const w = makeWorker();
    await w.api.init({ hasLiveSession: () => false });
    const resolvedNow = () => (w.sessionStore[INTENT_KEY] || {}).resolved;

    w.api.noteActivity(1, 'ring');
    assertEq(resolvedNow(), null, 'generic noteActivity cannot claim Ring');
    assertEq(w.timeoutCount(), 0, 'a rejected generic Ring creates no expiry timer');

    const emitsBefore = w.emits.length;
    w.api.beginCapability(1);
    assertEq(resolvedNow(), 'ring', 'beginCapability claims Ring');
    assertEq(w.emits.length, emitsBefore + 1,
      'beginCapability paints the cached kickoff frame synchronously');
    assertEq(w.emits[w.emits.length - 1].imageData[32].seq, 6,
      'the immediate frame is the cached Ring kickoff');
    await flush();
    assertEq(w.timerCount(), 1, 'Ring repeats while the capability remains unsettled');

    w.advance(1600 * 3);
    w.tick();
    assertEq(w.timerCount(), 1, 'Ring keeps cycling beyond one 1.6-second period');

    w.api.beginCapability(1);
    w.api.endCapability(1);
    assertEq(resolvedNow(), 'ring', 'one same-tab end cannot clear a concurrent invoke');
    w.api.endCapability(1);
    assertEq(resolvedNow(), null, 'the final same-tab end clears Ring immediately');
    assertEq(w.timerCount(), 0, 'the final end stops the Ring loop with no tail');

    w.api.beginCapability(2);
    w.api.beginCapability(3);
    await flush();
    w.api.endCapability(2);
    assertEq(resolvedNow(), 'ring', 'one tab ending cannot clear another tab\'s invoke');
    w.api.dropTab(3);
    assertEq(resolvedNow(), null, 'closing the last invoking tab clears its Ring');
    w.api.endCapability(3);
    assertEq(resolvedNow(), null, 'a late end after tab cleanup is harmless');
  }

  {
    const w = makeWorker();
    await w.api.init({ hasLiveSession: () => false });
    w.api.noteActivity(4, 'sweep');
    w.api.beginCapability(4);
    await flush();
    assertEq((w.sessionStore[INTENT_KEY] || {}).resolved, 'ring',
      'Ring retains its existing priority over Sweep');

    w.killIntervals();
    assertEq(w.timerCount(), 0, 'the test can simulate a lost service-worker frame timer');
    await w.api.repair();
    await flush();
    assertEq(w.timerCount(), 1, 'watchdog repair revives an owed capability Ring loop');

    w.api.endCapability(4);
    assertEq((w.sessionStore[INTENT_KEY] || {}).resolved, 'sweep',
      'ending Ring immediately reveals an existing generic Sweep claim');
  }

  // -------------------------------------------------------------------------
  console.log('\nICON-19: exact-pixel dedupe preserves the original visible timeline');
  // -------------------------------------------------------------------------

  {
    const w = makeWorker();
    await w.api.init({ hasLiveSession: () => false });
    const before = w.emits.length;
    const startedAt = w.nowValue();
    w.api.noteActivity(1, 'sweep');
    await flush();

    const firstRequest = w.emits[before];
    assertEq(w.nextAnimationDelay(), FRAME_INTERVAL_MS * 2,
      'Sweep skips the 66ms poll whose rounded frame is still frame zero');

    const observedTimes = [0];
    const observedRequests = [firstRequest];
    while (w.nowValue() - startedAt <= 1320) {
      const delay = w.nextAnimationDelay();
      if (delay === null || w.nowValue() - startedAt + delay > 1320) break;
      w.advance(delay);
      const callsBefore = w.emits.length;
      w.tick();
      await flush();
      if (w.emits.length > callsBefore) {
        observedTimes.push(w.nowValue() - startedAt);
        observedRequests.push(w.emits[w.emits.length - 1]);
      }
    }

    const expectedTimes = [0];
    let priorIndex = 0;
    for (let elapsed = FRAME_INTERVAL_MS; elapsed <= 1320; elapsed += FRAME_INTERVAL_MS) {
      const index = Math.min(17, Math.floor(((elapsed % 1200) / 1200) * 18));
      if (index === priorIndex) continue;
      priorIndex = index;
      expectedTimes.push(elapsed);
    }
    assertEq(observedTimes.join(','), expectedTimes.join(','),
      'deadline scheduling requests every distinct Sweep frame on the original 66ms grid');
    const wrappedFrame = observedTimes.indexOf(1254);
    assert(wrappedFrame > 0 && observedRequests[wrappedFrame] === firstRequest,
      'a cached request object is reused when the cycle returns to frame zero');
  }

  {
    // The stub makes every rendered ImageData byte-identical. Production data is
    // interned only after comparing both 16px and 32px byte arrays, so this is a
    // direct proof that skipped work cannot change the displayed result.
    const w = makeWorker({ identicalPixels: true });
    await w.api.init({ hasLiveSession: () => false });
    const before = w.emits.length;
    w.api.setWatching(true, 2);
    await flush();
    assertEq(w.emits.length, before,
      'a state transition emits nothing when both output sizes are byte-identical');
    assertEq(w.timerCount(), 0,
      'an entirely byte-identical cycle schedules no empty frame timer');
    assertEq((w.sessionStore[INTENT_KEY] || {}).resolved, 'breathe',
      'pixel dedupe does not alter the continuous watching state');
  }

  // -------------------------------------------------------------------------
  console.log('\nICON-20: setIcon backpressure and failure retry are bounded');
  // -------------------------------------------------------------------------

  {
    const w = makeWorker({ deferSetIcon: true });
    await w.api.init({ hasLiveSession: () => false });
    assertEq(w.pendingIconCount(), 1, 'init starts one asynchronous icon update');
    w.resolveNextIcon();
    await flush();

    const before = w.emits.length;
    w.api.noteActivity(1, 'sweep');
    await flush();
    assertEq(w.pendingIconCount(), 1, 'Sweep starts with exactly one update in flight');

    w.advance(132);
    w.tick();
    w.advance(132);
    w.tick();
    await flush();
    assertEq(w.emits.length, before + 1,
      'slow setIcon does not enqueue stale browser API calls for intermediate frames');
    assertEq(w.maxIconInFlight(), 1, 'setIcon concurrency never exceeds one');

    w.resolveNextIcon();
    await flush();
    assertEq(w.emits.length, before + 2, 'completion drains exactly one latest frame');
    assertEq(w.emits[w.emits.length - 1].imageData[32].seq, 14,
      'the drained frame matches the current wall-clock phase, not the oldest queued phase');
    w.resolveNextIcon();
    await flush();
  }

  {
    const w = makeWorker({ deferSetIcon: true });
    await w.api.init({ hasLiveSession: () => false });
    w.resolveNextIcon();
    await flush();
    w.api.noteActivity(1, 'orbit');
    await flush();
    w.rejectNextIcon(new Error('browser busy'));
    await flush();

    assertEq(w.timerCount(), 0, 'a rejected update pauses the 15fps frame scheduler');
    assertEq(w.retryTimerCount(), 1, 'a rejected update leaves one bounded retry');
    assertEq(w.nextRetryDelay(), 1000, 'the first retry backs off for one second');
    const failedCalls = w.emits.length;

    w.advance(1000);
    w.expireTimeouts();
    await flush();
    assertEq(w.emits.length, failedCalls + 1, 'the backoff retries only the current phase');
    w.rejectNextIcon(new Error('still busy'));
    await flush();
    assertEq(w.nextRetryDelay(), 2000, 'a repeated failure doubles the retry delay');
    assertEq(w.errors.filter((e) => /setIcon failed/.test(e)).length, 1,
      'repeated update failures are logged once');
    assertEq(w.maxIconInFlight(), 1, 'failure recovery also keeps one request in flight');

    w.advance(2000);
    w.expireTimeouts();
    await flush();
    w.resolveNextIcon();
    await flush();
    assertEq(w.retryTimerCount(), 0, 'a successful retry clears the backoff');
    assertEq(w.timerCount(), 1, 'a successful retry resumes the same continuous animation');
  }

  // -------------------------------------------------------------------------
  console.log('\nICON-21: one preference gates Autopilot, MCP, capability, and watch animation');
  // -------------------------------------------------------------------------

  {
    const w = makeWorker({ local: { [ANIMATIONS_KEY]: false } });
    await w.api.init({ hasLiveSession: () => false });
    const idleCalls = w.emits.length;
    w.api.noteActivity(1, 'orbit');
    w.api.beginCapability(2);
    w.api.setWatching(true, 3);
    await flush();
    assertEq(w.emits.length, idleCalls, 'disabled motion emits no frame from any public ingress');
    assertEq(w.timerCount(), 0, 'disabled motion owns no animation scheduler');
    assertEq((w.sessionStore[INTENT_KEY] || {}).claims['watch:3'], 'breathe',
      'disabled motion preserves semantic claims for an immediate re-enable');

    w.setLocal(ANIMATIONS_KEY, true);
    await flush();
    assertEq((w.sessionStore[INTENT_KEY] || {}).resolved, 'breathe',
      're-enabling resolves the same highest-priority claim');
    assertEq(w.timerCount(), 1, 're-enabling starts the unchanged continuous Breathe');

    w.setLocal(ANIMATIONS_KEY, false);
    await flush();
    assertEq(w.timerCount(), 0, 'disabling live motion stops its scheduler immediately');
    assertEq((w.sessionStore[INTENT_KEY] || {}).claims['watch:3'], 'breathe',
      'disabling live motion does not mutate watch functionality');
  }

  // -------------------------------------------------------------------------
  console.log('\nICON-22: each tab reports its motion and start time to the status pill');
  // -------------------------------------------------------------------------

  {
    const w = makeWorker();
    await w.api.init({ hasLiveSession: () => true });
    const heard = [];
    w.api.onMotionChange((tabId, motion) => heard.push({ tabId, motion }));
    assertEq(w.api.getMotion(7), null, 'a tab with no claim has no motion');
    w.api.noteActivity(7, 'sweep');
    await flush();
    const sweep = w.api.getMotion(7);
    assertEq(sweep && sweep.form, 'sweep', 'a driving tool gives the tab a sweep');
    assert(sweep && Number.isFinite(sweep.startedAt), 'the motion carries its start time');
    const told = heard.filter((h) => h.tabId === 7);
    assert(told.length >= 1 && told[told.length - 1].motion && told[told.length - 1].motion.form === 'sweep',
      'the listener hears the tab change to sweep');
    assertEq(told[told.length - 1].motion.startedAt, sweep.startedAt, 'the listener and getMotion agree on the start time');

    w.api.noteActivity(7, 'orbit');
    await flush();
    assertEq(w.api.getMotion(7).form, 'orbit', 'a read on the same tab switches it to orbit');
    w.api.beginCapability(7);
    await flush();
    assertEq(w.api.getMotion(7).form, 'ring', 'a capability call outranks the session claim');
    w.api.setWatching(true, 7);
    await flush();
    assertEq(w.api.getMotion(7).form, 'breathe', 'a watch outranks everything');
    assertEq(w.api.getMotion(8), null, 'another tab keeps its own (empty) claims');
    w.api.setWatching(false, 7);
    w.api.endCapability(7);
    await flush();
    assertEq(w.api.getMotion(7).form, 'orbit', 'releasing the watch and the call falls back to the session claim');

    const before = heard.length;
    w.api.dropTab(7);
    await flush();
    assertEq(w.api.getMotion(7), null, 'a closed tab has no motion');
    assert(heard.slice(before).some((h) => h.tabId === 7 && h.motion === null), 'the listener hears a closed tab go idle');
    assertEq(w.api.getMotion(undefined), null, 'tab-less claims never reach a page');
  }

  {
    const w = makeWorker({ local: { [ANIMATIONS_KEY]: false } });
    await w.api.init({ hasLiveSession: () => true });
    w.api.noteActivity(3, 'sweep');
    await flush();
    assertEq(w.api.getMotion(3), null, 'with animations off the pill gets no motion either');
  }

  // -------------------------------------------------------------------------
  console.log('\nICON-23: FSB\'s Light theme puts every state on the white tile');
  // -------------------------------------------------------------------------

  const THEME_KEY = 'fsbThemePreference';
  const EFFECTIVE_KEY = 'fsbThemeEffective';
  const PAGE_SRC = {
    'settings page (options.js)': fs.readFileSync(path.join(ROOT, 'extension/ui/options.js'), 'utf8')
  };
  // A top-level function, from its signature to its closing brace.
  const fnBody = (src, signature) => {
    const at = src.indexOf(signature);
    return at === -1 ? '' : src.slice(at, src.indexOf('\n}\n', at) + 2);
  };
  const lastShown = (w, size) => {
    const e = w.emits[w.emits.length - 1];
    return e && e.imageData && e.imageData[size];
  };
  const fromPair = (src, light, size) => typeof src === 'string'
    && src.endsWith('/assets/icon' + (size === 16 ? 16 : 128) + (light ? '_light' : '') + '.png');
  // An emitted frame's ImageData carries the plate and artwork it was drawn with,
  // and the floor when it is the black tile's lifted twin (ICON-25). Without
  // `lifted` it must carry no floor at all.
  const onTile = (image, light, size, lifted) => !!image && image.plate === (light ? '#ffffff' : '#000000')
    && fromPair(image.src, light, size) && image.floor === (lifted ? LIFT_FLOOR : undefined);
  const lightFetches = (w) => w.fetches.filter((u) => /_light\.png$/.test(u)).length;
  // The white tile's edge: a neutral hairline, 1px at 16 and 2px at 32, traced
  // as the tile's rounded outline inset by half its width (roundRectPath records
  // moveTo(x + r, y) and then the four corners as arcTo). It is a frame's first
  // stroke, drawn after the mark and so before any motion stroke and the cut.
  const EDGE_COLOR = 'rgba(0, 0, 0, 0.2)';
  const edgeBox = (stroke) => {
    const p = (stroke && stroke.path) || [];
    const move = p.find((e) => e.kind === 'moveTo');
    const corners = p.filter((e) => e.kind === 'arcTo');
    if (!move || corners.length !== 4) return null;
    const x = corners[3].x1;
    return { x, y: move.y, w: corners[0].x1 - x, h: corners[1].y1 - move.y, r: corners[0].r };
  };
  const hasEdge = (group, size, alpha) => {
    const strokes = opsOf(group, 'stroke');
    const edge = strokes[0];
    const width = size === 16 ? 1 : 2;
    const box = edgeBox(edge);
    const mark = (group || []).findIndex((o) => o.op === 'drawImage' && o.source === 'bitmap');
    return !!edge && edge.strokeStyle === EDGE_COLOR && edge.lineWidth === width && edge.alpha === alpha
      && strokes.filter((s) => s.strokeStyle === EDGE_COLOR).length === 1
      && !!box && box.x === width / 2 && box.y === width / 2
      && box.w === size - width && box.h === size - width
      && Math.abs(box.r - (CORNER_RATIO * size - width / 2)) < 1e-9
      && mark !== -1 && mark < group.indexOf(edge);
  };
  // A light frame's strokes past its edge: the motion's own.
  const motionStrokes = (frames, light) => JSON.stringify(frames.map((f) => opsOf(f, 'stroke').slice(light ? 1 : 0)));

  {
    // Safari draws Chrome's frames, tiles and theme choice, plus a rim: the
    // tile's outermost CSS pixel stroked with 16% FSB orange (TOOLBAR_RIM), in
    // the ring the white tile's hairline uses, so Safari does not tint the
    // black-and-white icon gray. Chrome frames carry no rim.
    const RIM = 'rgba(255, 140, 0, 0.16)';
    // One stroke of RIM along the tile's outline inset by half its width, after
    // the mark and the white tile's hairline and before any motion stroke, so
    // the motions paint over it. Nothing else is tinted.
    const hasRim = (group, size) => {
      const strokes = opsOf(group, 'stroke');
      const at = strokes.findIndex((s) => s.strokeStyle === RIM);
      const rim = strokes[at];
      const width = size === 16 ? 1 : 2;
      const box = edgeBox(rim);
      const mark = (group || []).findIndex((o) => o.op === 'drawImage' && o.source === 'bitmap');
      return !!rim && strokes.filter((s) => s.strokeStyle === RIM).length === 1
        && strokes.slice(0, at).every((s) => s.strokeStyle === EDGE_COLOR)
        && rim.lineWidth === width && rim.alpha === 1
        && !!box && box.x === width / 2 && box.y === width / 2
        && box.w === size - width && box.h === size - width
        && Math.abs(box.r - (CORNER_RATIO * size - width / 2)) < 1e-9
        && mark !== -1 && mark < group.indexOf(rim)
        && opsOf(group, 'fillRect').every((f) => f.fillStyle !== RIM)
        && !!cutOf(group, size);
    };
    const w = makeWorker({ platform: { caps: { tintsGrayscaleToolbarIcon: true } } });
    await w.api.init({ hasLiveSession: () => false });
    w.api.noteActivity(1, 'orbit');
    await flush();
    assert(onTile(lastShown(w, 16), false, 16) && onTile(lastShown(w, 32), false, 32),
      'Safari draws Chrome\'s black tile by default');
    assert(w.fetches.length === 2 && w.fetches.every((url) => /\/assets\/icon(16|128)\.png$/.test(url)),
      'from Chrome\'s own rounded artwork, not a Safari copy of it');
    assert([16, 32].every((size) => w.groups(size).length > 3 && w.groups(size).every((f) => hasRim(f, size))),
      'every Safari frame, resting, watching and animated, carries the rim under its motion');
    w.setLocal(THEME_KEY, 'light');
    await flush();
    assert(onTile(lastShown(w, 16), true, 16) && onTile(lastShown(w, 32), true, 32),
      'FSB\'s Light theme moves Safari to the white tile, as it does Chrome');
    assertEq(lightFetches(w), 2, 'Safari fetches the light pair once Light is chosen');
    assert([16, 32].every((size) => w.groups(size).every((f) => hasRim(f, size))),
      'the white tile carries the rim too, over its hairline');
    assert([16, 32].every((size) => {
      const light = w.groups(size).filter((f) => (opsOf(f, 'fillRect')[0] || {}).fillStyle === '#ffffff');
      return light.length > 0 && light.every((f) => opsOf(f, 'stroke')[0].strokeStyle === EDGE_COLOR);
    }), 'the white tile keeps Chrome\'s hairline beneath the rim');

    const chrome = makeWorker({});
    await chrome.api.init({ hasLiveSession: () => false });
    chrome.api.noteActivity(1, 'orbit');
    await flush();
    assert([16, 32].every((size) => chrome.groups(size).length > 3
      && chrome.groups(size).every((f) => !!cutOf(f, size) && opsOf(f, 'stroke').every((s) => s.strokeStyle !== RIM))),
    'Chrome frames carry no rim');
  }

  {
    // Each page copies the choice and what it resolved to. The worker shows an
    // explicit Light or Dark as chosen, and System as it resolved, which is how
    // System follows the OS.
    const cases = [
      ['system', 'light', true], ['system', 'dark', false], ['system', undefined, false],
      ['dark', 'light', false], ['light', 'dark', true], ['light', undefined, true]
    ];
    for (const [preference, effective, light] of cases) {
      const local = { [THEME_KEY]: preference };
      if (effective !== undefined) local[EFFECTIVE_KEY] = effective;
      const w = makeWorker({ local });
      await w.api.init({ hasLiveSession: () => false });
      await flush();
      assert(onTile(lastShown(w, 16), light, 16) && onTile(lastShown(w, 32), light, 32),
        `${preference} resolved to ${effective || 'nothing yet'} shows the ${light ? 'white' : 'black'} tile`);
    }
  }

  {
    // An open page copies the OS switch while System is chosen.
    const w = makeWorker({ local: { [THEME_KEY]: 'system', [EFFECTIVE_KEY]: 'dark' } });
    await w.api.init({ hasLiveSession: () => false });
    await flush();
    w.setLocal(EFFECTIVE_KEY, 'light');
    await flush();
    assert(onTile(lastShown(w, 32), true, 32), 'System follows the OS to light');
    w.setLocal(EFFECTIVE_KEY, 'dark');
    await flush();
    assert(onTile(lastShown(w, 32), false, 32), 'and back to dark');
  }

  {
    // WebKit has dispatched storage.local changes with no areaName.
    const w = makeWorker();
    await w.api.init({ hasLiveSession: () => false });
    await flush();
    w.setLocalAs(THEME_KEY, 'light', undefined);
    await flush();
    assert(onTile(lastShown(w, 16), true, 16) && onTile(lastShown(w, 32), true, 32),
      'a change that arrives with no areaName still moves the icon');
    w.setLocalAs(THEME_KEY, 'dark', 'sync');
    await flush();
    assert(onTile(lastShown(w, 32), true, 32), 'a change named for another area is ignored');
  }

  {
    // The pages also message the worker, which reads storage itself: the icon
    // moves even when no storage event arrives.
    const w = makeWorker();
    await w.api.init({ hasLiveSession: () => false });
    await flush();
    w.localStore[THEME_KEY] = 'system';
    w.localStore[EFFECTIVE_KEY] = 'light';
    await flush();
    assert(onTile(lastShown(w, 32), false, 32), 'a write that raises no event leaves the icon as it was');
    await w.api.syncPreferences();
    await flush();
    assert(onTile(lastShown(w, 16), true, 16) && onTile(lastShown(w, 32), true, 32),
      'syncPreferences reads the stored theme and moves the icon');
    w.localStore[ANIMATIONS_KEY] = false;
    w.api.noteActivity(2, 'orbit');
    await w.api.syncPreferences();
    await flush();
    assertEq(w.api.getMotion(2), null, 'and applies the stored animation choice with it');
  }

  {
    // A sync whose read fails changes nothing.
    let failReads = false;
    const w = makeWorker({
      local: { [THEME_KEY]: 'light' },
      onLocalGet: () => { if (failReads) throw new Error('storage unavailable'); }
    });
    await w.api.init({ hasLiveSession: () => false });
    await flush();
    const white = lastShown(w, 32);
    const emitted = w.emits.length;
    failReads = true;
    await w.api.syncPreferences();
    await flush();
    assert(lastShown(w, 32) === white && w.emits.length === emitted, 'a sync whose read fails leaves the icon as it was');
  }

  {
    // The Control Panel keeps the choice in localStorage, out of the worker's
    // reach, and copies it, with the theme it resolves to there, to where the
    // icon reads it.
    assert(ICON_SRC.includes("var THEME_KEY = 'fsbThemePreference';")
      && ICON_SRC.includes("var EFFECTIVE_KEY = 'fsbThemeEffective';"),
    'the icon reads the theme from chrome.storage.local fsbThemePreference and fsbThemeEffective');
    for (const [label, src] of Object.entries(PAGE_SRC)) {
      const mirror = fnBody(src, 'function mirrorThemePreference(');
      assert(mirror.includes('chrome.storage.local.set({')
        && mirror.includes('fsbThemePreference: preference,')
        && mirror.includes('fsbThemeEffective: resolveEffectiveTheme(preference)'),
      `the ${label} copies the preference and what it resolves to there`);
      assert(mirror.includes(".then(() => chrome.runtime.sendMessage({ action: 'fsbToolbarThemeChanged' }))"),
        `the ${label} then tells the worker to read them`);
    }
    assert(fnBody(PAGE_SRC['settings page (options.js)'], 'function setThemePreference(').includes('mirrorThemePreference(preference);'),
      'the settings toggle copies each choice as it is made');
    assert(fnBody(PAGE_SRC['settings page (options.js)'], 'function updateSystemThemeListener(').includes("mirrorThemePreference('system');"),
      'the settings page copies an OS switch while System is chosen');
    const background = readWorkerSource();
    const routed = background.indexOf("case 'fsbToolbarThemeChanged':");
    assert(routed !== -1 && background.slice(routed, routed + 600).includes('globalThis.fsbActionIcon.syncPreferences();'),
      'background.js hands that message to the icon, which reads the stored theme');
  }

  for (const value of [undefined, 'system', 'dark', 'Light', true]) {
    const w = makeWorker(value === undefined ? {} : { local: { [THEME_KEY]: value } });
    await w.api.init({ hasLiveSession: () => false });
    await flush();
    const label = value === undefined ? 'no stored theme' : 'a stored ' + JSON.stringify(value);
    assert(onTile(lastShown(w, 16), false, 16) && onTile(lastShown(w, 32), false, 32), `${label} keeps the black tile`);
    assertEq(lightFetches(w), 0, `${label} never fetches the light pair`);
    // The third resting frame is the ring's kickoff, whose violet stroke is the ring.
    assert([16, 32].every((size) => {
      const resting = w.groups(size);
      return resting.length === 3 && resting.slice(0, 2).every((f) => opsOf(f, 'stroke').length === 0)
        && resting.every((f) => opsOf(f, 'stroke').every((s) => s.strokeStyle !== EDGE_COLOR));
    }), `${label}: the black tile draws no edge`);
  }

  {
    const w = makeWorker({ local: { [THEME_KEY]: 'light' } });
    await w.api.init({ hasLiveSession: () => false });
    await flush();
    for (const size of [16, 32]) {
      // The resting frames render in order: idle, watching, ring:kickoff.
      const resting = w.groups(size);
      const idle = resting[0];
      const plate = (idle || [])[0];
      assert(!!plate && plate.op === 'fillRect' && plate.fillStyle === '#ffffff' && plate.w === size && plate.h === size,
        `${size}px: idle opens with the white plate as a full square`);
      const mark = opsOf(idle, 'drawImage')[0];
      assert(!!mark && fromPair(mark.src, true, size) && mark.composite === 'source-over',
        `${size}px: the artwork is the light pair's`);
      const cut = cutOf(idle, size);
      assert(!!cut && fromPair(cut.src, true, size), `${size}px: the corner cut uses the light pair's own alpha`);
      assertEq(resting.length, 3, `${size}px: the three resting frames render`);
      assert(hasEdge(resting[0], size, 1), `${size}px: idle traces the white tile's edge`);
      assert(hasEdge(resting[1], size, 1), `${size}px: so does the resting watch`);
      assert(hasEdge(resting[2], size, 1), `${size}px: and the ring's first frame, under the violet`);
    }
    assert(onTile(lastShown(w, 16), true, 16) && onTile(lastShown(w, 32), true, 32),
      'the toolbar shows the white tile at both sizes');
    assertEq(w.fetches.filter((u) => /icon(16|128)\.png$/.test(u)).length, 0, 'the black pair is never fetched');
  }

  {
    const light = makeWorker({ local: { [THEME_KEY]: 'light' } });
    const dark = makeWorker();
    await light.api.init({ hasLiveSession: () => true });
    await dark.api.init({ hasLiveSession: () => true });
    await flush();

    const ls = await renderActivity(light, 'sweep');
    const ds = await renderActivity(dark, 'sweep');
    assert(ls[32].length > 0 && ls[32].length === ds[32].length, 'the sweep has as many frames on either tile');
    assertEq((opsOf(ls[32][0], 'fill')[0] || {}).fillStyle, 'rgba(0, 0, 0, 0.1)',
      'its track turns from 10% white to 10% black');
    const gradients = (frames) => JSON.stringify(frames.map((f) => opsOf(f, 'linear')));
    assertEq(gradients(ls[32]), gradients(ds[32]), 'its moving fill is the same orange, in the same place, every frame');
    assert(ls[32].every((f) => (opsOf(f, 'fillRect')[0] || {}).fillStyle === '#ffffff'),
      'every light sweep frame sits on the white plate');
    assert(ls[16].every((f) => { const c = cutOf(f, 16); return !!c && fromPair(c.src, true, 16); })
      && ls[32].every((f) => { const c = cutOf(f, 32); return !!c && fromPair(c.src, true, 32); }),
      'and ends with the light cut at 16px and 32px');
    assert([16, 32].every((size) => ls[size].every((f) => hasEdge(f, size, 1))),
      'every light sweep frame traces the edge');

    const lo = await renderActivity(light, 'orbit', 2);
    const dorb = await renderActivity(dark, 'orbit', 2);
    assert(lo[32].length > 0 && motionStrokes(lo[32], true) === motionStrokes(dorb[32], false)
      && motionStrokes(lo[16], true) === motionStrokes(dorb[16], false),
      'past the edge, the orbit bead is stroke-for-stroke the same on either tile');
    assert([16, 32].every((size) => lo[size].every((f) => hasEdge(f, size, 1))),
      'and every light orbit frame draws the edge first, so the bead passes over it');
    const lr = await renderCapability(light, 3);
    const dr = await renderCapability(dark, 3);
    assert(lr[32].length > 0 && motionStrokes(lr[32], true) === motionStrokes(dr[32], false)
      && motionStrokes(lr[16], true) === motionStrokes(dr[16], false),
      'and so is the capability ring');
    assert([16, 32].every((size) => lr[size].every((f) => hasEdge(f, size, 1))),
      'which also paints over the edge');
  }

  {
    const light = makeWorker({ local: { [THEME_KEY]: 'light' } });
    const dark = makeWorker();
    await light.api.init({ hasLiveSession: () => true });
    await dark.api.init({ hasLiveSession: () => true });
    await flush();
    for (const w of [light, dark]) { w.resetOps(16); w.resetOps(32); w.resetScratch(32); }
    light.api.setWatching(true, 5);
    dark.api.setWatching(true, 5);
    await flush();
    const lf = light.groups(32);
    const df = dark.groups(32);
    const mid = lf.length >> 1;
    assert(lf.length > 0 && lf.length === df.length, 'the breathe has as many frames on either tile');
    assertEq((opsOf(lf[mid], 'fillRect')[0] || {}).fillStyle, '#ffffff', 'it fades the mark over the white plate');
    const glow = opsOf(lf[mid], 'drawImage').find((d) => d.source === 'scratch');
    assertEq(glow && glow.composite, 'multiply', 'the glow is multiplied in, so the white plate contributes nothing');
    const tint = light.scratchOps(32).filter((o) => o.op === 'fillRect');
    assert(tint.length >= 2 && tint.every((o, i) => (i % 2 === 0
      ? o.fillStyle === '#ffffff' && o.composite === 'source-over'
      : o.composite === 'screen')),
      'its scratch starts as a white square and screens the orange in, which turns only the black mark orange');
    const markAlphas = (frames) => JSON.stringify(frames.map((f) => {
      const draws = opsOf(f, 'drawImage').filter((d) => d.source === 'bitmap' && d.composite !== 'destination-in');
      return (draws[draws.length - 1] || {}).alpha;
    }));
    assertEq(markAlphas(lf), markAlphas(df), 'the mark fades on the same ramp as on the black tile');
    const blooms = (frames) => JSON.stringify(frames.map((f) => {
      const g = opsOf(f, 'drawImage').find((d) => d.source === 'scratch');
      return g ? [g.alpha, g.filter] : null;
    }));
    assertEq(blooms(lf), blooms(df), 'and the glow blooms on the same curve');
    assert(lf.every((f) => { const c = cutOf(f, 32); return !!c && fromPair(c.src, true, 32); }),
      'every light breathe frame ends with the light cut');
    const lf16 = light.groups(16);
    assert(lf.every((f) => hasEdge(f, 32, 1)) && lf16.length === lf.length && lf16.every((f) => hasEdge(f, 16, 1)),
      'the breathe fades only the mark: its edge stays at full strength');
  }

  {
    const w = makeWorker();
    await w.api.init({ hasLiveSession: () => false });
    await flush();
    const blackIdle = lastShown(w, 32);
    assert(onTile(blackIdle, false, 32), 'idle starts on the black tile');
    w.setLocal(THEME_KEY, 'light');
    await flush();
    assert(onTile(lastShown(w, 16), true, 16) && onTile(lastShown(w, 32), true, 32),
      'choosing Light repaints the idle icon on the white tile');
    const fetched = w.fetches.length;
    w.setLocal(THEME_KEY, 'dark');
    await flush();
    assert(lastShown(w, 32) === blackIdle, 'choosing Dark again shows the very frame it showed before');
    assertEq(w.fetches.length, fetched, 'without fetching or decoding anything');
    const emitted = w.emits.length;
    w.setLocal(THEME_KEY, 'system');
    await flush();
    assertEq(w.emits.length, emitted, 'System is the black tile too, so it repaints nothing');
  }

  {
    const w = makeWorker();
    await w.api.init({ hasLiveSession: () => true });
    await flush();
    const heard = [];
    w.api.onMotionChange((tabId, motion) => heard.push({ tabId, motion }));
    w.api.noteActivity(4, 'orbit');
    await flush();
    const before = w.api.getMotion(4);
    assert(!!before && before.form === 'orbit' && onTile(lastShown(w, 32), false, 32), 'orbiting on the black tile');
    w.advance(500);
    const heardAt = heard.length;
    w.setLocal(THEME_KEY, 'light');
    await flush();
    const after = w.api.getMotion(4);
    assert(!!after && after.form === 'orbit', 'the orbit carries on after the switch');
    assert(!!after && !!before && after.startedAt === before.startedAt + 500, 'restarting its cycle on the white tile');
    assert(heard.slice(heardAt).some((h) => h.tabId === 4 && h.motion && after && h.motion.startedAt === after.startedAt),
      'and the status pill hears the new start time, so the two stay in step');
    assert(onTile(lastShown(w, 32), true, 32), 'the frames on screen now come from the white tile');
    assertEq(w.timerCount(), 1, 'one animation scheduler, not one per tile');
  }

  {
    const w = makeWorker();
    await w.api.init({ hasLiveSession: () => false });
    await flush();
    const blackIdle = lastShown(w, 32);
    const emitted = w.emits.length;
    w.setLocal(THEME_KEY, 'light');
    w.setLocal(THEME_KEY, 'dark');   // before the white tile's frames exist
    await flush();
    assertEq(w.emits.length, emitted, 'Light then Dark before the white tile is ready repaints nothing');
    assert(lastShown(w, 32) === blackIdle, 'and leaves the black tile on screen');
    w.setLocal(THEME_KEY, 'light');
    w.setLocal(THEME_KEY, 'dark');
    w.setLocal(THEME_KEY, 'light');
    await flush();
    assert(onTile(lastShown(w, 32), true, 32), 'Light, Dark, Light lands on Light');
    assertEq(w.emits.length, emitted + 1, 'with a single repaint');
  }

  // A switch can reach init at two points: while the stored tile's artwork is
  // still being fetched, and after its resting frames exist but before init is
  // done (it still reads the stored intent then). Both must land.
  const initMoments = [
    ['while init fetches the stored tile', 'onFetch', () => true],
    ['after the stored tile is rendered, before init is done', 'onSessionGet', (key) => key === INTENT_KEY]
  ];
  for (const [moment, hook, at] of initMoments) {
    for (const [stored, chosen] of [['light', 'dark'], ['dark', 'light']]) {
      let w = null;
      let switched = false;
      w = makeWorker({
        local: { [THEME_KEY]: stored },
        [hook]: (arg) => { if (!switched && at(arg)) { switched = true; w.setLocal(THEME_KEY, chosen); } }
      });
      await w.api.init({ hasLiveSession: () => false });
      await flush();
      assert(switched && onTile(lastShown(w, 16), chosen === 'light', 16) && onTile(lastShown(w, 32), chosen === 'light', 32),
        `${chosen} chosen ${moment} (${stored} stored) lands`);
    }
  }

  {
    const w = makeWorker({ failGlyphs: (url) => /_light\.png$/.test(url) });
    await w.api.init({ hasLiveSession: () => false });
    await flush();
    const blackIdle = lastShown(w, 32);
    const emitted = w.emits.length;
    w.setLocal(THEME_KEY, 'light');
    await flush();
    assertEq(w.emits.length, emitted, 'a light pair that will not load repaints nothing');
    assert(lastShown(w, 32) === blackIdle, 'so the black tile stays on screen');
    assert(w.errors.some((e) => /could not render the light tile/.test(e)), 'and the failure is reported');
  }

  // -------------------------------------------------------------------------
  console.log('\nICON-24: the status pill keeps the icon\'s clock');
  // -------------------------------------------------------------------------

  {
    const w = makeWorker();
    await w.api.init({ hasLiveSession: () => true });
    w.api.noteActivity(4, 'orbit');
    await flush();
    const before = w.api.getMotion(4);
    assert(!!before && before.form === 'orbit', 'orbiting before the watchdog beat');
    w.advance(1700);
    const heard = [];
    w.api.onMotionChange((tabId, motion) => heard.push({ tabId, motion }));
    await w.api.repair();
    await flush();
    const after = w.api.getMotion(4);
    assert(!!after && after.startedAt === before.startedAt, 'a watchdog beat on a healthy loop keeps its start time');
    assert(!heard.some((h) => h.tabId === 4 && h.motion && h.motion.startedAt !== before.startedAt),
      'so the status pill is never told to start its cycle over');
    assertEq(w.timerCount(), 1, 'and the loop is still running');
  }

  {
    const w = makeWorker();
    await w.api.init({ hasLiveSession: () => true });
    w.api.noteActivity(7, 'sweep');
    await flush();
    w.advance(800);
    const heard = [];
    w.api.onMotionChange((tabId, motion) => heard.push({ tabId, motion }));
    const orbitAt = w.nowValue();
    w.api.noteActivity(7, 'orbit');
    await flush();
    const orbits = heard.filter((h) => h.tabId === 7 && h.motion && h.motion.form === 'orbit');
    assert(orbits.length >= 1, 'the pill hears the tab move to orbit');
    assert(orbits.every((h) => h.motion.startedAt >= orbitAt),
      'while the orbit frames build, the pill never gets the sweep\'s start time');
    assert(w.api.getMotion(7).startedAt >= orbitAt, 'and the orbit starts no earlier than its claim');
  }

  // -------------------------------------------------------------------------
  console.log('\nICON-25: on Safari, where FSB cannot act, the black tile gives way to its lifted twin');
  // -------------------------------------------------------------------------
  // Safari greys the icon out on a tab FSB cannot act on and keeps its letters
  // only above an average luminance of 0.1. The black tile is under it, so on
  // such a tab the icon shows the black tile with every channel raised to
  // LIFT_FLOOR. Websites FSB can act on keep the black tile.

  const SAFARI = { caps: { tintsGrayscaleToolbarIcon: true } };
  const RIM_STROKE = 'rgba(255, 140, 0, 0.16)';
  const OWN_PAGE = 'chrome-extension://test/ui/control_panel.html';
  const ALLOWED = 'https://allowed.example/a?b';
  const ALLOWED_PATTERN = 'https://allowed.example/*';
  const onBlack = (w) => onTile(lastShown(w, 16), false, 16) && onTile(lastShown(w, 32), false, 32);
  const onLifted = (w) => onTile(lastShown(w, 16), false, 16, true) && onTile(lastShown(w, 32), false, 32, true);
  const onWhite = (w) => onTile(lastShown(w, 16), true, 16) && onTile(lastShown(w, 32), true, 32);
  const blackPairOnly = (w) => w.fetches.length === 2 && w.fetches.every((url) => /\/assets\/icon(16|128)\.png$/.test(url));
  // The lifted tile's floor: its one fill drawn with 'lighten'.
  const isFloorOp = (o) => o.op === 'fillRect' && o.composite === 'lighten';
  // A Safari worker whose focused window shows `url`; undefined is the Start Page.
  const safariOn = (url, browser, more) => makeWorker(Object.assign({
    platform: SAFARI,
    browser: Object.assign({ tabs: [{ id: 1, windowId: 1, active: true, url }], granted: [ALLOWED_PATTERN] }, browser || {})
  }, more || {}));

  assert(ICON_SRC.includes("var LIFT_FLOOR = '#1a1a1a';"), `the module floors the lifted tile at ${LIFT_FLOOR}, as this file expects`);

  {
    const w = safariOn(ALLOWED);
    const counts = w.browser.listenerCounts();
    assert(Object.keys(counts).length === 5 && Object.values(counts).every((n) => n === 1),
      'Safari adds one listener for each tab, window and permission event as the module loads, before init');
    const chrome = makeWorker({ browser: { tabs: [{ id: 1, windowId: 1, active: true, url: undefined }] } });
    await chrome.api.init({ hasLiveSession: () => false });
    await flush();
    assert(Object.values(chrome.browser.listenerCounts()).every((n) => n === 0), 'Chrome adds none of them');
    assert(chrome.browser.activeQueries() === 0 && chrome.browser.containsCalls.length === 0,
      'and never asks about the focused tab');
    assert(onBlack(chrome), 'so Chrome shows the black tile even on the Start Page');
  }

  {
    // [label, focused tab URL (null: no tab at all), browser overrides, lifted]
    const cases = [
      ['the Start Page, which has no URL', undefined, {}, true],
      ['an empty URL', '', {}, true],
      ['about:blank', 'about:blank', {}, true],
      ['a local file', 'file:///Users/someone/page.html', {}, true],
      ['another extension\'s page', 'chrome-extension://other/page.html', {}, true],
      ['a site FSB is not allowed on', 'https://other.example/', {}, true],
      ['FSB\'s own page', OWN_PAGE, {}, false],
      ['a site FSB is allowed on', ALLOWED, {}, false],
      ['a local server allowed by host alone', 'http://localhost:3000/x', { granted: ['http://localhost/*'] }, false],
      ['a site, with no permissions API to ask', 'https://other.example/', { permissions: false }, false],
      ['a site, when asking fails', 'https://other.example/', { containsFails: true }, false],
      ['no active tab', null, { tabs: [] }, false],
      ['a tab query that fails', undefined, { queryFails: true }, false]
    ];
    for (const [label, url, browser, lifted] of cases) {
      const w = safariOn(url === null ? undefined : url, browser);
      await w.api.init({ hasLiveSession: () => false });
      await flush();
      assertEq(w.emits.length, 1, `${label}: init paints once`);
      assert(lifted ? onLifted(w) : onBlack(w),
        `${label}: shows the ${lifted ? 'lifted' : 'black'} tile from its first frame`);
      assert(blackPairOnly(w), `${label}: drawn from the black tile's own two PNGs`);
    }
  }

  {
    const own = safariOn(OWN_PAGE);
    await own.api.init({ hasLiveSession: () => false });
    await flush();
    assertEq(own.browser.containsCalls.length, 0, 'FSB\'s own page needs no permission check');
    const site = safariOn(ALLOWED);
    await site.api.init({ hasLiveSession: () => false });
    await flush();
    assertEq(JSON.stringify(site.browser.containsCalls), JSON.stringify([{ origins: [ALLOWED_PATTERN] }]),
      'a site is checked once, by its scheme and host');
    const local = safariOn('http://localhost:3000/x', { granted: ['http://localhost/*'] });
    await local.api.init({ hasLiveSession: () => false });
    await flush();
    assertEq(JSON.stringify(local.browser.containsCalls), JSON.stringify([{ origins: ['http://localhost/*'] }]),
      'without the port, which a match pattern cannot carry');
  }

  {
    const w = safariOn(undefined, {}, { local: { [THEME_KEY]: 'light' } });
    await w.api.init({ hasLiveSession: () => false });
    await flush();
    assert(onWhite(w), 'with FSB\'s Light theme the Start Page keeps the white tile, which Safari already shows with its letters');
    assertEq(lightFetches(w), 2, 'drawn from the light pair');
    assertEq(w.fetches.filter((u) => /icon(16|128)\.png$/.test(u)).length, 0, 'without fetching the black pair');
    w.setLocal(THEME_KEY, 'dark');
    await flush();
    assert(onLifted(w), 'choosing Dark on the Start Page shows the lifted tile');
    w.setLocal(THEME_KEY, 'light');
    await flush();
    assert(onWhite(w), 'and choosing Light again, the white one');
  }

  {
    const w = safariOn(ALLOWED);
    await w.api.init({ hasLiveSession: () => false });
    await flush();
    const blackIdle = lastShown(w, 32);
    assert(onBlack(w), 'a site FSB is allowed on shows the black tile');
    const fetched = w.fetches.length;
    w.browser.show(undefined);
    w.browser.fire.activated();
    await flush();
    assert(onLifted(w), 'activating a tab on the Start Page lifts it');
    assertEq(w.fetches.length, fetched, 'without fetching anything');
    const asked = w.browser.activeQueries();
    w.browser.fire.updated({ title: 'Inbox (2)' });
    w.browser.fire.updated({ url: ALLOWED }, { id: 7, windowId: 1, active: false, url: ALLOWED });
    await flush();
    assertEq(w.browser.activeQueries(), asked, 'a title change, or a tab behind it navigating, asks nothing');
    w.browser.show(ALLOWED);
    w.browser.fire.updated({ url: ALLOWED });
    await flush();
    assert(lastShown(w, 32) === blackIdle, 'navigating the tab to an allowed site brings back the same black frame');
    w.browser.fire.focus(-1);
    await flush();
    assertEq(w.browser.activeQueries(), asked + 1, 'focus leaving Safari asks nothing');
    w.browser.state.tabs.push({ id: 9, windowId: 2, active: true, url: undefined });
    w.browser.fire.focus(2);
    await flush();
    const last = w.browser.queries[w.browser.queries.length - 1];
    assert(!!last && last.active === true && last.windowId === 2, 'focusing another window asks about that window\'s tab');
    assert(onLifted(w), 'and the icon follows it to its Start Page');
  }

  {
    const w = safariOn('https://other.example/page');
    await w.api.init({ hasLiveSession: () => false });
    await flush();
    assert(onLifted(w), 'a site FSB is not allowed on shows the lifted tile');
    w.browser.state.granted.push('https://other.example/*');
    w.browser.fire.added();
    await flush();
    assert(onBlack(w), 'allowing FSB there turns the tile black without a tab switch');
    w.browser.state.granted.pop();
    w.browser.fire.removed();
    await flush();
    assert(onLifted(w), 'and taking the permission back lifts it again');
  }

  {
    const w = safariOn(ALLOWED, { deferQueries: true });
    const started = w.api.init({ hasLiveSession: () => false });
    await flush();
    assertEq(w.emits.length, 0, 'init waits for its own read of the focused tab before painting');
    w.browser.resolveQuery(0);
    await started;
    await flush();
    assert(onBlack(w) && w.emits.length === 1, 'then paints the black tile once');
    w.browser.show(undefined);
    w.browser.fire.activated();
    w.browser.show(ALLOWED);
    w.browser.fire.activated();
    await flush();
    w.browser.resolveQuery(2);
    await flush();
    w.browser.resolveQuery(1);
    await flush();
    assert(onBlack(w), 'two quick tab switches land on the later one, though its read finished first');
    assertEq(w.emits.length, 1, 'and nothing was repainted in between');
  }

  {
    // A worker woken on the Start Page whose tab read is slow.
    const w = safariOn(undefined, { deferQueries: true });
    const started = w.api.init({ hasLiveSession: () => false });
    await flush();
    assertEq(w.emits.length, 0, 'a slow read of the Start Page holds the first paint back');
    w.browser.resolveQuery(0);
    await started;
    await flush();
    assert(onLifted(w) && w.emits.length === 1, 'which is then painted lifted, once');
    assert([16, 32].every((size) => w.groups(size).length > 0 && w.groups(size).every((g) => g.some(isFloorOp))),
      'without drawing a single black frame on the way');
  }

  {
    // A read that a tab switch starts late in init holds the first paint back too.
    let w = null;
    let fired = false;
    w = safariOn(ALLOWED, { deferQueries: true }, {
      onSessionGet: (key) => {
        if (fired || key !== INTENT_KEY) return;
        fired = true;
        w.browser.show(undefined);
        w.browser.fire.activated();
      }
    });
    const started = w.api.init({ hasLiveSession: () => false });
    await flush();
    w.browser.resolveQuery(0);
    await flush();
    assert(fired && w.emits.length === 0, 'a tab switch late in init holds the first paint back until its read is in');
    w.browser.resolveQuery(1);
    await started;
    await flush();
    assert(onLifted(w) && w.emits.length === 1, 'and the read says Start Page, so that paint is lifted');
  }

  // A tab switch can wake the worker or reach it while init is under way, at
  // two points: while it reads the stored choices, and after the resting frames
  // exist but before it is done. Either way the first paint is already lifted.
  for (const [moment, hook, at] of [
    ['while init reads the stored choices', 'onLocalGet', () => true],
    ['after the resting frames exist, before init is done', 'onSessionGet', (key) => key === INTENT_KEY]
  ]) {
    let w = null;
    let fired = false;
    w = safariOn(ALLOWED, {}, {
      [hook]: (arg) => {
        if (fired || !at(arg)) return;
        fired = true;
        w.browser.show(undefined);
        w.browser.fire.activated();
      }
    });
    await w.api.init({ hasLiveSession: () => false });
    await flush();
    assert(fired && onLifted(w), `a new tab opened ${moment} is lifted when init is done`);
    assertEq(w.emits.length, 1, `${moment}: one paint, never the black tile first`);
  }

  {
    // The twin is the black tile plus one floor: the same frames, op for op,
    // in every state, with one lighten fill after the mark.
    const drive = async (w) => {
      await w.api.init({ hasLiveSession: () => false });
      await flush();
      w.api.noteActivity(1, 'orbit');
      await flush();
      w.api.noteActivity(1, 'sweep');
      await flush();
      w.api.beginCapability(1);
      await flush();
      w.api.setWatching(true, 1);
      await flush();
      w.api.setAsking(1, true);
      await flush();
      return w;
    };
    const black = await drive(safariOn(ALLOWED));
    const lifted = await drive(safariOn(undefined));
    const isFloor = isFloorOp;
    for (const size of [16, 32]) {
      const b = black.groups(size);
      const l = lifted.groups(size);
      assert(b.length > 40 && l.length === b.length, `${size}: both tiles render the same ${b.length} frames`);
      assert(JSON.stringify(l.map((g) => g.filter((o) => !isFloor(o)))) === JSON.stringify(b),
        `${size}: with its floor taken out, every lifted frame is the black frame, op for op`);
      assert(l.every((g) => {
        const floors = g.filter(isFloor);
        const at = g.indexOf(floors[0]);
        const mark = g.findIndex((o) => o.op === 'drawImage' && o.source === 'bitmap');
        const firstStroke = g.findIndex((o) => o.op === 'stroke');
        return floors.length === 1 && floors[0].fillStyle === LIFT_FLOOR
          && floors[0].x === 0 && floors[0].y === 0 && floors[0].w === size && floors[0].h === size
          && mark !== -1 && mark < at && (firstStroke === -1 || at < firstStroke);
      }), `${size}: each lifted frame has one ${LIFT_FLOOR} lighten fill over the tile, after the mark and before any stroke`);
      assert(l.every((g) => opsOf(g, 'stroke').filter((s) => s.strokeStyle === RIM_STROKE).length === 1 && !!cutOf(g, size)),
        `${size}: and keeps the rim and the corner cut`);
      assert(JSON.stringify(lifted.scratchOps(size)) === JSON.stringify(black.scratchOps(size)),
        `${size}: the breathe's glow is built the same on either tile`);
    }
  }

  {
    // A tab switch while an agent works must not restart the motion: the
    // swap keeps the icon's clock, so the status pill never starts over.
    const w = safariOn(ALLOWED);
    await w.api.init({ hasLiveSession: () => true });
    await flush();
    const heard = [];
    w.api.onMotionChange((tabId, motion) => heard.push({ tabId, motion }));
    w.api.noteActivity(4, 'orbit');
    await flush();
    const before = w.api.getMotion(4);
    assert(!!before && before.form === 'orbit' && onBlack(w), 'orbiting on the black tile');
    w.advance(500);
    const heardAt = heard.length;
    w.browser.show(undefined);
    w.browser.fire.activated();
    await flush();
    const during = w.api.getMotion(4);
    assert(!!during && during.startedAt === before.startedAt, 'switching to the Start Page keeps the orbit\'s start time');
    assert(onLifted(w), 'while its frames now come from the lifted tile');
    w.advance(500);
    w.browser.show(ALLOWED);
    w.browser.fire.activated();
    await flush();
    const after = w.api.getMotion(4);
    assert(!!after && after.startedAt === before.startedAt && onBlack(w), 'and switching back carries on in black, on the same clock');
    assert(!heard.slice(heardAt).some((h) => h.tabId === 4 && h.motion && h.motion.startedAt !== before.startedAt),
      'so the status pill is never told to start over');
    assertEq(w.timerCount(), 1, 'one animation scheduler throughout');
    assert(blackPairOnly(w), 'and only the black pair was ever fetched');
  }

  // -------------------------------------------------------------------------
  console.log('\nICON-26: the icon rests when the work is done');
  // -------------------------------------------------------------------------

  {
    const w = makeWorker();
    await w.api.init({ hasLiveSession: () => true });
    const resolvedNow = () => (w.sessionStore[INTENT_KEY] || {}).resolved;
    const heard = [];
    w.api.onMotionChange((tabId, motion) => heard.push({ tabId, motion }));
    const lastTold = (tabId) => (heard.filter((h) => h.tabId === tabId).pop() || {}).motion;

    // One task that read in one tab, clicked in another, and made a call no tab is known for.
    w.api.noteActivity(1, 'orbit', 'task-a');
    w.api.noteActivity(2, 'sweep', 'task-a');
    w.api.noteActivity(undefined, 'sweep', 'task-a');
    await flush();
    assertEq(resolvedNow(), 'orbit', 'the icon moves while the task works');
    w.advance(1000);
    w.api.endActivity('task-b');
    await flush();
    assertEq(resolvedNow(), 'orbit', 'the end of another task changes nothing');
    w.api.endActivity('task-a');
    await flush();
    assertEq(resolvedNow(), null, 'the icon rests when the task is over, without its 60 seconds');
    assertEq(w.timerCount(), 0, 'and the loop stops');
    assertEq(w.timeoutCount(), 0, 'with no expiry left behind');
    assert(lastTold(1) === null && lastTold(2) === null, 'the pill of every tab it worked in is told');
    w.api.endActivity('task-a');
    await flush();
    assertEq(resolvedNow(), null, 'a second end is harmless');

    w.api.noteActivity(1, 'sweep', 'task-a');
    await flush();
    assertEq(resolvedNow(), 'sweep', 'work after that moves it again');
    w.advance(ACTIVITY_TTL_MS + 1);
    w.expireTimeouts();
    await flush();
    assertEq(resolvedNow(), null, 'and an agent that never says it is done still gets its 60 seconds');
  }

  {
    // The next task is already in the tab when the last one is cleaned up.
    const w = makeWorker();
    await w.api.init({ hasLiveSession: () => true });
    const formIn = (tabId) => (w.api.getMotion(tabId) || {}).form;
    w.api.noteActivity(1, 'sweep', 'task-a');
    w.api.noteActivity(2, 'sweep', 'task-a');
    w.api.noteActivity(1, 'orbit', 'task-b');
    await flush();
    w.advance(ACTIVITY_TTL_MS - 1000);
    w.api.endActivity('task-a');
    await flush();
    assertEq(formIn(1), 'orbit', 'a tab another task has used since keeps moving');
    assertEq(formIn(2), undefined, 'the tab only the first one used rests');
    w.advance(999);
    w.expireTimeouts();
    await flush();
    assertEq(formIn(1), 'orbit', 'on its own 60 seconds');
    w.api.endActivity('task-b');
    await flush();
    assertEq(formIn(1), undefined, 'until its own task is over');
  }

  {
    // Only activity ends that way. A watch and a capability call have ends of their own.
    const w = makeWorker();
    await w.api.init({ hasLiveSession: () => true });
    const formIn = (tabId) => (w.api.getMotion(tabId) || {}).form;
    w.api.setWatching(true, 1);
    w.api.noteActivity(1, 'sweep', 'agent-a');
    w.api.beginCapability(2);
    w.api.noteActivity(2, 'sweep', 'agent-a');
    w.api.endActivity('agent-a');
    await flush();
    assertEq(formIn(1), 'breathe', 'an armed watch goes on');
    assertEq(formIn(2), 'ring', 'and so does a capability call under way');
    w.api.setWatching(false, 1);
    w.api.endCapability(2);
    await flush();
    assert(formIn(1) === undefined && formIn(2) === undefined, 'with no activity left under either');

    // A call that names nobody is nobody's to end, also where somebody was named before it.
    w.api.noteActivity(3, 'sweep', 'agent-a');
    w.api.noteActivity(3, 'sweep');
    for (const nobody of [undefined, null, '', 'agent-a']) w.api.endActivity(nobody);
    await flush();
    assertEq(formIn(3), 'sweep', 'a call without an owner keeps its 60 seconds');

    w.api.noteActivity(4, 'sweep', 'agent-a');
    w.api.dropTab(4);
    w.api.endActivity('agent-a');
    await flush();
    assertEq(formIn(4), undefined, 'a tab that closed first is no trouble');
  }

  // -------------------------------------------------------------------------
  console.log('\n=========================================');
  console.log('action-icon-behavior.test.js results');
  console.log('  passed:', passed);
  console.log('  failed:', failed);
  console.log('=========================================');
  if (failed > 0) process.exit(1);
})().catch((err) => {
  console.error('FATAL', err);
  process.exit(1);
});
