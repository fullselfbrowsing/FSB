'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const captureEngine = require('../extension/utils/screenshot-capture.js');
const cdpLease = require('../extension/utils/cdp-lease.js');
const { readWorkerSource } = require('./helpers/worker-source.js');
const SecretRegistry = require('../extension/vault/secret-registry.js');
// Loading that file installs the worker's own record of filled values, which
// the engine would pick up; each test here says which record it captures with.
delete globalThis.fsbSecretRegistry;
delete globalThis.FsbSecretRegistry;

function pngBase64(width, height, byteLength = 24) {
  const bytes = Buffer.alloc(Math.max(24, byteLength));
  Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]).copy(bytes, 0);
  bytes.writeUInt32BE(width, 16);
  bytes.writeUInt32BE(height, 20);
  return bytes.toString('base64');
}

// What chrome.scripting.executeScript rejects with on a browser error page.
const ERROR_PAGE = 'Frame with ID 0 is showing error page';

// A capture that never answers would hang the run; this gives null instead.
function answered(capture) {
  let watchdog;
  return Promise.race([
    capture,
    new Promise((resolve) => { watchdog = setTimeout(() => resolve(null), 1000); }),
  ]).finally(() => clearTimeout(watchdog));
}

function scriptNames(calls) {
  return calls.filter((call) => call[0] === 'script').map((call) => call[1]);
}

