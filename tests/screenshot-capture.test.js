'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const captureEngine = require('../extension/utils/screenshot-capture.js');
const cdpLease = require('../extension/utils/cdp-lease.js');
const { readWorkerSource } = require('./helpers/worker-source.js');

function pngBase64(width, height, byteLength = 24) {
  const bytes = Buffer.alloc(Math.max(24, byteLength));
  Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]).copy(bytes, 0);
  bytes.writeUInt32BE(width, 16);
  bytes.writeUInt32BE(height, 20);
  return bytes.toString('base64');
}

function harness(options = {}) {
  const calls = [];
  const metrics = options.metrics || {
    cssVisualViewport: { pageX: 10, pageY: 20, clientWidth: 800, clientHeight: 600 },
    cssLayoutViewport: { pageX: 10, pageY: 20, clientWidth: 800, clientHeight: 600 },
    cssContentSize: { width: 1200, height: 2000 },
  };
  const debuggerApi = {
    async attach(target, version) {
      calls.push(['attach', target.tabId, version]);
      if (options.attachError) throw options.attachError;
    },
    async detach(target) { calls.push(['detach', target.tabId]); },
    async sendCommand(target, method, params) {
      calls.push([method, params]);
      if (options.hangMethod === method) return new Promise(() => {});
      if (options.failMethod === method) throw new Error(`failed ${method}`);
      if (method === 'Page.getLayoutMetrics') return metrics;
      if (method === 'Runtime.evaluate') return { result: { value: options.dpr || 1 } };
      if (method === 'Page.captureScreenshot') {
        const width = options.outputWidth || Math.ceil(params.clip.width * (options.dpr || params.deviceScaleFactor || 1));
        const height = options.outputHeight || Math.ceil(params.clip.height * (options.dpr || params.deviceScaleFactor || 1));
        return { data: pngBase64(width, height, options.byteLength) };
      }
      return {};
    },
  };
  const scripting = {
    async executeScript(request) {
      calls.push(['script', request.func.name, request.args]);
      if (options.hangScript === request.func.name) return new Promise(() => {});
      if (request.func.name === 'elementRectScript') {
        return [{ result: options.elementRect === undefined
          ? { x: 40, y: 60, width: 100, height: 50 }
          : options.elementRect }];
      }
      return [{ result: true }];
    },
  };
  const crypto = {
    randomUUID: () => '00000000-0000-4000-8000-000000000001',
    subtle: { digest: async () => new Uint8Array(32).buffer },
  };
  return {
    calls,
    options: {
      debugger: debuggerApi,
      scripting,
      tabs: { get: async () => ({ id: 7, url: 'https://example.test/fixture' }) },
      crypto,
      skipLease: true,
    },
  };
}

test('validates conditional region and emulation arguments', () => {
  const implied = captureEngine.validateArguments({ viewport_width: 1280, viewport_height: 720 });
  assert.equal(implied.device_mode, 'desktop');
  assert.equal(implied.device_scale_factor, 1);
  assert.throws(
    () => captureEngine.validateArguments({ device_mode: 'mobile', viewport_width: 390 }),
    (error) => error.code === 'INVALID_SCREENSHOT_ARGUMENTS',
  );
  assert.throws(
    () => captureEngine.validateArguments({ mode: 'viewport', x: 0 }),
    (error) => error.code === 'INVALID_SCREENSHOT_ARGUMENTS',
  );
  assert.throws(
    () => captureEngine.validateArguments({ device_mode: 'desktop', viewport_width: 800, viewport_height: 600, orientation: 'portrait' }),
    (error) => error.code === 'INVALID_SCREENSHOT_ARGUMENTS',
  );
  assert.throws(
    () => captureEngine.validateArguments({ include_fsb_overlays: 'yes' }),
    (error) => error.code === 'INVALID_SCREENSHOT_ARGUMENTS',
  );
  assert.throws(
    () => captureEngine.validateArguments({ viewport_width: 17000, viewport_height: 1000 }),
    (error) => error.code === 'SCREENSHOT_TOO_LARGE',
  );
});

