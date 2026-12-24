/**
 * Page recorder (content script, isolated world).
 *
 * Records the DOM of a tab that an FSB automation session is acting on, so
 * the session can be watched later like a video. Injected by
 * utils/page-recorder-host.js right after dist/content/page-recorder-capture.js
 * (which defines FsbPageCaptureKit). It is NOT part of the always-on content
 * script set and only runs while a session records this tab.
 *
 * Privacy: password fields are always masked; fields that look like secrets
 * (one-time codes, card numbers, security codes, PINs, tokens) are masked with
 * the same patterns the MCP session recorder uses. FSB's own overlays are
 * kept out of the page capture, and FSB's data-fsb-* attributes are dropped.
 * The overlays a viewer should see (the status pill, the glows, the trigger
 * badge and the replay controls) are written separately into the overlay
 * events, with quoted text blanked; the vault pill and the element inspector
 * are never recorded. Nor are the page's alert, confirm and prompt dialogs:
 * the capture kit's dialog interceptor stays off (it would wrap them in the
 * page's own world), and a dialog event the page fakes is dropped, so a
 * prompt() answer, which input masking never sees, is not stored.
 *
 * State lives on globalThis.__fsbPageRecorder, not window.FSB, because the
 * main content-script injection resets window.FSB.
 */