function harness(options = {}) {
  const calls = [];
  // What the capture asks the browser about the tab, apart from the page.
  const browserCalls = [];
  const metrics = options.metrics || {
    cssVisualViewport: { pageX: 10, pageY: 20, clientWidth: 800, clientHeight: 600 },
    cssLayoutViewport: { pageX: 10, pageY: 20, clientWidth: 800, clientHeight: 600 },
    cssContentSize: { width: 1200, height: 2000 },
  };
  const debuggerApi = {
    async attach(target, version) {
      calls.push(['attach', target.tabId, version]);
      if (options.attachError) throw options.attachError;
      // An attach that lands when the test says, or never.
      if (options.attachGate) await options.attachGate;
    },
    async detach(target) { calls.push(['detach', target.tabId]); },
    async sendCommand(target, method, params) {
      calls.push([method, params]);
      if (options.hangMethod === method) return new Promise(() => {});
      if (options.failMethod === method) throw new Error(options.failure || `failed ${method}`);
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
      // A page that runs no script answers as Chrome does for its error pages.
      // refuseScript(name, nth) picks the calls: nth counts calls of that name.
      if (options.refuseScript) {
        const nth = calls.filter((call) => call[0] === 'script' && call[1] === request.func.name).length;
        if (options.refuseScript(request.func.name, nth)) throw new Error(options.refusal || ERROR_PAGE);
      }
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
    browserCalls,
    options: {
      debugger: debuggerApi,
      scripting,
      tabs: {
        // tabStatus(nth) says what the nth tabs.get reports; a loaded tab unless told.
        get: async () => {
          browserCalls.push('tabs.get');
          const status = options.tabStatus ? options.tabStatus(browserCalls.length) : 'complete';
          return { id: 7, url: 'https://example.test/fixture', status };
        },
      },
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

// --- A page that will not run scripts ---------------------------------------

test('a page that will not run the overlay script is still captured, with a warning', async () => {
  const h = harness({ refuseScript: (name) => name === 'overlayInstallScript' });
  const result = await captureEngine.capture({}, 7, h.options);
  assert.equal(result.success, true);
  assert.equal(result.mime_type, 'image/png');
  assert.deepEqual(captureEngine.pngDimensions(Buffer.from(result.image_data, 'base64')), { width: 800, height: 600 });
  assert.equal(result.metadata.warnings.length, 1);
  const [warning] = result.metadata.warnings;
  assert.deepEqual(Object.keys(warning), ['code', 'message']);
  assert.equal(warning.code, 'SCREENSHOT_OVERLAYS_NOT_HIDDEN');
  assert.match(warning.message, /overlays/);
  // Hiding is tried before and after the settle wait, and the restore is still asked for.
  assert.deepEqual(scriptNames(h.calls), ['overlayInstallScript', 'settleScript', 'overlayInstallScript', 'overlayRemoveScript']);
  assert.equal(h.calls.at(-1)[0], 'detach');
});

test('a browser error page, where no script runs, is captured from the compositor', async () => {
  for (const mode of ['viewport', 'full_page']) {
    const h = harness({ refuseScript: () => true });
    const result = await captureEngine.capture({ mode }, 7, h.options);
    assert.equal(result.success, true, mode);
    assert.ok(result.image_data, mode);
    assert.deepEqual(result.metadata.warnings.map((warning) => warning.code),
      ['SCREENSHOT_SETTLE_INCOMPLETE', 'SCREENSHOT_OVERLAYS_NOT_HIDDEN'], mode);
    // The restore is refused as well, and that does not undo the capture.
    assert.equal(scriptNames(h.calls).at(-1), 'overlayRemoveScript', mode);
    assert.equal(h.calls.at(-1)[0], 'detach', mode);
  }
});

test('the try just before the picture decides whether the overlays count as hidden', async () => {
  const late = harness({ refuseScript: (name, nth) => name === 'overlayInstallScript' && nth === 1 });
  const hidden = await captureEngine.capture({}, 7, late.options);
  assert.equal(hidden.success, true);
  assert.deepEqual(hidden.metadata.warnings, []);

  // Hidden at first, refused later: the page moved on, so they may show.
  const early = harness({ refuseScript: (name, nth) => name === 'overlayInstallScript' && nth === 2 });
  const shown = await captureEngine.capture({}, 7, early.options);
  assert.equal(shown.success, true);
  assert.deepEqual(shown.metadata.warnings.map((warning) => warning.code), ['SCREENSHOT_OVERLAYS_NOT_HIDDEN']);
});

test('an overlay script the page never answers still ends the capture at its deadline', async () => {
  const h = harness({ hangScript: 'overlayInstallScript' });
  const result = await answered(captureEngine.capture({}, 7, { ...h.options, deadlineMs: 20 }));
  assert.equal(result && result.code, 'PAGE_UNRESPONSIVE');
  assert.equal(h.calls.some((call) => call[0] === 'Page.captureScreenshot'), false);
});

test('a stalled overlay restore cannot hold a finished capture', async () => {
  const h = harness({ hangScript: 'overlayRemoveScript' });
  const result = await answered(captureEngine.capture({}, 7, { ...h.options, deadlineMs: 40 }));
  assert.ok(result, 'the capture answers');
  assert.equal(result.success, true);
  assert.equal(h.calls.at(-1)[0], 'detach');
});

test('a debugger command that met a page change can be tried again', async () => {
  // Chrome's debugger rejects with its answer as JSON.
  const moving = await captureEngine.capture({}, 7, harness({ failMethod: 'Page.captureScreenshot',
    failure: '{"code":-32000,"message":"Not attached to an active page"}' }).options);
  assert.equal(moving.code, 'SCREENSHOT_CAPTURE_FAILED');
  assert.equal(moving.retryable, true);
  const broken = await captureEngine.capture({}, 7, harness({ failMethod: 'Page.captureScreenshot' }).options);
  assert.equal(broken.retryable, false);
});

test('a page that will not run the element lookup is not reported as a missing target', async () => {
  const h = harness({ refuseScript: (name) => name === 'elementRectScript' });
  const refused = await captureEngine.capture({ mode: 'element', selector: '#card' }, 7, h.options);
  assert.equal(refused.success, false);
  assert.equal(refused.code, 'SCREENSHOT_PAGE_NOT_SCRIPTABLE');
  assert.equal(refused.retryable, false);
  assert.match(refused.error, /^The page would not run the element lookup/);
  assert.match(refused.error, /viewport screenshot/);
  assert.ok(refused.error.endsWith(`Reason: ${ERROR_PAGE}`), refused.error);
  assert.equal(h.calls.some((call) => call[0] === 'Page.captureScreenshot'), false);
  assert.equal(h.calls.at(-1)[0], 'detach');

  // On a browser error page every script is refused, the lookup among them.
  const errorPage = await captureEngine.capture({ mode: 'element', selector: '#card' }, 7,
    harness({ refuseScript: () => true }).options);
  assert.equal(errorPage.code, 'SCREENSHOT_PAGE_NOT_SCRIPTABLE');

  // A page that is changing refuses it too, and the next one may not.
  for (const passing of ['Frame with ID 0 was removed.', 'Frame with ID 0 is not ready', 'No frame with ID: 0', 'No document with id 5F in tab with id 7']) {
    const changing = await captureEngine.capture({ mode: 'element', selector: '#card' }, 7,
      harness({ refuseScript: (name) => name === 'elementRectScript', refusal: passing }).options);
    assert.equal(changing.code, 'SCREENSHOT_PAGE_NOT_SCRIPTABLE', passing);
    assert.equal(changing.retryable, true, passing);
  }

  // A lookup that ran and found nothing is still a missing target.
  const missing = await captureEngine.capture({ mode: 'element', selector: '#missing' }, 7,
    harness({ elementRect: null }).options);
  assert.equal(missing.code, 'SCREENSHOT_TARGET_NOT_FOUND');

  // A lookup the page never answers is the deadline's.
  const hung = await answered(captureEngine.capture({ mode: 'element', selector: '#card' }, 7,
    { ...harness({ hangScript: 'elementRectScript' }).options, deadlineMs: 20 }));
  assert.equal(hung && hung.code, 'PAGE_UNRESPONSIVE');
});

// A tab whose renderer crashed: every script is refused, as Chrome does there,
// and tabs.get reports the tab as unloaded.
const NO_PAGE = 'Cannot access contents of the page. Extension manifest must request permission to access the respective host.';

test('a tab with no page loaded is answered at once, before any CDP command waits on it', async () => {
  for (const params of [{}, { mode: 'element', selector: '#card' }, { mode: 'full_page' }]) {
    const h = harness({ refuseScript: () => true, tabStatus: () => 'unloaded' });
    const result = await captureEngine.capture(params, 7, h.options);
    const mode = params.mode || 'viewport';
    assert.equal(result.success, false, mode);
    assert.equal(result.code, 'PAGE_UNRESPONSIVE', mode);
    assert.equal(result.retryable, false, mode);
    assert.match(result.error, /no page loaded/, mode);
    assert.match(result.error, /Navigate the tab or close it/, mode);
    // The crashed renderer would answer none of these; the capture never asks.
    assert.deepEqual(h.calls.map((call) => (call[0] === 'script' ? call[1] : call[0])),
      ['attach', 'overlayInstallScript', 'overlayRemoveScript', 'detach'], mode);
    assert.deepEqual(h.browserCalls, ['tabs.get'], mode);
  }
});

test('a tab whose page went away during the settle wait is answered on the second overlay try', async () => {
  const h = harness({
    refuseScript: (name, nth) => name !== 'overlayInstallScript' || nth === 2,
    tabStatus: () => 'unloaded',
  });
  const result = await captureEngine.capture({}, 7, h.options);
  assert.equal(result.code, 'PAGE_UNRESPONSIVE');
  assert.match(result.error, /no page loaded/);
  assert.equal(h.calls.some((call) => /^(Page|Runtime)\./.test(call[0])), false);
  assert.equal(h.calls.at(-1)[0], 'detach');
});

test('the tab is asked for its state only when the overlay script was refused', async () => {
  // The overlay script ran: the one tabs.get is the read of the tab's URL for the result.
  const ran = harness();
  assert.equal((await captureEngine.capture({}, 7, ran.options)).success, true);
  assert.deepEqual(ran.browserCalls, ['tabs.get']);

  // Refused on a tab that has a page (a browser error page): one read per
  // refused try, and the capture goes on.
  const refused = harness({ refuseScript: (name) => name === 'overlayInstallScript' });
  const result = await captureEngine.capture({}, 7, refused.options);
  assert.equal(result.success, true);
  assert.deepEqual(refused.browserCalls, ['tabs.get', 'tabs.get', 'tabs.get']);

  // A tab that cannot be read is not taken for a crashed one.
  const unreadable = harness({ refuseScript: (name) => name === 'overlayInstallScript' });
  const get = unreadable.options.tabs.get;
  let reads = 0;
  unreadable.options.tabs.get = async () => {
    reads += 1;
    if (reads <= 2) throw new Error('No tab with id: 7.');
    return get();
  };
  assert.equal((await captureEngine.capture({}, 7, unreadable.options)).success, true);

  // With the overlays left in the picture no overlay script runs, so nothing asks.
  const kept = harness({ tabStatus: () => 'unloaded' });
  assert.equal((await captureEngine.capture({ include_fsb_overlays: true }, 7, kept.options)).success, true);
  assert.deepEqual(kept.browserCalls, ['tabs.get']);
  // The settle wait is the first script then, and its refusal asks.
  const crashed = harness({ refuseScript: () => true, tabStatus: () => 'unloaded' });
  const answer = await captureEngine.capture({ include_fsb_overlays: true }, 7, crashed.options);
  assert.equal(answer.code, 'PAGE_UNRESPONSIVE');
  assert.match(answer.error, /no page loaded/);
  assert.equal(crashed.calls.some((call) => /^(Page|Runtime)\./.test(call[0])), false);
});

test('a read of the tab\'s state that never answers ends at the deadline', async () => {
  const h = harness({ refuseScript: (name) => name === 'overlayInstallScript' });
  h.options.tabs.get = () => new Promise(() => {});
  const result = await answered(captureEngine.capture({}, 7, { ...h.options, deadlineMs: 20 }));
  assert.equal(result && result.code, 'PAGE_UNRESPONSIVE');
  assert.match(result.error, /did not respond before the capture deadline/);
  assert.equal(h.calls.at(-1)[0], 'detach');
});

// --- The deadline covers the lease and the attach ---------------------------

test('an attach that never resolves ends at the capture deadline', async () => {
  const h = harness({ attachGate: new Promise(() => {}) });
  let released = false;
  const result = await answered(captureEngine.capture({}, 7, {
    ...h.options,
    deadlineMs: 20,
    skipLease: false,
    lease: { acquire: async () => ({ release: () => { released = true; } }) },
  }));
  assert.ok(result, 'the capture answers');
  assert.equal(result.success, false);
  assert.equal(result.code, 'PAGE_UNRESPONSIVE');
  assert.equal(released, true, 'the lease is given back');
  assert.deepEqual(h.calls.map((call) => call[0]), ['attach']);
});

test('an attach that lands after the deadline is ended', async () => {
  let land;
  const h = harness({ attachGate: new Promise((resolve) => { land = resolve; }) });
  const result = await answered(captureEngine.capture({}, 7, { ...h.options, deadlineMs: 20 }));
  assert.equal(result && result.code, 'PAGE_UNRESPONSIVE');
  assert.deepEqual(h.calls.map((call) => call[0]), ['attach']);
  land();
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(h.calls.map((call) => call[0]), ['attach', 'detach']);
});

test('an attach that fails after the deadline is left alone', async () => {
  let refuse;
  const h = harness({ attachGate: new Promise((_, reject) => { refuse = reject; }) });
  const result = await answered(captureEngine.capture({}, 7, { ...h.options, deadlineMs: 20 }));
  assert.equal(result && result.code, 'PAGE_UNRESPONSIVE');
  refuse(new Error('Cannot attach to this target.'));
  await new Promise((resolve) => setImmediate(resolve));
  await new Promise((resolve) => setImmediate(resolve));
  // Nothing was attached, so there is nothing of this capture's to detach.
  assert.deepEqual(h.calls.map((call) => call[0]), ['attach']);
});

test('a visibility-lease touch that never answers ends at the deadline', async () => {
  const h = harness();
  let released = false;
  let touched = null;
  globalThis.FsbVisibilityLease = { touch: (tabId) => { touched = tabId; return new Promise(() => {}); } };
  try {
    const result = await answered(captureEngine.capture({}, 7, {
      ...h.options,
      deadlineMs: 20,
      skipLease: false,
      lease: { acquire: async () => ({ release: () => { released = true; } }) },
    }));
    assert.ok(result, 'the capture answers');
    assert.equal(result.code, 'PAGE_UNRESPONSIVE');
    assert.equal(touched, 7);
    assert.equal(released, true, 'the lease is given back');
    assert.deepEqual(h.calls.map((call) => call[0]), ['attach', 'detach']);
  } finally {
    delete globalThis.FsbVisibilityLease;
  }
});

test('a stuck release of an idle FSB debugger ends at the deadline too', async () => {
  const h = harness();
  const result = await answered(captureEngine.capture({}, 7, {
    ...h.options,
    deadlineMs: 20,
    releaseOwnedDebugger: () => new Promise(() => {}),
  }));
  assert.equal(result && result.code, 'PAGE_UNRESPONSIVE');
  assert.deepEqual(h.calls, []);
});

test('a wait for the lease does not use up the page\'s deadline', async () => {
  const h = harness();
  let grant;
  let released = false;
  const capture = captureEngine.capture({}, 7, {
    ...h.options,
    deadlineMs: 20,
    skipLease: false,
    lease: {
      acquire: () => new Promise((resolve) => { grant = () => resolve({ release: () => { released = true; } }); }),
    },
  });
  // Longer than the deadline: another FSB operation holds the tab, not the page.
  await new Promise((resolve) => setTimeout(resolve, 60));
  grant();
  const result = await answered(capture);
  assert.equal(result && result.success, true, 'the page still gets its whole deadline');
  assert.equal(released, true, 'the lease is given back');
  assert.equal(h.calls.some((call) => call[0] === 'Page.captureScreenshot'), true);
});

// --- A value FSB filled, and a tab that moves on during the capture ----------

const SHOP = 'https://shop.example';
const CARD = '4111111111111111';

// The pages a tab can show: whether they run scripts, whether they show the
// card number FSB filled on SHOP, and where their viewport is.
const PAGES = {
  checkout: { url: `${SHOP}/checkout`, scripts: true, showsCard: true, viewport: { pageX: 0, pageY: 300, clientWidth: 640, clientHeight: 480 }, content: { width: 1000, height: 1500 } },
  'the shop\'s error page': { url: `${SHOP}/pay`, scripts: false, showsCard: false, viewport: { pageX: 0, pageY: 0, clientWidth: 640, clientHeight: 480 }, content: { width: 640, height: 480 } },
  // Chrome's answer to a script sent while the tab changes page.
  'the shop, changing page': { url: `${SHOP}/home`, scripts: false, refusal: 'Frame with ID 0 was removed.', showsCard: false, viewport: { pageX: 0, pageY: 0, clientWidth: 640, clientHeight: 480 }, content: { width: 640, height: 480 } },
  'an error page of another site': { url: 'https://pay.example/3ds', scripts: false, showsCard: false, viewport: { pageX: 0, pageY: 0, clientWidth: 800, clientHeight: 600 }, content: { width: 800, height: 600 } },
  'a page of another site': { url: 'https://pay.example/3ds', scripts: true, showsCard: false, viewport: { pageX: 10, pageY: 20, clientWidth: 800, clientHeight: 600 }, content: { width: 1200, height: 2000 } },
  'a page of a third site': { url: 'https://bank.example/done', scripts: true, showsCard: false, viewport: { pageX: 0, pageY: 0, clientWidth: 800, clientHeight: 600 }, content: { width: 1200, height: 2000 } },
};
const ELEMENT = { x: 40, y: 360, width: 100, height: 50 };

// A move that is a step back in history to the document the capture began on.
// The browser kept that document whole, so it is the same one, under the same
// id and as it was left.
const BACK = 'back to the first document';

// A tab that moves from one page to another while it is captured, with the
// real record of a card number FSB filled into it on SHOP. `moves` names the
// page the tab commits at a step: just before the nth call of a CDP command or
// script is answered ('Page.getLayoutMetrics': [first, second, ...]), or right
// after the nth picture ('after picture'). A move of the form { elsewhere }
// is a commit the browser reports of another tab or of a frame inside this
// one: the tab stays where it is; a function is run in its place. The browser reports each commit to whoever
// listens before it answers the call the move was made at, as Chrome does.
// Every picture notes the page it shows, whether the card number was readable
// in it, whether FSB's overlays were hidden, and the clip it was taken with.
function movingTab(start, moves = {}, extra = {}) {
  const tab = { page: start, documentId: 'doc-1', dotted: false, overlaysHidden: false, status: 'complete' };
  const calls = [];
  const browserCalls = [];
  const pictures = [];
  const counts = {};
  const listeners = new Set();
  let documents = 1;
  let first = null;
  const report = (details) => { for (const listener of [...listeners]) listener(details); };
  const show = (page) => {
    if (typeof page === 'function') return page();
    if (page && page.elsewhere) return report(page.elsewhere);
    if (tab.documentId === 'doc-1') first = { ...tab };
    if (page === BACK) Object.assign(tab, first);
    else {
      documents += 1;
      Object.assign(tab, { page, documentId: `doc-${documents}`, dotted: false, overlaysHidden: false });
    }
    return report({ tabId: 7, frameId: 0, url: PAGES[tab.page].url, documentId: tab.documentId });
  };
  const step = (name) => {
    counts[name] = (counts[name] || 0) + 1;
    const next = (moves[name] || [])[counts[name] - 1];
    if (next) show(next);
  };
  const scripting = {
    async executeScript(request) {
      const name = request.func.name;
      const operation = name === 'secretFieldsInPage' ? request.args[0] : null;
      step(operation ? `${name}:${operation}` : name);
      calls.push(operation ? `${name}:${operation}` : name);
      const page = PAGES[tab.page];
      const wanted = request.target.documentIds;
      if (wanted && wanted[0] !== tab.documentId) throw new Error(`No document with id ${wanted[0]} in tab with id ${request.target.tabId}`);
      if (!page.scripts) throw new Error(page.refusal || ERROR_PAGE);
      if (operation === 'unmask') { tab.dotted = false; return [{ result: 1 }]; }
      if (operation) {
        // The page call does nothing in a page of another origin than its values'.
        if (request.args[4] !== new URL(page.url).origin) return [{ result: 0 }];
        if (operation === 'mask') { tab.dotted = true; return [{ result: page.showsCard ? 1 : 0 }]; }
        if (operation === 'verify') return [{ result: page.showsCard && !tab.dotted ? 1 : 0 }];
      }
      if (name === 'overlayInstallScript') tab.overlaysHidden = true;
      if (name === 'elementRectScript') return [{ result: tab.page === 'checkout' ? ELEMENT : null }];
      return [{ result: true }];
    },
  };
  const webNavigation = {
    async getFrame() {
      browserCalls.push('webNavigation.getFrame');
      return { frameId: 0, url: PAGES[tab.page].url, documentId: tab.documentId };
    },
  };
  // extra.commitEvents: false for a browser that reports no commits.
  if (extra.commitEvents !== false) {
    webNavigation.onCommitted = {
      addListener(listener) { browserCalls.push('onCommitted.addListener'); listeners.add(listener); },
      removeListener(listener) { browserCalls.push('onCommitted.removeListener'); listeners.delete(listener); },
    };
  }
  const registry = SecretRegistry.createSecretRegistry({ chrome: { webNavigation, scripting }, keepAwake() {} });
  if (extra.filled !== false) registry.note(7, [CARD], SHOP);
  const debuggerApi = {
    async attach() { calls.push('attach'); },
    async detach() { calls.push('detach'); },
    async sendCommand(_target, method, params) {
      step(method);
      calls.push(method);
      const page = PAGES[tab.page];
      if (method === 'Page.getLayoutMetrics') {
        return { cssVisualViewport: page.viewport, cssLayoutViewport: page.viewport, cssContentSize: page.content };
      }
      // extra.scale(page) is the devicePixelRatio that page reads.
      if (method === 'Runtime.evaluate') return { result: { value: extra.scale ? extra.scale(tab.page) : 1 } };
      if (method === 'Page.captureScreenshot') {
        // Each picture has a length of its own, so a result can be told apart.
        const data = pngBase64(Math.ceil(params.clip.width), Math.ceil(params.clip.height), 24 + pictures.length);
        pictures.push({ page: tab.page, cardReadable: page.showsCard && !tab.dotted, overlaysHidden: tab.overlaysHidden, clip: params.clip, data });
        step('after picture');
        return { data };
      }
      return {};
    },
  };
  return {
    tab,
    calls,
    browserCalls,
    pictures,
    registry,
    listeners,
    // The picture a result carries, by its bytes.
    returned: (result) => pictures.find((picture) => picture.data === result.image_data) || null,
    options: {
      skipLease: true,
      secrets: extra.secrets === undefined ? registry : extra.secrets,
      scripting,
      debugger: debuggerApi,
      webNavigation: extra.webNavigation === undefined ? webNavigation : extra.webNavigation,
      tabs: {
        get: async () => {
          browserCalls.push('tabs.get');
          return { id: 7, url: PAGES[tab.page].url, status: tab.status };
        },
      },
      crypto: { randomUUID: () => '00000000-0000-4000-8000-000000000001', subtle: { digest: async () => new Uint8Array(32).buffer } },
    },
  };
}

const MODES = {
  viewport: {},
  full_page: { mode: 'full_page' },
  region: { mode: 'region', x: 5, y: 6, width: 300, height: 200 },
  element: { mode: 'element', selector: '#card' },
};
// What each mode captures of the checkout, as the checkout measures it.
const CHECKOUT_RECT = {
  viewport: { x: 0, y: 300, width: 640, height: 480 },
  full_page: { x: 0, y: 0, width: 1000, height: 1500 },
  region: { x: 5, y: 306, width: 300, height: 200 },
  element: ELEMENT,
};

test('a capture begun on another page never returns the filled value of the page the tab lands on', async () => {
  for (const start of ['an error page of another site', 'a page of another site']) {
    for (const [mode, params] of Object.entries(MODES)) {
      const label = `${mode}, from ${start}`;
      // As in Chrome: the layout metrics are answered only once the page the
      // tab is on its way to has committed, and the picture is of that page.
      const t = movingTab(start, { 'Page.getLayoutMetrics': ['checkout'] });
      const result = await captureEngine.capture(params, 7, t.options);
      assert.equal(result.success, true, label);
      assert.equal(t.pictures.length, 2, `${label}: the picture is taken again`);
      assert.equal(t.pictures[0].cardReadable, true, `${label}: the first picture shows the card number`);
      const returned = t.returned(result);
      assert.equal(returned, t.pictures[1], `${label}: the second picture is the one returned`);
      assert.equal(returned.page, 'checkout', label);
      assert.equal(returned.cardReadable, false, `${label}: the card number is dots in it`);
      assert.equal(returned.overlaysHidden, true, `${label}: FSB's overlays are hidden on the page it shows`);
      assert.deepEqual(result.metadata.css_rect, CHECKOUT_RECT[mode], label);
      assert.deepEqual(result.metadata.warnings.map((warning) => warning.code),
        start === 'an error page of another site' ? ['SCREENSHOT_SETTLE_INCOMPLETE'] : [], label);
      assert.equal(t.tab.dotted, false, `${label}: the dots come off the page afterwards`);
      assert.equal(JSON.stringify(result).includes(CARD), false, label);
    }
  }
});

test('with the overlays left in the picture, the landing page\'s value is hidden the same way', async () => {
  const t = movingTab('an error page of another site', { 'Page.getLayoutMetrics': ['checkout'] });
  const result = await captureEngine.capture({ include_fsb_overlays: true }, 7, t.options);
  assert.equal(result.success, true);
  assert.equal(t.returned(result).cardReadable, false);
  assert.equal(t.pictures.length, 2);
});

test('a picture taken again is measured again, on the page the tab shows then', async () => {
  // The tab moves after the first measurement: the first picture is of the
  // checkout, cut with the clip of the page before it.
  for (const [mode, params] of Object.entries(MODES)) {
    if (mode === 'element') continue;
    const t = movingTab('a page of another site', { 'Page.captureScreenshot': ['checkout'] });
    const result = await captureEngine.capture(params, 7, t.options);
    assert.equal(result.success, true, mode);
    assert.equal(t.pictures[0].cardReadable, true, mode);
    assert.notDeepEqual({ ...t.pictures[0].clip, scale: undefined }, { ...CHECKOUT_RECT[mode], scale: undefined }, mode);
    const returned = t.returned(result);
    assert.equal(returned.cardReadable, false, mode);
    assert.deepEqual(returned.clip, { ...CHECKOUT_RECT[mode], scale: 1 }, mode);
    assert.deepEqual(result.metadata.css_rect, CHECKOUT_RECT[mode], mode);
  }
  // An element only the checkout has: the lookup is run again on the page the
  // tab moved to, and finds nothing there.
  const t = movingTab('checkout', { 'after picture': ['a page of another site'] });
  const result = await captureEngine.capture(MODES.element, 7, t.options);
  assert.equal(result.code, 'SCREENSHOT_TARGET_NOT_FOUND');
  assert.equal(t.pictures.length, 1);
});

test('a picture taken again has the scale and the warnings of the page it shows', async () => {
  const read = { 'a page of another site': 1, checkout: 2 };
  const moved = movingTab('a page of another site', { 'Page.captureScreenshot': ['checkout'] }, { scale: (page) => read[page] });
  const result = await captureEngine.capture({}, 7, moved.options);
  assert.equal(moved.pictures.length, 2);
  assert.equal(result.metadata.effective_emulation.device_scale_factor, 2);
  // The first page would not tell its scale; the page in the picture did.
  const unread = movingTab('a page of another site', { 'Page.captureScreenshot': ['checkout'] },
    { scale: (page) => { if (page !== 'checkout') throw new Error('Cannot find context'); return 2; } });
  const second = await captureEngine.capture({}, 7, unread.options);
  assert.equal(unread.pictures.length, 2);
  assert.deepEqual(second.metadata.warnings, []);
});

test('a value FSB fills while the capture runs guards it from then on', async () => {
  // Nothing is kept when the capture begins. The value is filled before the
  // picture, and the tab leaves the page before the look after it.
  const t = movingTab('checkout', {
    'Page.getLayoutMetrics': [() => t.registry.note(7, [CARD], SHOP)],
    'after picture': ['a page of another site'],
  }, { filled: false });
  const result = await captureEngine.capture({}, 7, t.options);
  assert.equal(result.success, true);
  assert.equal(t.pictures[0].cardReadable, true);
  assert.equal(t.pictures.length, 2);
  assert.equal(t.returned(result), t.pictures[1]);
  assert.equal(t.returned(result).page, 'a page of another site');
});

test('only the browser\'s error page is a refusal that trying again cannot change', async () => {
  // Every script is refused in one wording on both pages, and only the error
  // page is there to stay. The overlays left in the picture change nothing.
  for (const params of [{}, { include_fsb_overlays: true }]) {
    const changing = await captureEngine.capture(params, 7, movingTab('the shop, changing page').options);
    assert.equal(changing.code, 'SCREENSHOT_CAPTURE_FAILED');
    assert.equal(changing.retryable, true);
    assert.match(changing.error, /could not hide the values it filled on this page/);
    const stays = await captureEngine.capture(params, 7, movingTab('the shop\'s error page').options);
    assert.equal(stays.code, 'SCREENSHOT_CAPTURE_FAILED');
    assert.equal(stays.retryable, false);
    assert.match(stays.error, /Trying again changes nothing while the tab shows this page\. Reason: Frame with ID 0 is showing error page$/);
  }
});

test('a page the tab lands on that cannot be dotted gets no screenshot', async () => {
  for (const [mode, params] of Object.entries(MODES)) {
    const t = movingTab('a page of another site', { 'Page.getLayoutMetrics': ['the shop\'s error page'] });
    const result = await captureEngine.capture(params, 7, t.options);
    assert.equal(result.success, false, mode);
    assert.equal(result.image_data, undefined, mode);
    if (mode === 'element') {
      // The lookup is refused there before any picture is taken.
      assert.equal(result.code, 'SCREENSHOT_PAGE_NOT_SCRIPTABLE', mode);
      assert.equal(t.pictures.length, 0, mode);
      continue;
    }
    assert.equal(result.code, 'SCREENSHOT_CAPTURE_FAILED', mode);
    // The overlay script ran on the page before it, and this one runs none.
    assert.equal(result.retryable, false, mode);
    assert.match(result.error, /cannot hide the values it filled/, mode);
    assert.equal(t.pictures.length, 1, mode);
  }
});

test('a picture is returned only if the tab showed one document from the mask to the check after it', async () => {
  // Two moves inside one capture: the checkout commits before the picture, and
  // the tab has left it again before the page is checked. The page checked
  // then has nothing to hide, yet the picture shows the card number.
  // The document's name tells of this move by itself, in a browser that
  // reports no commits too.
  for (const commitEvents of [true, false]) for (const [mode, params] of Object.entries(MODES)) {
    for (const start of ['an error page of another site', 'a page of another site']) {
      const label = `${mode}, from ${start}${commitEvents ? '' : ', no commit events'}`;
      const t = movingTab(start, { 'Page.getLayoutMetrics': ['checkout'], 'after picture': ['a page of a third site'] }, { commitEvents });
      const result = await captureEngine.capture(params, 7, t.options);
      assert.equal(t.pictures[0].cardReadable, true, `${label}: the first picture shows the card number`);
      if (mode === 'element') {
        // The page the tab moved to has no such element: no picture at all.
        assert.equal(result.code, 'SCREENSHOT_TARGET_NOT_FOUND', label);
        assert.equal(result.image_data, undefined, label);
        continue;
      }
      assert.equal(result.success, true, label);
      const returned = t.returned(result);
      assert.equal(returned, t.pictures[1], `${label}: it is dropped for a second one`);
      assert.equal(returned.page, 'a page of a third site', label);
      assert.equal(returned.cardReadable, false, label);
    }
  }

  // The same when the tab left a page that was dotted for one that was not:
  // the check after the picture asks the page the tab shows then, and that
  // page has nothing to hide.
  const reloaded = movingTab('checkout', { 'Page.captureScreenshot': ['checkout'], 'after picture': ['a page of a third site'] });
  const result = await captureEngine.capture({}, 7, reloaded.options);
  assert.equal(reloaded.pictures[0].cardReadable, true, 'the checkout loaded anew wears no dots in the first picture');
  assert.equal(result.success, true);
  assert.equal(reloaded.returned(result).cardReadable, false);
  assert.equal(reloaded.returned(result).page, 'a page of a third site');
});

test('a step back to the very document the tab showed before does not hide that it moved', async () => {
  // The checkout commits before the picture and the tab steps back in history
  // right after it. The document it shows then is the one the mask pass saw,
  // under the same id, with nothing to hide: only the commits tell.
  for (const [mode, params] of Object.entries(MODES)) {
    const t = movingTab('a page of another site', { 'Page.getLayoutMetrics': ['checkout'], 'after picture': [BACK] });
    const result = await captureEngine.capture(params, 7, t.options);
    assert.equal(t.pictures[0].page, 'checkout', mode);
    assert.equal(t.pictures[0].cardReadable, true, `${mode}: the first picture shows the card number`);
    assert.equal(t.tab.documentId, 'doc-1', `${mode}: the tab is back on its first document`);
    if (mode === 'element') {
      // The page the tab stepped back to has no such element: no picture at all.
      assert.equal(result.code, 'SCREENSHOT_TARGET_NOT_FOUND', mode);
      assert.equal(result.image_data, undefined, mode);
      continue;
    }
    assert.equal(result.success, true, mode);
    assert.equal(t.pictures.length, 2, `${mode}: the picture is taken again`);
    const returned = t.returned(result);
    assert.equal(returned, t.pictures[1], mode);
    assert.equal(returned.page, 'a page of another site', mode);
    assert.equal(returned.cardReadable, false, mode);
  }

  // The same when the tab stepped away from the checkout and back to it: the
  // checkout is dotted again, but the picture is of the page in between.
  const away = movingTab('checkout', { 'Page.captureScreenshot': ['a page of another site'], 'after picture': [BACK] });
  const result = await captureEngine.capture({}, 7, away.options);
  assert.equal(away.pictures[0].page, 'a page of another site');
  assert.equal(result.success, true);
  assert.equal(away.pictures.length, 2);
  assert.equal(away.returned(result), away.pictures[1]);
  assert.equal(away.returned(result).page, 'checkout');
  assert.equal(away.returned(result).cardReadable, false);
});

test('a commit before the mask pass, in another tab or in a frame of this one, is no move', async () => {
  // The tab landed on the checkout during the settle wait: every mask pass
  // after that saw the checkout, and one picture is enough.
  const settled = movingTab('a page of another site', { settleScript: ['checkout'] });
  assert.equal((await captureEngine.capture({}, 7, settled.options)).success, true);
  assert.equal(settled.pictures.length, 1);
  assert.equal(settled.pictures[0].cardReadable, false);

  for (const [label, elsewhere] of [
    ['another tab', { tabId: 8, frameId: 0 }],
    ['a frame inside this tab', { tabId: 7, frameId: 3 }],
  ]) {
    for (const start of ['checkout', 'a page of another site']) {
      const t = movingTab(start, { 'Page.getLayoutMetrics': [{ elsewhere }], 'after picture': [{ elsewhere }] });
      const result = await captureEngine.capture({}, 7, t.options);
      assert.equal(result.success, true, `${label}, ${start}`);
      assert.equal(t.pictures.length, 1, `${label}, ${start}`);
    }
  }
});

test('the tab\'s commits are listened to only while a capture guards a filled value', async () => {
  const listening = (t) => t.browserCalls.filter((call) => call.startsWith('onCommitted.'));
  // One listener for the capture, taken off when it ends: with a picture,
  // with a refusal, and when the capture never got to a picture.
  const fine = movingTab('checkout');
  assert.equal((await captureEngine.capture({}, 7, fine.options)).success, true);
  assert.deepEqual(listening(fine), ['onCommitted.addListener', 'onCommitted.removeListener']);
  assert.equal(fine.listeners.size, 0);
  assert.equal(fine.browserCalls[0], 'onCommitted.addListener', 'it listens before the first mask pass asks for the document');
  assert.equal(fine.browserCalls.at(-1), 'onCommitted.removeListener');

  const restless = movingTab('a page of another site', {
    'Page.getLayoutMetrics': ['checkout'],
    'after picture': ['a page of a third site', 'a page of another site', 'a page of a third site'],
  });
  assert.equal((await captureEngine.capture({}, 7, restless.options)).success, false);
  assert.deepEqual(listening(restless), ['onCommitted.addListener', 'onCommitted.removeListener']);
  assert.equal(restless.listeners.size, 0);

  const refused = movingTab('the shop\'s error page');
  assert.equal((await captureEngine.capture({}, 7, refused.options)).code, 'SCREENSHOT_CAPTURE_FAILED');
  assert.equal(refused.pictures.length, 0);
  assert.deepEqual(listening(refused), ['onCommitted.addListener', 'onCommitted.removeListener']);
  assert.equal(refused.listeners.size, 0);

  // A browser whose event cannot be listened to: the capture goes on without.
  const broken = movingTab('checkout', {}, { commitEvents: false });
  broken.options.webNavigation.onCommitted = { addListener() { throw new Error('no such event'); }, removeListener() {} };
  assert.equal((await captureEngine.capture({}, 7, broken.options)).success, true);
  assert.equal(broken.pictures.length, 1);
  assert.equal(broken.pictures[0].cardReadable, false);
});

test('where the browser names no document, the tab\'s address tells that it moved', async () => {
  // No webNavigation for the engine: it falls back on the tab's URL.
  const t = movingTab('a page of another site',
    { 'Page.getLayoutMetrics': ['checkout'], 'after picture': ['a page of a third site'] }, { webNavigation: null });
  const result = await captureEngine.capture({}, 7, t.options);
  assert.equal(result.success, true);
  assert.equal(t.pictures[0].cardReadable, true);
  assert.equal(t.returned(result).cardReadable, false);
  assert.equal(t.pictures.length, 2);
});

test('the look after the picture does not depend on the browser naming the tab\'s document', async () => {
  // The browser cannot say which document the tab shows, so nothing can tell
  // that the tab moved. The page it shows after the picture is still asked.
  for (const start of ['an error page of another site', 'a page of another site']) {
    const t = movingTab(start, { 'Page.getLayoutMetrics': ['checkout'] },
      { webNavigation: { getFrame: () => Promise.reject(new Error('No frame with id 0 in tab with id 7.')) } });
    const result = await captureEngine.capture({}, 7, t.options);
    assert.equal(result.success, true, start);
    assert.equal(t.pictures[0].cardReadable, true, start);
    assert.equal(t.pictures.length, 2, start);
    assert.equal(t.returned(result).cardReadable, false, start);
  }
});

test('a tab that moves at every picture gets no screenshot after three', async () => {
  const t = movingTab('a page of another site', {
    'Page.getLayoutMetrics': ['checkout'],
    'after picture': ['a page of a third site', 'a page of another site', 'a page of a third site'],
  });
  const result = await captureEngine.capture({}, 7, t.options);
  assert.equal(result.success, false);
  assert.equal(result.code, 'SCREENSHOT_CAPTURE_FAILED');
  assert.equal(result.retryable, true);
  assert.match(result.error, /kept moving to another page/);
  assert.equal(result.image_data, undefined);
  assert.equal(t.pictures.length, 3);
  assert.equal(t.calls.at(-1), 'detach');
});

test('a value FSB filled is no reason to take a second picture of a tab that stays where it is', async () => {
  for (const [start, masks] of [['checkout', 2], ['a page of another site', 0]]) {
    const t = movingTab(start);
    const result = await captureEngine.capture({}, 7, t.options);
    assert.equal(result.success, true, start);
    assert.equal(t.pictures.length, 1, start);
    assert.equal(t.returned(result).cardReadable, false, start);
    assert.equal(t.calls.filter((call) => call === 'secretFieldsInPage:mask').length, masks, start);
    assert.equal(t.calls.filter((call) => call === 'secretFieldsInPage:verify').length, masks ? 1 : 0, start);
  }
});

test('a capture on a tab where FSB filled nothing makes no call it did not make before', async () => {
  const ordinary = [
    'attach', 'overlayInstallScript', 'settleScript', 'overlayInstallScript',
    'Page.getLayoutMetrics', 'Runtime.evaluate', 'Page.captureScreenshot', 'overlayRemoveScript', 'detach',
  ];
  // No record of filled values at all, and a record that holds nothing: the
  // page and the browser are asked exactly what a capture always asked them.
  for (const [label, extra] of [['no record', { secrets: null }], ['an empty record', { filled: false }]]) {
    const t = movingTab('a page of another site', {}, extra);
    const result = await captureEngine.capture({}, 7, t.options);
    assert.equal(result.success, true, label);
    assert.deepEqual(t.calls, ordinary, label);
    assert.deepEqual(t.browserCalls, ['tabs.get'], label);
  }
  const element = movingTab('checkout', {}, { filled: false });
  assert.equal((await captureEngine.capture(MODES.element, 7, element.options)).success, true);
  assert.deepEqual(element.calls, [
    'attach', 'overlayInstallScript', 'settleScript', 'overlayInstallScript',
    'Page.getLayoutMetrics', 'elementRectScript', 'Runtime.evaluate', 'Page.captureScreenshot', 'overlayRemoveScript', 'detach',
  ]);
  assert.deepEqual(element.browserCalls, ['tabs.get']);

  // FSB filled a value on another site: this page is still sent nothing and
  // gets no call more. Only the browser is asked which document the tab shows
  // and told to report the tab's commits while the capture runs.
  const elsewhere = movingTab('a page of another site');
  const result = await captureEngine.capture({}, 7, elsewhere.options);
  assert.equal(result.success, true);
  assert.deepEqual(elsewhere.calls, ordinary);
  assert.equal(elsewhere.browserCalls.every((call) => call === 'webNavigation.getFrame' || call === 'tabs.get' || call.startsWith('onCommitted.')), true);
  assert.equal(elsewhere.browserCalls.filter((call) => call === 'tabs.get').length, 1);
  assert.equal(elsewhere.listeners.size, 0);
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