test('captures viewport compositor output and restores overlays/debugger', async () => {
  const h = harness();
  const result = await captureEngine.capture({}, 7, h.options);
  assert.equal(result.success, true);
  assert.deepEqual(result.metadata.css_rect, { x: 10, y: 20, width: 800, height: 600 });
  assert.equal(result.metadata.output_width, 800);
  assert.equal(result.metadata.output_height, 600);
  assert.equal(result.metadata.sha256, '0'.repeat(64));
  assert.equal(result.metadata.source_url, 'https://example.test/fixture');
  assert.equal(h.calls.filter((call) => call[0] === 'Page.captureScreenshot').length, 1);
  assert.equal(h.calls.at(-1)[0], 'detach');
  assert.ok(h.calls.some((call) => call[0] === 'script' && call[1] === 'overlayRemoveScript'));
});

test('converts viewport-region coordinates and rejects out-of-bounds regions', async () => {
  const h = harness({ outputWidth: 100, outputHeight: 50 });
  const result = await captureEngine.capture(
    { mode: 'region', coordinate_space: 'viewport', x: 5, y: 6, width: 100, height: 50 },
    7,
    h.options,
  );
  assert.equal(result.success, true);
  assert.deepEqual(result.metadata.css_rect, { x: 15, y: 26, width: 100, height: 50 });

  const rejected = await captureEngine.capture(
    { mode: 'region', x: 750, y: 0, width: 100, height: 50 },
    7,
    harness().options,
  );
  assert.equal(rejected.code, 'SCREENSHOT_REGION_OUT_OF_BOUNDS');

  const pageRegion = await captureEngine.capture(
    { mode: 'region', coordinate_space: 'page', x: 500, y: 700, width: 100, height: 50 },
    7,
    harness({ outputWidth: 100, outputHeight: 50 }).options,
  );
  assert.equal(pageRegion.success, true);
  assert.deepEqual(pageRegion.metadata.css_rect, { x: 500, y: 700, width: 100, height: 50 });
});

test('captures the viewport when a 2x display scale puts it half a pixel past the page end', async () => {
  // At a 2x scale Chromium scrolls in half CSS pixels, and the layout metrics
  // can put the bottom of the viewport half a pixel below the rounded content
  // size. The viewport is what the page shows, so it is still captured.
  const metrics = {
    cssVisualViewport: { pageX: 0, pageY: 1400.5, clientWidth: 800, clientHeight: 600 },
    cssLayoutViewport: { pageX: 0, pageY: 1400.5, clientWidth: 800, clientHeight: 600 },
    cssContentSize: { width: 800, height: 2000 },
  };
  const viewport = await captureEngine.capture({}, 7, harness({ metrics, outputWidth: 800, outputHeight: 600 }).options);
  assert.equal(viewport.success, true);
  assert.deepEqual(viewport.metadata.css_rect, { x: 0, y: 1400.5, width: 800, height: 600 });

  // A region the caller chose is still held to the page.
  const region = await captureEngine.capture(
    { mode: 'region', coordinate_space: 'page', x: 0, y: 1950.5, width: 100, height: 50 },
    7,
    harness({ metrics, outputWidth: 100, outputHeight: 50 }).options,
  );
  assert.equal(region.code, 'SCREENSHOT_REGION_OUT_OF_BOUNDS');
});

test('captures a full page and can explicitly include FSB overlays', async () => {
  const fullHarness = harness();
  const full = await captureEngine.capture({ mode: 'full_page' }, 7, fullHarness.options);
  assert.equal(full.success, true);
  assert.deepEqual(full.metadata.css_rect, { x: 0, y: 0, width: 1200, height: 2000 });
  const fullCapture = fullHarness.calls.find((call) => call[0] === 'Page.captureScreenshot');
  assert.equal(fullCapture[1].captureBeyondViewport, true);

  const overlaysHarness = harness();
  const withOverlays = await captureEngine.capture({ include_fsb_overlays: true }, 7, overlaysHarness.options);
  assert.equal(withOverlays.success, true);
  assert.equal(overlaysHarness.calls.some((call) => call[0] === 'script' && call[1] === 'overlayInstallScript'), false);
  assert.equal(overlaysHarness.calls.some((call) => call[0] === 'script' && call[1] === 'overlayRemoveScript'), false);
});

test('resolves element mode and returns typed missing-target errors', async () => {
  const found = await captureEngine.capture(
    { mode: 'element', selector: 'e4' },
    7,
    harness({ outputWidth: 100, outputHeight: 50 }).options,
  );
  assert.equal(found.success, true);
  assert.deepEqual(found.metadata.css_rect, { x: 40, y: 60, width: 100, height: 50 });

  const missing = await captureEngine.capture(
    { mode: 'element', selector: '#missing' },
    7,
    harness({ elementRect: null }).options,
  );
  assert.equal(missing.code, 'SCREENSHOT_TARGET_NOT_FOUND');
});