(function () {
  'use strict';

  var VERSION = 1;
  var existing = globalThis.__fsbPageRecorder;
  if (existing && existing.version === VERSION && !existing.isStopped()) {
    try { existing.rebind(); } catch (_error) { /* a broken instance stays broken */ }
    return;
  }
  // A stopped instance (a finished session) is replaced so a later session can
  // record this same document again.

  var PORT_NAME = 'fsb-page-recorder';
  var MIB = 1024 * 1024;
  // The capture kit's page-dialog event (STREAM.DIALOG), never recorded.
  var DIALOG_EVENT_TYPE = 'ext:dom-dialog';

  // Mirrors SENSITIVE_TARGET_PATTERN and SENSITIVE_PIN_TOKEN_PATTERN in
  // utils/mcp-session-recorder.js; the host sends the authoritative copies in
  // the start config and a test keeps these defaults in sync.
  var DEFAULT_PATTERNS = {
    target: /pass(word)?|secret|token|credential|api[-_ ]?key|authorization|auth[-_ ]?code|one[-_ ]?time|otp|cvv|cvc|(?:^|[^a-z0-9])cc[-_ ]?(?:number|csc|cvc|cvv)(?:$|[^a-z0-9])|card[-_ ]?(number|no)|security[-_ ]?code/i,
    pinToken: /(?:^|[^a-z])pin(?:$|[^a-z])/i
  };

  var DEFAULT_LIMITS = {
    batchMs: 250,
    batchBytes: 256 * 1024,
    // Above captureSnapshotBudgetBytes, with room for changes: a full copy that
    // tipped the limit by itself would pause, resume with another full copy, and
    // go round again for as long as the page kept changing.
    pauseUnackedBytes: 8 * MIB,
    settleQuietMs: 300,
    settleMaxMs: 1500,
    keyframeMinGapMs: 3000,
    keyframeMinDiffBytes: 256 * 1024,
    heavySnapshotMs: 500,
    heavySnapshotBytes: 8 * MIB,
    markersOnlySnapshotBytes: 16 * MIB,
    // The capture kit's own size limits. Its defaults fit a live relay's
    // 1 MiB frames and drop whole stylesheets from bigger snapshots; a
    // recording stays on this device, so it keeps them.
    captureSnapshotBudgetBytes: 4 * MIB,
    captureMessageLimitBytes: 8 * MIB,
    overlayPollMs: 250,
    maxErrors: 3
  };

  // The page's monotonic clock stops while the computer sleeps, so on a page
  // left open across a sleep it reads behind Date.now(), the clock the host
  // stamps its markers with. Events run on that clock plus this offset, which
  // is set at load and only ever moves forward, so time never runs backwards.
  var CLOCK_RESYNC_MS = 1000;
  var clockOffset = (function () {
    try {
      var offset = Date.now() - (performance.timeOrigin + performance.now());
      return Number.isFinite(offset) ? offset : 0;
    } catch (_error) {
      return 0;
    }
  })();

  // FSB draws its overlays on <html>, outside the <body> the capture kit
  // records, and several in closed shadow roots, so they travel as a scene in
  // the overlay events instead (see sampleOverlay). Hosts are picked by
  // data-fsb-overlay-role and ranked as they stack on a page:
  // raiseStatusChrome keeps the pill and the replay controls on top.
  var SCENE_VERSION = 1;
  var SCENE_ROLES = {
    'viewport-glow-host': 1,
    'action-glow-host': 2,
    'trigger-badge-host': 3,
    'progress-host': 4,
    'replay-player-host': 5
  };
  // Elements whose inline style FSB repaints on every animation frame (the
  // viewport glow's bead, the pill's motion). A recording keeps them at rest.
  var SCENE_MOTION_CLASSES = ['bar', 'pl-bead', 'pl-cap', 'pl-ping', 'pl-mark'];
  // The replay controls repaint their clock on every frame while a replay plays.
  var SCENE_THROTTLE_MS = { 'replay-player-host': 1000 };
  var SCENE_STRING_MAX = 256 * 1024;
  var SCENE_SENT_MAX = 64;
  // Ids are numbers, which the vault scrub of a recording leaves alone, so a
  // scrubbed string can never break a reference. Each document draws its own
  // base, keeping ids unique across the documents of a track.
  var SCENE_ID_SPAN = 1048576;
  var SCENE_REDACTED_ATTRS = { title: true, 'aria-label': true, 'aria-valuetext': true, alt: true, placeholder: true };
  var SCENE_VOID_ELEMENTS = {
    area: true, base: true, br: true, col: true, embed: true, hr: true, img: true,
    input: true, link: true, meta: true, source: true, track: true, wbr: true
  };
  var HTML_NAMESPACE = 'http://www.w3.org/1999/xhtml';

  var state = {
    port: null,
    connected: false,
    reconnectDelayMs: 250,
    reconnectTimer: null,
    stopped: false,
    started: false,
    config: null,
    patterns: DEFAULT_PATTERNS,
    limits: Object.assign({}, DEFAULT_LIMITS),
    kit: null,
    capture: null,
    recorder: null,
    seq: 0,
    lastAckedSeq: -1,
    pending: [],
    pendingBytes: 0,
    batchTimer: null,
    unacked: new Map(),
    receivedAcks: new Set(),
    unackedBytes: 0,
    paused: false,
    keyframesEnabled: true,
    markersOnly: false,
    lastKeyframeAt: 0,
    lastSnapshotBytes: 0,
    bytesSinceKeyframe: 0,
    lastMutationAt: 0,
    activityObserver: null,
    bodyReadyListener: null,
    actionTimers: new Set(),
    overlayTimer: null,
    overlayFingerprint: '',
    sceneBase: Math.floor(Math.random() * 4194304) * SCENE_ID_SPAN,
    sceneNext: 0,
    sceneSent: new Map(), // string -> id, newest last
    sceneKeys: new WeakMap(), // overlay host -> layer key
    sceneLayers: new Map(), // layer key -> { html, at } as last sent
    errors: 0
  };

  function perfNow() {
    var raw;
    try {
      raw = performance.timeOrigin + performance.now();
    } catch (_error) {
      return Date.now();
    }
    if (!Number.isFinite(raw)) return Date.now();
    // A sleep during the session leaves the page clock behind again.
    var behind = Date.now() - (raw + clockOffset);
    if (behind > CLOCK_RESYNC_MS) clockOffset += behind;
    return raw + clockOffset;
  }

  function extensionAlive() {
    try {
      return !!(chrome && chrome.runtime && chrome.runtime.id);
    } catch (_error) {
      return false;
    }
  }

  function jsonBytes(value) {
    try {
      return JSON.stringify(value).length;
    } catch (_error) {
      return 0;
    }
  }

  function toRegExp(spec, fallback) {
    if (spec instanceof RegExp) return spec;
    if (spec && typeof spec.source === 'string') {
      try { return new RegExp(spec.source, typeof spec.flags === 'string' ? spec.flags : 'i'); } catch (_error) { /* fall back */ }
    }
    return fallback;
  }

  // ---------------------------------------------------------------------------
  // Masking and filtering
  // ---------------------------------------------------------------------------

  function metadataLooksSensitive(value) {
    if (typeof value !== 'string' || !value) return false;
    if (state.patterns.target.test(value)) return true;
    var tokenized = value
      .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
      .replace(/([a-z0-9])([A-Z])/g, '$1 $2');
    return state.patterns.pinToken.test(tokenized);
  }

  function labelTextFor(el) {
    try {
      if (el.labels && el.labels.length) {
        return Array.prototype.map.call(el.labels, function (label) { return label.textContent || ''; }).join(' ');
      }
    } catch (_error) { /* not labelable */ }
    return '';
  }

  function isSensitiveField(el) {
    if (!el || el.nodeType !== 1) return false;
    var type = String(el.getAttribute('type') || el.type || '').toLowerCase();
    if (type === 'password') return true;
    if (globalThis.FSB && typeof globalThis.FSB.isSecretField === 'function') {
      if (globalThis.FSB.isSecretField(el)) return true;
    } else if (/^(input|textarea)$/i.test(el.tagName)) {
      // Navigation can start capture before the other content scripts load.
      var inlineMask = el.style && typeof el.style.getPropertyValue === 'function' && el.style.getPropertyValue('-webkit-text-security');
      if (inlineMask && inlineMask !== 'none') return true;
      var view = el.ownerDocument && el.ownerDocument.defaultView || window;
      var mask = view.getComputedStyle && view.getComputedStyle(el).getPropertyValue('-webkit-text-security');
      if (mask && mask !== 'none') return true;
    }
    var autocomplete = String(el.getAttribute('autocomplete') || '').toLowerCase();
    if (/(^|\s)(one-time-code|current-password|new-password|cc-[a-z-]+)(\s|$)/.test(autocomplete)) return true;
    var probes = [
      el.getAttribute('name'),
      el.getAttribute('id'),
      autocomplete,
      el.getAttribute('aria-label'),
      el.getAttribute('placeholder'),
      el.getAttribute('data-testid'),
      labelTextFor(el)
    ];
    for (var i = 0; i < probes.length; i++) {
      if (metadataLooksSensitive(probes[i])) return true;
    }
    return false;
  }

  function maskText(text) {
    return String(text).replace(/\S/g, '*');
  }

  // Called for every form control value because maskInputs is on; ordinary
  // values pass through, sensitive ones are masked.
  function maskInputValue(text, el) {
    return isSensitiveField(el) ? maskText(text) : String(text);
  }

  function isFsbOverlay(el) {
    try {
      return !!(el && el.closest && el.closest('[data-fsb-overlay]'));
    } catch (_error) {
      return false;
    }
  }

  function stripFsbAttributeOps(type, payload) {
    if (!payload || type !== 'ext:dom-mutations' || !Array.isArray(payload.mutations)) return payload;
    var kept = payload.mutations.filter(function (op) {
      return !(op && op.op === 'attr' && typeof op.attr === 'string' && op.attr.indexOf('data-fsb-') === 0);
    });
    if (kept.length === payload.mutations.length) return payload;
    var next = Object.assign({}, payload, { mutations: kept });
    return next;
  }

  // Typed text must never reach a recording through FSB's own words: the
  // action status embeds it in quotes.
  function blankQuoted(text) {
    if (typeof text !== 'string') return '';
    return text
      .replace(/"[^"]*"/g, '"…"')
      .replace(/“[^”]*”/g, '“…”')
      .replace(/'[^']{2,}'/g, '\'…\'');
  }

  // Captions must never carry typed text: the action status embeds it in quotes.
  function redactQuoted(text) {
    if (typeof text !== 'string') return '';
    return blankQuoted(text).slice(0, 160);
  }

  // ---------------------------------------------------------------------------
  // Port and batching
  // ---------------------------------------------------------------------------

  function post(message) {
    if (!state.port || !state.connected) return false;
    try {
      state.port.postMessage(message);
      return true;
    } catch (_error) {
      return false;
    }
  }

  function hello() {
    return {
      type: 'hello',
      version: VERSION,
      href: location.origin + location.pathname,
      contentType: document.contentType || '',
      readyState: document.readyState,
      wallNow: Date.now(),
      perfNow: perfNow(),
      resume: state.config ? {
        recordingId: state.config.recordingId,
        trackId: state.config.trackId,
        segment: state.config.segment,
        lastAckedSeq: state.lastAckedSeq
      } : null
    };
  }

  function connect() {
    if (state.stopped || state.connected) return;
    if (!extensionAlive()) {
      shutdown('extension-unavailable');
      return;
    }
    try {
      state.port = chrome.runtime.connect({ name: PORT_NAME });
    } catch (_error) {
      scheduleReconnect();
      return;
    }
    state.connected = true;
    state.port.onMessage.addListener(onPortMessage);
    state.port.onDisconnect.addListener(onPortDisconnect);
    post(hello());
    // Resend anything the service worker never acknowledged.
    state.receivedAcks.clear();
    state.unacked.forEach(function (batch) { post(batch); });
  }

  function scheduleReconnect() {
    if (state.stopped || state.reconnectTimer) return;
    state.reconnectTimer = setTimeout(function () {
      state.reconnectTimer = null;
      connect();
    }, state.reconnectDelayMs);
    state.reconnectDelayMs = Math.min(state.reconnectDelayMs * 2, 5000);
  }

  function detachPort() {
    var port = state.port;
    state.connected = false;
    state.port = null;
    if (port) {
      try {
        port.onMessage.removeListener(onPortMessage);
        port.onDisconnect.removeListener(onPortDisconnect);
      } catch (_error) { /* the extension context may already be gone */ }
    }
    return port;
  }

  function onPortDisconnect() {
    detachPort();
    if (!extensionAlive()) {
      shutdown('extension-unavailable');
      return;
    }
    // The service worker restarted or the host dropped us; come back unless stopped.
    if (state.started) scheduleReconnect();
  }

  // A keyframe chunk opens with its snapshot; the events after it are
  // ordinary changes, so only the snapshot says whether the page is too
  // large. The capture kit empties a snapshot it cannot fit at all.
  function snapshotTooLarge(snapshot, snapshotBytes) {
    if (snapshotBytes > state.limits.markersOnlySnapshotBytes) return true;
    var payload = snapshot && snapshot.payload;
    return !!(payload && payload.truncated === true && !payload.html &&
      Array.isArray(payload.nodeIds) && payload.nodeIds.length === 0);
  }

  function queueChunk(chunk) {
    if (state.markersOnly || !chunk) return;
    var bytes = jsonBytes(chunk.events);
    if (chunk.keyframe) {
      var snapshot = chunk.events && chunk.events[0];
      var snapshotBytes = jsonBytes(snapshot);
      state.lastSnapshotBytes = snapshotBytes;
      if (snapshotTooLarge(snapshot, snapshotBytes)) {
        // Never ship a snapshot this large; keep the timeline (markers) only.
        goMarkersOnly('snapshot-too-large');
        return;
      }
    }
    state.pending.push({
      trackId: state.config.trackId,
      segment: state.config.segment,
      seq: chunk.seq,
      t0: chunk.t0,
      t1: chunk.t1,
      keyframe: chunk.keyframe === true,
      bytes: bytes,
      events: chunk.events
    });
    state.pendingBytes += bytes;
    if (chunk.keyframe) {
      state.bytesSinceKeyframe = 0;
    } else {
      state.bytesSinceKeyframe += bytes;
      state.lastMutationAt = perfNow();
    }
    if (state.pendingBytes >= state.limits.batchBytes) flushBatch();
    else if (!state.batchTimer) state.batchTimer = setTimeout(flushBatch, state.limits.batchMs);
  }

  function flushBatch() {
    if (state.batchTimer) {
      clearTimeout(state.batchTimer);
      state.batchTimer = null;
    }
    if (state.pending.length === 0) return;
    var batch = {
      type: 'batch',
      seq: state.seq++,
      recordingId: state.config.recordingId,
      chunks: state.pending,
      bytes: state.pendingBytes
    };
    state.pending = [];
    state.pendingBytes = 0;
    state.unacked.set(batch.seq, batch);
    state.unackedBytes += batch.bytes;
    post(batch);
    applyBackpressure();
  }

  function onAck(seq) {
    if (!state.unacked.has(seq)) return;
    state.reconnectDelayMs = 250;
    state.receivedAcks.add(seq);
    // Keep later batches available for retry until the whole prefix is safe.
    while (state.receivedAcks.delete(state.lastAckedSeq + 1)) {
      var next = ++state.lastAckedSeq;
      state.unackedBytes -= state.unacked.get(next).bytes;
      state.unacked.delete(next);
    }
    applyBackpressure();
  }

  function applyBackpressure() {
    if (state.stopped || !state.capture) return;
    if (!state.paused && state.unackedBytes > state.limits.pauseUnackedBytes) {
      state.paused = true;
      try { state.capture.pause(); } catch (_error) { noteError(_error); }
      mark('gap', { reason: 'backpressure' });
    } else if (state.paused && state.unackedBytes < state.limits.pauseUnackedBytes / 2) {
      state.paused = false;
      keyframe('backpressure-drained', true);
    }
  }

  function mark(kind, data) {
    if (!state.recorder || state.markersOnly) {
      post({ type: 'marker', kind: kind, data: data || {}, t: perfNow() });
      return;
    }
    try { state.recorder.mark(kind, data || {}); } catch (error) { noteError(error); }
  }

  // ---------------------------------------------------------------------------
  // Capture lifecycle
  // ---------------------------------------------------------------------------

  function whenBodyReady(fn) {
    if (document.body) {
      fn();
      return;
    }
    state.bodyReadyListener = function () {
      document.removeEventListener('DOMContentLoaded', state.bodyReadyListener);
      state.bodyReadyListener = null;
      fn();
    };
    document.addEventListener('DOMContentLoaded', state.bodyReadyListener);
  }

  function afterActionDelay(callback, delay) {
    var timer = setTimeout(function () {
      state.actionTimers.delete(timer);
      if (!state.stopped) callback();
    }, delay);
    state.actionTimers.add(timer);
  }

  function startActivityObserver() {
    if (state.activityObserver || typeof MutationObserver !== 'function') return;
    state.activityObserver = new MutationObserver(function () { state.lastMutationAt = perfNow(); });
    try {
      state.activityObserver.observe(document.documentElement || document, {
        subtree: true, childList: true, attributes: true, characterData: true
      });
    } catch (_error) {
      state.activityObserver = null;
    }
  }

  function startCapture(config) {
    state.config = config;
    state.patterns = {
      target: toRegExp(config.patterns && config.patterns.target, DEFAULT_PATTERNS.target),
      pinToken: toRegExp(config.patterns && config.patterns.pinToken, DEFAULT_PATTERNS.pinToken)
    };
    Object.keys(config.limits || {}).forEach(function (key) {
      if (Object.prototype.hasOwnProperty.call(DEFAULT_LIMITS, key) && Number.isFinite(config.limits[key])) {
        state.limits[key] = config.limits[key];
      }
    });
    if (state.started) return;
    state.kit = globalThis.FsbPageCaptureKit;
    if (!state.kit || typeof state.kit.createCapture !== 'function') {
      post({ type: 'gap', reason: 'capture-kit-missing' });
      return;
    }
    state.started = true;
    whenBodyReady(function () {
      if (state.stopped) return;
      try {
        state.recorder = state.kit.createRecorder({
          now: perfNow,
          onChunk: queueChunk,
          chunkMaxEvents: 200,
          chunkMaxMs: 1000
        });
        var recorderTransport = state.recorder.transport;
        // capture.start() injects a main-world script wrapping alert, confirm
        // and prompt unless this is set; see the file comment.
        globalThis.__phantomStreamDisableDialogInterceptor = true;
        state.capture = state.kit.createCapture({
          transport: {
            send: function (type, payload) {
              if (type === DIALOG_EVENT_TYPE) return;
              recorderTransport.send(type, stripFsbAttributeOps(type, payload));
            },
            flush: function () { recorderTransport.flush(); }
          },
          logger: { info: function () {}, warn: function () {}, error: function () {} },
          skipElement: isFsbOverlay,
          styleMode: 'cssom',
          maskInputs: true,
          maskInputFn: maskInputValue,
          snapshotBudgetBytes: state.limits.captureSnapshotBudgetBytes,
          messageLimitBytes: state.limits.captureMessageLimitBytes
        });
        startActivityObserver();
        timedStart();
        startOverlayPolling();
      } catch (error) {
        noteError(error);
      }
    });
  }

  // capture.start() serializes a full snapshot synchronously. Flushing the
  // recorder right after emits that snapshot as its own keyframe chunk, so it
  // can be timed and sized to decide whether this document affords keyframes.
  function timedStart() {
    state.lastSnapshotBytes = 0;
    var t0 = perfNow();
    state.capture.start();
    state.recorder.flush();
    var elapsed = perfNow() - t0;
    state.lastKeyframeAt = perfNow();
    state.overlayFingerprint = '';
    if (state.markersOnly) return;
    if (elapsed > state.limits.heavySnapshotMs || state.lastSnapshotBytes > state.limits.heavySnapshotBytes) {
      state.keyframesEnabled = false;
    }
    flushBatch();
  }

  function goMarkersOnly(reason) {
    if (state.markersOnly) return;
    state.markersOnly = true;
    mark('gap', { reason: reason });
    // Often reached from inside the recorder's own flush: stop on a microtask
    // so capture.stop() does not re-enter that flush.
    Promise.resolve().then(function () {
      try { if (state.capture) state.capture.stop(); } catch (_error) { /* already stopping */ }
    });
  }

  function keyframe(reason, force) {
    if (!state.capture || state.markersOnly || (state.paused && !force)) return false;
    if (!force) {
      if (!state.keyframesEnabled) return false;
      var gap = perfNow() - state.lastKeyframeAt;
      if (gap < state.limits.keyframeMinGapMs && state.bytesSinceKeyframe < state.limits.keyframeMinDiffBytes) return false;
    }
    try {
      state.capture.stop(); // flushes queued mutations first
      timedStart();
      return true;
    } catch (error) {
      noteError(error);
      return false;
    }
  }

  // Wait for the page to go quiet after an action, then mark it settled and
  // take a keyframe so seeks after this action are cheap.
  function settle(actionId) {
    var started = perfNow();
    function check() {
      if (state.stopped || !state.capture) return;
      var quietFor = perfNow() - (state.lastMutationAt || 0);
      var waited = perfNow() - started;
      if (quietFor >= state.limits.settleQuietMs || waited >= state.limits.settleMaxMs) {
        sampleOverlay();
        mark('action-settled', { actionId: actionId || null, waitedMs: Math.round(waited) });
        keyframe('settled', false);
        flushBatch();
        return;
      }
      afterActionDelay(check, Math.min(100, state.limits.settleQuietMs));
    }
    afterActionDelay(check, Math.min(100, state.limits.settleQuietMs));
  }

  // ---------------------------------------------------------------------------
  // Agent overlay (highlight + status), sampled from FSB's own overlay state
  // ---------------------------------------------------------------------------

  function readOverlay() {
    var fsb = globalThis.FSB;
    var glow = null;
    var progress = null;
    try {
      var glowOverlay = fsb && fsb.actionGlowOverlay;
      var geometry = glowOverlay && glowOverlay.currentGeometry;
      var target = glowOverlay && glowOverlay.targetElement;
      if (geometry) {
        var nid = target && state.capture ? state.capture.getNodeId(target) : null;
        glow = nid
          ? { state: 'active', nid: nid }
          : { state: 'active', x: geometry.x, y: geometry.y, w: geometry.w, h: geometry.h };
      }
      var overlayState = fsb && fsb.overlayState;
      var display = overlayState && overlayState.display;
      var title = display && (display.title || display.subtitle);
      if (title && overlayState.lifecycle !== 'cleared') {
        progress = { label: redactQuoted(String(title)), phase: redactQuoted(String(overlayState.phase || '')) || 'Working' };
      }
    } catch (_error) { /* overlay state is best-effort */ }
    return { glow: glow, progress: progress };
  }

  // ---------------------------------------------------------------------------
  // FSB's overlays as a scene, for the player to draw in its mirror
  // (ui/recording-player-overlays.js)
  // ---------------------------------------------------------------------------

  function sceneRole(host) {
    try {
      if (!host || host.nodeType !== 1 || typeof host.getAttribute !== 'function') return null;
      if (host.getAttribute('data-fsb-overlay') === 'vault-pill') return null;
      var role = host.getAttribute('data-fsb-overlay-role');
      return role && Object.prototype.hasOwnProperty.call(SCENE_ROLES, role) ? role : null;
    } catch (_error) {
      return null;
    }
  }

  // A host FSB has hidden from the top layer for the moment.
  function hiddenPopover(host) {
    try {
      return host.hasAttribute('popover') && !host.matches(':popover-open');
    } catch (_error) {
      return false;
    }
  }

  function shadowOf(host) {
    try {
      var dom = chrome && chrome.dom;
      var root = dom && typeof dom.openOrClosedShadowRoot === 'function' ? dom.openOrClosedShadowRoot(host) : null;
      if (root) return root;
    } catch (_error) { /* chrome.dom takes HTML elements only */ }
    return host.shadowRoot || null;
  }

  // A screenshot hides FSB's overlays for a moment; the recording keeps them.
  function screenshotHiding() {
    try {
      return typeof document.querySelector === 'function' &&
        !!document.querySelector('style[id^="fsb-screenshot-hide-"]');
    } catch (_error) {
      return false;
    }
  }

  function hasClass(node, name) {
    var value = typeof node.getAttribute === 'function' ? node.getAttribute('class') : null;
    return typeof value === 'string' && (' ' + value.replace(/\s+/g, ' ') + ' ').indexOf(' ' + name + ' ') !== -1;
  }

  function isRange(node) {
    var type = typeof node.getAttribute === 'function' ? node.getAttribute('type') : null;
    return String(type || '').toLowerCase() === 'range';
  }

  function escapeSceneText(text) {
    return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/ /g, '&nbsp;');
  }

  function escapeSceneAttribute(text) {
    return text.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/ /g, '&nbsp;');
  }

  // The pill's track keeps a scaleX, which is real progress, and drops the
  // sweep's translateX.
  function dropsMotionStyle(node, style) {
    for (var i = 0; i < SCENE_MOTION_CLASSES.length; i++) {
      if (hasClass(node, SCENE_MOTION_CLASSES[i])) return true;
    }
    return hasClass(node, 'pl-fill') && style.indexOf('translateX') !== -1;
  }

  function sceneAttributes(node, lower, clock) {
    var out = '';
    var range = lower === 'input' && isRange(node);
    var attrs = node.attributes || [];
    for (var i = 0; i < attrs.length; i++) {
      var attr = attrs[i];
      if (!attr || !attr.name) continue;
      var name = String(attr.name);
      var key = name.toLowerCase();
      var value = String(attr.value == null ? '' : attr.value);
      if (key === 'style' && dropsMotionStyle(node, value)) continue;
      if (range && key === 'value') continue;
      if (SCENE_REDACTED_ATTRS[key] === true) value = blankQuoted(value);
      out += ' ' + name + '="' + escapeSceneAttribute(value) + '"';
    }
    // A range shows its live position (the replay scrubber). No other
    // control's live value is ever written.
    if (range) out += ' value="' + escapeSceneAttribute(String(node.value == null ? '' : node.value)) + '"';
    if (clock) out += ' data-fsb-replay-clock=""';
    return out;
  }

  function writeSceneNode(node, out, options) {
    if (!node) return;
    if (node.nodeType === 3) {
      out.html.push(escapeSceneText(blankQuoted(String(node.data == null ? '' : node.data))));
      return;
    }
    if (node.nodeType !== 1) return;
    var name = String(node.localName || '');
    var lower = name.toLowerCase();
    if (!name || lower === 'script' || lower === 'link' || lower === 'template' || lower === 'iframe') return;
    // The bar's buttons and cards (content/heads-up.js) are not part of a run.
    if (hasClass(node, 'hu-part')) return;
    if (lower === 'style') {
      out.css.push(String(node.textContent || ''));
      return;
    }
    // The pill's timer changes every second; the player runs it from the clock.
    var clock = options.clock === true && hasClass(node, 'pl-time');
    out.html.push('<' + name + sceneAttributes(node, lower, clock) + '>');
    var html = !node.namespaceURI || node.namespaceURI === HTML_NAMESPACE;
    if (html && SCENE_VOID_ELEMENTS[lower] === true) return;
    // What the user said to FSB, on the pill in voice mode (visual-feedback.js):
    // each language quotes it in marks of its own, so the whole line goes.
    if (hasClass(node, 'words')) out.html.push(node.textContent ? '…' : '');
    else if (!clock) writeSceneChildren(node, out, options);
    out.html.push('</' + name + '>');
  }

  function writeSceneChildren(node, out, options) {
    var children = node.childNodes || [];
    for (var i = 0; i < children.length; i++) writeSceneNode(children[i], out, options);
  }

  // A shadow root as the strings the player draws it from: its CSS, and its
  // markup with quoted text blanked and per-frame motion at rest. Reads only.
  function serializeOverlayRoot(root, options) {
    var out = { css: [], html: [] };
    writeSceneChildren(root, out, options || {});
    return { css: out.css.join('\n'), html: out.html.join('') };
  }

  // While the pill's timer runs: the recording time at which it read 0:00.
  function pillClock(host) {
    try {
      var pill = globalThis.FSB && globalThis.FSB.progressOverlay;
      if (!pill || pill.host !== host || pill._frozen === true) return null;
      var started = pill._startTime;
      if (typeof started !== 'number' || !Number.isFinite(started)) return null;
      return Math.round(performance.timeOrigin + clockOffset + started);
    } catch (_error) {
      return null;
    }
  }

  function nextSceneId() {
    if (state.sceneNext >= SCENE_ID_SPAN) return null;
    return state.sceneBase + state.sceneNext++;
  }

  // One key per host element: FSB builds a new action glow for every action,
  // so its entrance plays again in the player.
  function sceneKey(host) {
    var key = state.sceneKeys.get(host);
    if (key === undefined) {
      key = nextSceneId();
      if (key === null) return null;
      state.sceneKeys.set(host, key);
    }
    return key;
  }

  // The scene now: each layer names its host's style, its CSS and its markup
  // by id, and defs carries only the strings this document has not sent yet.
  function buildScene() {
    var now = perfNow();
    var fresh = new Map(); // string -> id, first sent by this scene
    var used = new Map(); // string -> id, every string this scene names
    var layers = [];
    var layerState = new Map();
    var html = document.documentElement;
    var children = html && html.children;
    var count = children && typeof children.length === 'number' ? children.length : 0;

    function idFor(text) {
      if (used.has(text)) return used.get(text);
      var sent = state.sceneSent.has(text);
      var id = sent ? state.sceneSent.get(text) : nextSceneId();
      if (id === null) return null;
      if (!sent) fresh.set(text, id);
      used.set(text, id);
      return id;
    }

    for (var i = 0; i < count; i++) {
      var host = children[i];
      var role = sceneRole(host);
      if (!role || hiddenPopover(host)) continue;
      var root = shadowOf(host);
      if (!root) continue;
      var key = sceneKey(host);
      if (key === null) continue;
      var clock = role === 'progress-host' ? pillClock(host) : null;
      var parts;
      try {
        parts = serializeOverlayRoot(root, { clock: clock !== null });
      } catch (_error) {
        continue;
      }
      var hostStyle = String(host.getAttribute('style') || '');
      var markup = parts.html;
      var at = now;
      var previous = state.sceneLayers.get(key);
      if (previous && previous.html === markup) {
        at = previous.at;
      } else if (previous && SCENE_THROTTLE_MS[role] && now - previous.at < SCENE_THROTTLE_MS[role]) {
        markup = previous.html;
        at = previous.at;
      }
      if (hostStyle.length > SCENE_STRING_MAX || parts.css.length > SCENE_STRING_MAX || markup.length > SCENE_STRING_MAX) continue;
      var ids = [idFor(hostStyle), idFor(parts.css), idFor(markup)];
      if (ids.indexOf(null) !== -1) continue;
      var layer = { key: key, z: SCENE_ROLES[role], host: ids[0], css: ids[1], html: ids[2] };
      if (clock !== null) layer.clock = clock;
      layers.push(layer);
      layerState.set(key, { html: markup, at: at });
    }
    layers.sort(function (a, b) { return a.z - b.z || a.key - b.key; });
    var defs = {};
    fresh.forEach(function (id, text) { defs[id] = text; });
    return {
      fsb: { v: SCENE_VERSION, defs: defs, layers: layers },
      signature: layers.map(function (l) {
        return [l.key, l.z, l.host, l.css, l.html, l.clock === undefined ? '' : l.clock].join(',');
      }).join(';'),
      used: used,
      layerState: layerState
    };
  }

  function emptyScene() {
    return { fsb: { v: SCENE_VERSION, defs: {}, layers: [] }, signature: '', used: new Map(), layerState: new Map() };
  }

  // Called once the recorder took the scene, so its new strings count as sent.
  function commitScene(scene) {
    scene.used.forEach(function (id, text) {
      // Newest last: the strings in use stay while old ones age out.
      state.sceneSent.delete(text);
      state.sceneSent.set(text, id);
    });
    while (state.sceneSent.size > SCENE_SENT_MAX) state.sceneSent.delete(state.sceneSent.keys().next().value);
    state.sceneLayers = scene.layerState;
  }

  function sampleOverlay() {
    if (!state.recorder || state.markersOnly || state.paused || screenshotHiding()) return;
    var overlay = readOverlay();
    var scene;
    try {
      scene = buildScene();
    } catch (_error) {
      scene = emptyScene();
    }
    var fingerprint = JSON.stringify(overlay) + '|' + scene.signature;
    if (fingerprint === state.overlayFingerprint) return;
    state.overlayFingerprint = fingerprint;
    var taken;
    try {
      taken = state.recorder.overlay({ glow: overlay.glow, progress: overlay.progress, fsb: scene.fsb });
    } catch (error) {
      noteError(error);
      return;
    }
    // The recorder takes no overlay before its first snapshot: try again then.
    if (taken === false) {
      state.overlayFingerprint = '';
      return;
    }
    commitScene(scene);
  }

  // FSB removes its overlays when a page goes away, and so does the recording.
  function clearScene() {
    if (!state.recorder || state.markersOnly || state.stopped) return;
    var fingerprint = JSON.stringify({ glow: null, progress: null }) + '|';
    if (state.overlayFingerprint === fingerprint) return;
    try {
      if (state.recorder.overlay({ glow: null, progress: null, fsb: emptyScene().fsb }) === false) return;
    } catch (_error) {
      return;
    }
    state.overlayFingerprint = fingerprint;
    state.sceneLayers = new Map();
  }

  function startOverlayPolling() {
    if (state.overlayTimer) return;
    state.overlayTimer = setInterval(sampleOverlay, state.limits.overlayPollMs);
  }

  // ---------------------------------------------------------------------------
  // Host messages
  // ---------------------------------------------------------------------------

  function onPortMessage(message) {
    if (state.stopped) return;
    var m = message || {};
    try {
      switch (m.type) {
        case 'start':
          startCapture(m);
          break;
        case 'ack':
          onAck(m.seq);
          break;
        case 'settle':
          settle(m.actionId);
          break;
        case 'mark':
          mark(String(m.kind || 'note'), m.data || {});
          if (m.kind === 'action-start') {
            afterActionDelay(sampleOverlay, 50);
            afterActionDelay(sampleOverlay, 200);
          }
          break;
        case 'keyframe':
          keyframe(m.reason || 'host', m.force === true);
          break;
        case 'pull':
          flushBatch();
          break;
        case 'stop':
          shutdown(m.reason || 'host-stop');
          break;
        default:
          break;
      }
    } catch (error) {
      noteError(error);
    }
  }

  function noteError(error) {
    state.errors += 1;
    post({ type: 'error', message: String(error && error.message || error).slice(0, 200), count: state.errors });
    if (state.errors >= state.limits.maxErrors) shutdown('too-many-errors');
  }

  function shutdown(reason) {
    if (state.stopped) return;
    state.stopped = true;
    window.removeEventListener('pagehide', onPageHide);
    window.removeEventListener('pageshow', onPageShow);
    if (state.bodyReadyListener) document.removeEventListener('DOMContentLoaded', state.bodyReadyListener);
    state.bodyReadyListener = null;
    state.actionTimers.forEach(clearTimeout);
    state.actionTimers.clear();
    try { if (state.capture) state.capture.stop(); } catch (_error) { /* stopping anyway */ }
    if (state.overlayTimer) clearInterval(state.overlayTimer);
    if (state.activityObserver) {
      try { state.activityObserver.disconnect(); } catch (_error) { /* gone */ }
    }
    try { if (state.recorder) state.recorder.flush(); } catch (_error) { /* best-effort */ }
    flushBatch();
    post({ type: 'stopped', reason: reason });
    if (state.reconnectTimer) clearTimeout(state.reconnectTimer);
    var port = detachPort();
    try { if (port) port.disconnect(); } catch (_error) { /* already closed */ }
    state.capture = null;
    state.recorder = null;
    state.kit = null;
    state.config = null;
    state.activityObserver = null;
    state.overlayTimer = null;
    state.reconnectTimer = null;
    state.pending.length = 0;
    state.unacked.clear();
    state.receivedAcks.clear();
    state.pendingBytes = 0;
    state.unackedBytes = 0;
    state.sceneLayers.clear();
    state.sceneSent.clear();
    state.sceneKeys = new WeakMap();
    state.overlayFingerprint = '';
  }

  // bfcache: flush on the way out; on restore the document is the same, so
  // reconnect and take a keyframe (the host decides whether to keep going).
  function onPageHide(event) {
    try {
      // Leaving for good: stop capture so its last mutations flush into the
      // recorder. Into the bfcache: keep it, a keyframe follows on restore.
      if (state.capture && !(event && event.persisted)) state.capture.stop();
      clearScene();
      if (state.recorder) state.recorder.flush();
      flushBatch();
    } catch (_error) { /* page is going away */ }
  }
  function onPageShow(event) {
    if (event && event.persisted && !state.stopped) {
      if (!state.connected) connect();
      keyframe('bfcache-restore', true);
    }
  }
  window.addEventListener('pagehide', onPageHide);
  window.addEventListener('pageshow', onPageShow);

  globalThis.__fsbPageRecorder = Object.freeze({
    version: VERSION,
    isStopped: function () { return state.stopped; },
    rebind: function () {
      if (state.stopped) return;
      if (!state.connected) connect();
    },
    _state: state,
    _test: {
      isSensitiveField: isSensitiveField,
      maskInputValue: maskInputValue,
      stripFsbAttributeOps: stripFsbAttributeOps,
      redactQuoted: redactQuoted,
      blankQuoted: blankQuoted,
      readOverlay: readOverlay,
      buildScene: buildScene,
      sampleOverlay: sampleOverlay,
      serializeOverlayRoot: serializeOverlayRoot,
      SCENE_ROLES: SCENE_ROLES,
      DEFAULT_PATTERNS: DEFAULT_PATTERNS
    }
  });

  connect();
})();