test('mobile emulation enables touch and always clears controlled state', async () => {
  const h = harness({ outputWidth: 750, outputHeight: 1334 });
  const result = await captureEngine.capture({
    device_mode: 'mobile',
    viewport_width: 375,
    viewport_height: 667,
    device_scale_factor: 2,
    orientation: 'portrait',
    wait_ms: 0,
  }, 7, h.options);
  assert.equal(result.success, true);
  assert.equal(result.metadata.effective_emulation.touch, true);
  assert.ok(h.calls.some((call) => call[0] === 'Emulation.setDeviceMetricsOverride'));
  assert.ok(h.calls.some((call) => call[0] === 'Emulation.setTouchEmulationEnabled' && call[1].enabled === true));
  assert.ok(h.calls.some((call) => call[0] === 'Emulation.setTouchEmulationEnabled' && call[1].enabled === false));
  assert.ok(h.calls.some((call) => call[0] === 'Emulation.clearDeviceMetricsOverride'));
  assert.equal(h.calls.at(-1)[0], 'detach');
});

test('capture failure still restores emulation, overlay, touch, and attachment', async () => {
  const h = harness({ failMethod: 'Page.captureScreenshot' });
  const result = await captureEngine.capture({
    device_mode: 'mobile', viewport_width: 390, viewport_height: 844,
  }, 7, h.options);
  assert.equal(result.code, 'SCREENSHOT_CAPTURE_FAILED');
  assert.ok(h.calls.some((call) => call[0] === 'Emulation.clearDeviceMetricsOverride'));
  assert.ok(h.calls.some((call) => call[0] === 'script' && call[1] === 'overlayRemoveScript'));
  assert.equal(h.calls.at(-1)[0], 'detach');
});

test('a hung page script fails the capture at its deadline and detaches', async () => {
  const h = harness({ hangScript: 'settleScript' });
  const result = await captureEngine.capture({
    device_mode: 'mobile', viewport_width: 390, viewport_height: 844,
  }, 7, { ...h.options, deadlineMs: 20 });
  assert.equal(result.success, false);
  assert.equal(result.code, 'PAGE_UNRESPONSIVE');
  assert.equal(h.calls.some((call) => call[0] === 'Page.captureScreenshot'), false);
  // Nothing more goes to the page once the deadline has passed.
  assert.equal(h.calls.filter((call) => call[0] === 'script' && call[1] === 'overlayInstallScript').length, 1);
  // Resets would queue behind the hung page; ending the session drops them.
  assert.equal(h.calls.some((call) => call[0] === 'Emulation.clearDeviceMetricsOverride'), false);
  assert.ok(h.calls.some((call) => call[0] === 'script' && call[1] === 'overlayRemoveScript'));
  assert.equal(h.calls.at(-1)[0], 'detach');
});

test('a hung CDP command is cut off at the deadline before the lease is released', async () => {
  const h = harness({ hangMethod: 'Page.getLayoutMetrics' });
  let callsAtRelease = null;
  const result = await captureEngine.capture({}, 7, {
    ...h.options,
    deadlineMs: 20,
    skipLease: false,
    lease: {
      acquire: async () => ({ release: () => { callsAtRelease = h.calls.map((call) => call[0]); } }),
    },
  });
  assert.equal(result.code, 'PAGE_UNRESPONSIVE');
  assert.equal(callsAtRelease.at(-1), 'detach');
});

test('rejects oversized output before capture and never tiles or downscales', async () => {
  const h = harness({
    metrics: {
      cssVisualViewport: { pageX: 0, pageY: 0, clientWidth: 800, clientHeight: 600 },
      cssContentSize: { width: 17000, height: 1000 },
    },
  });
  const result = await captureEngine.capture({ mode: 'full_page' }, 7, h.options);
  assert.equal(result.code, 'SCREENSHOT_TOO_LARGE');
  assert.equal(h.calls.some((call) => call[0] === 'Page.captureScreenshot'), false);
  assert.throws(
    () => captureEngine.assertSize(1, 1, captureEngine.constants.MAX_BYTES + 1),
    (error) => error.code === 'SCREENSHOT_TOO_LARGE',
  );

  const invalidPngDimensions = await captureEngine.capture({}, 7, harness({ outputWidth: 16385 }).options);
  assert.equal(invalidPngDimensions.code, 'SCREENSHOT_TOO_LARGE');
});

test('external debugger contention is retryable and never force-detaches', async () => {
  const h = harness({ attachError: new Error('Another debugger is already attached') });
  const result = await captureEngine.capture({}, 7, h.options);
  assert.equal(result.code, 'SCREENSHOT_DEBUGGER_BUSY');
  assert.equal(result.retryable, true);
  assert.equal(h.calls.some((call) => call[0] === 'detach'), false);
});

test('a frame of another extension is named as what keeps the capture out', async () => {
  const attachError = Object.assign(new Error('Another browser extension has a frame.'), { code: 'FOREIGN_EXTENSION_FRAME' });
  const result = await captureEngine.capture({}, 7, harness({ attachError }).options);
  assert.deepEqual([result.success, result.code, result.error, result.retryable],
    [false, 'FOREIGN_EXTENSION_FRAME', attachError.message, true]);
});

test('releases only an idle FSB-owned debugger after acquiring the lease', async () => {
  const h = harness();
  const events = [];
  const result = await captureEngine.capture({}, 7, {
    ...h.options,
    skipLease: false,
    lease: {
      acquire: async (tabId) => {
        events.push(['acquire', tabId]);
        return { release: () => events.push(['release', tabId]) };
      },
    },
    releaseOwnedDebugger: async (tabId) => events.push(['release-owned', tabId]),
  });
  assert.equal(result.success, true);
  assert.deepEqual(events, [['acquire', 7], ['release-owned', 7], ['release', 7]]);
  assert.equal(h.calls[0][0], 'attach');
});

test('per-tab lease is FIFO and independent across tabs', async () => {
  const first = await cdpLease.acquire(901, { timeoutMs: 100 });
  const order = [];
  const secondPromise = cdpLease.acquire(901, { timeoutMs: 100 }).then((lease) => {
    order.push('second');
    lease.release();
  });
  const other = await cdpLease.acquire(902, { timeoutMs: 100 });
  order.push('other');
  other.release();
  first.release();
  await secondPromise;
  assert.deepEqual(order, ['other', 'second']);
});

test('element mode finds a target inside a closed shadow root', () => {
  const field = { isConnected: true, getBoundingClientRect: () => ({ left: 5, top: 6, width: 70, height: 20 }) };
  const host = { shadowRoot: null };
  const closedRoot = {
    querySelector: (query) => (query === '#inner' ? field : null),
    querySelectorAll: () => [],
  };
  const context = {
    scrollX: 0,
    scrollY: 100,
    chrome: { dom: { openOrClosedShadowRoot: (node) => (node === host ? closedRoot : null) } },
    document: { querySelector: () => null, querySelectorAll: () => [host] },
  };
  const elementRect = vm.runInNewContext(`(${captureEngine._test.elementRectScript})`, context);
  assert.deepEqual({ ...elementRect('#inner') }, { x: 5, y: 106, width: 70, height: 20 });
});

test('lease timeout returns retryable screenshot busy error', async () => {
  const first = await cdpLease.acquire(903, { timeoutMs: 100 });
  await assert.rejects(
    cdpLease.acquire(903, { timeoutMs: 1 }),
    (error) => error.code === 'SCREENSHOT_DEBUGGER_BUSY' && error.retryable === true,
  );
  first.release();
});

test('capture reuses the shared session without releasing an established debugger', async () => {
  const h = harness();
  const connections = [];
  h.options.sessions = {
    attach: async target => connections.push(['reuse', target.tabId]),
    detach: async target => connections.push(['release-operation', target.tabId])
  };
  h.options.releaseOwnedDebugger = async () => { throw new Error('Established debugger must be preserved'); };
  const result = await captureEngine.capture({ mode: 'viewport' }, 7, h.options);
  assert.equal(result.success, true);
  assert.deepEqual(connections, [['reuse', 7], ['release-operation', 7]]);
  assert.equal(h.calls.some(([method]) => method === 'attach' || method === 'detach'), false);
});

test('a retained capture timeout queues emulation restores while preserving the interruption channel', async () => {
  const h = harness({ hangMethod: 'Page.captureScreenshot' });
  h.options.deadlineMs = 10;
  h.options.sessions = { attach: async () => {}, detach: async () => {} };
  const result = await captureEngine.capture({ mode: 'viewport', device_mode: 'mobile',
    viewport_width: 390, viewport_height: 844 }, 7, h.options);
  assert.equal(result.code, 'PAGE_UNRESPONSIVE');
  assert.equal(h.calls.some(([method]) => method === 'Emulation.clearDeviceMetricsOverride'), true);
  assert.equal(h.calls.some(([method, params]) => method === 'Emulation.setTouchEmulationEnabled' && params.enabled === false), true);
  assert.equal(h.calls.some(([method]) => method === 'detach'), false);
});

test('overlays that screenshots hide do not lock their host with an important :host rule', () => {
  // An !important declaration inside a shadow tree outranks every declaration
  // outside it, the capture's inline display:none included, so an overlay whose
  // :host rule is important shows in every screenshot.
  const fs = require('node:fs');
  const path = require('node:path');
  const source = fs.readFileSync(path.join(__dirname, '../extension/content/visual-feedback.js'), 'utf8');
  for (const role of ['viewport-glow-host', 'trigger-badge-host']) {
    const start = source.indexOf(`markOverlayElement(document.createElement('div'), '${role}')`);
    assert.ok(start >= 0, `${role} is created in visual-feedback.js`);
    const hostRule = source.slice(start, start + 1200).match(/:host\s*\{[^}]*\}/);
    assert.ok(hostRule, `${role} has its own :host rule`);
    assert.doesNotMatch(hostRule[0], /!important/, `${role}: ${hostRule[0]}`);
  }
});

// --- The default wait, ended early on a page at rest (#223) ----------------

function settleArgs(calls) {
  return calls.filter((call) => call[0] === 'script' && call[1] === 'settleScript').map((call) => call[2]);
}

test('the settle wait is the fixed one unless the caller asks for the adaptive one', async () => {
  const plain = harness();
  await captureEngine.capture({}, 7, plain.options);
  assert.deepEqual(settleArgs(plain.calls), [[250]]);

  const adaptive = harness();
  await captureEngine.capture({}, 7, { ...adaptive.options, adaptiveSettle: true });
  assert.deepEqual(settleArgs(adaptive.calls), [[250, true]]);
});

test('a wait the caller named is waited out in full', async () => {
  const named = harness();
  await captureEngine.capture({ wait_ms: 400 }, 7, { ...named.options, adaptiveSettle: true });
  assert.deepEqual(settleArgs(named.calls), [[400]]);

  const zero = harness();
  await captureEngine.capture({ wait_ms: 0 }, 7, { ...zero.options, adaptiveSettle: true });
  assert.deepEqual(settleArgs(zero.calls), [[0]]);
});

test('the built-in autopilot asks for the adaptive wait too', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const source = readWorkerSource();
  const start = source.indexOf("case 'cdpCaptureScreenshot': {");
  assert.ok(start >= 0, 'background.js answers cdpCaptureScreenshot');
  const calls = source.slice(start, source.indexOf("case 'cdpClickAt': {", start)).match(/engine\.capture\([^;]*\);/g);
  assert.deepEqual(calls, ['engine.capture(params || {}, tabId, { skipLease: true, adaptiveSettle: true });']);
});

// What holds a wait in these tests lets go by itself after 700 ms, so a wait
// that lost its own limit fails its assertion and does not hang the run.
const LETS_GO_MS = 700;

// A page for settleScript: frames come at once, and the test says when the
// DOM changes or the page scrolls, which images are loading and which
// animations run.
function settlePage({ images = [], animations = () => [] } = {}) {
  let notify = null;
  let scrolled = null;
  const context = {
    setTimeout, clearTimeout, Promise, Number,
    requestAnimationFrame: (fn) => setTimeout(fn, 0),
    window: { innerWidth: 800, innerHeight: 600 },
    document: {
      visibilityState: 'visible',
      documentElement: {},
      images,
      getAnimations: () => animations(),
      addEventListener: (name, listener) => { if (name === 'scroll') scrolled = listener; },
      removeEventListener: (name, listener) => { if (scrolled === listener) scrolled = null; },
    },
    MutationObserver: class {
      constructor(callback) { this.callback = callback; }
      observe() { notify = this.callback; }
      disconnect() { notify = null; }
    },
  };
  vm.createContext(context);
  const settle = vm.runInContext(`(${captureEngine._test.settleScript.toString()})`, context);
  return {
    change: () => { if (notify) notify([]); },
    scroll: () => { if (scrolled) scrolled(); },
    watching: () => notify !== null || scrolled !== null,
    async run(waitMs, adaptive) {
      const startedAt = Date.now();
      await settle(waitMs, adaptive);
      return Date.now() - startedAt;
    },
  };
}

test('the fixed wait lasts as long as it says', async () => {
  const page = settlePage();
  const ms = await page.run(200);
  assert.ok(ms >= 195, `waited ${ms} ms`);
});

test('the adaptive wait ends once a page at rest was quiet for 60 ms', async () => {
  const page = settlePage();
  const ms = await page.run(400, true);
  assert.ok(ms >= 55 && ms < 200, `waited ${ms} ms`);
  assert.equal(page.watching(), false, 'the observer is disconnected');
});

test('the adaptive wait follows a page that glides to where it was sent', async () => {
  const page = settlePage();
  const glide = setInterval(() => page.scroll(), 20);
  setTimeout(() => clearInterval(glide), 100);
  const ms = await page.run(400, true);
  assert.ok(ms >= 120 && ms < 330, `waited ${ms} ms`);
  assert.equal(page.watching(), false);
});

test('the adaptive wait follows a page that keeps changing, up to the wait it was given', async () => {
  const page = settlePage();
  const changes = setInterval(() => page.change(), 20);
  const letGo = setTimeout(() => clearInterval(changes), LETS_GO_MS);
  try {
    const ms = await page.run(250, true);
    assert.ok(ms >= 245 && ms < 400, `waited ${ms} ms`);
  } finally {
    clearInterval(changes);
    clearTimeout(letGo);
  }

  const brief = settlePage();
  const timer = setInterval(() => brief.change(), 20);
  setTimeout(() => clearInterval(timer), 100);
  const ms = await brief.run(400, true);
  assert.ok(ms >= 120 && ms < 330, `waited ${ms} ms`);
});

test('the adaptive wait holds for an image that is loading where it will show', async () => {
  const image = { complete: false, src: 'a.png', loading: 'eager', getBoundingClientRect: () => ({ top: 0, bottom: 10, left: 0, right: 10 }) };
  const page = settlePage({ images: [image] });
  setTimeout(() => { image.complete = true; }, 120);
  const ms = await page.run(400, true);
  assert.ok(ms >= 115 && ms < 330, `waited ${ms} ms`);

  // Never loaded: the wait it was given is the longest it lasts.
  const slow = { complete: false, src: 'b.png', loading: 'eager', getBoundingClientRect: () => ({ top: 0, bottom: 10, left: 0, right: 10 }) };
  const stuck = settlePage({ images: [slow] });
  const letGo = setTimeout(() => { slow.complete = true; }, LETS_GO_MS);
  const capped = await stuck.run(200, true);
  clearTimeout(letGo);
  assert.ok(capped >= 195 && capped < 330, `waited ${capped} ms`);
});

test('a lazy image off screen, or an image with no source, does not hold the adaptive wait', async () => {
  const page = settlePage({ images: [
    { complete: false, src: 'far.png', loading: 'lazy', getBoundingClientRect: () => ({ top: 2000, bottom: 2100, left: 0, right: 100 }) },
    { complete: false, src: '', currentSrc: '', loading: 'eager', getBoundingClientRect: () => ({ top: 0, bottom: 10, left: 0, right: 10 }) },
  ] });
  const ms = await page.run(400, true);
  assert.ok(ms < 200, `waited ${ms} ms`);

  const near = { complete: false, src: 'near.png', loading: 'lazy', getBoundingClientRect: () => ({ top: 100, bottom: 200, left: 0, right: 100 }) };
  const shown = settlePage({ images: [near] });
  const letGo = setTimeout(() => { near.complete = true; }, LETS_GO_MS);
  const held = await shown.run(200, true);
  clearTimeout(letGo);
  assert.ok(held >= 195 && held < 330, `waited ${held} ms`);
});

test('the adaptive wait holds for an animation that will end, not for one that never does', async () => {
  let running = true;
  const finite = { playState: 'running', effect: { getComputedTiming: () => ({ endTime: 300 }) } };
  const page = settlePage({ animations: () => (running ? [finite] : []) });
  setTimeout(() => { running = false; }, 120);
  const ms = await page.run(400, true);
  assert.ok(ms >= 115 && ms < 330, `waited ${ms} ms`);

  const endless = { playState: 'running', effect: { getComputedTiming: () => ({ endTime: Infinity }) } };
  const spinner = settlePage({ animations: () => [endless] });
  const quick = await spinner.run(400, true);
  assert.ok(quick < 200, `waited ${quick} ms`);
});
