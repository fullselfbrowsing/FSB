/**
 * capture_screenshot without chrome.debugger (Safari).
 *
 * utils/screenshot-capture.js takes a tabs.captureVisibleTab path when the
 * platform reports caps.cdp === false: viewport is the captured image, region
 * and element are cropped out of it, and anything that needs more than the
 * visible viewport gets one of the typed codes mcp/src/tools/screenshots.ts
 * already maps. Locks:
 *   1. viewport returns the visible-tab PNG untouched, with page-space css_rect,
 *      the measured scale and the visible-viewport warning;
 *   2. FSB's overlays are hidden for the capture and restored after, unless
 *      include_fsb_overlays is true;
 *   3. region and element crops are cut at device pixels;
 *   4. off-screen targets, full_page, device emulation and background tabs are
 *      refused with typed codes before anything is captured;
 *   5. a platform with CDP keeps the debugger path;
 *   6. a window that is not painting (Safari covered or minimized) gets a quick
 *      answer instead of the caller's own timeout: the settle wait is cut short,
 *      a frame that never comes is a typed, retryable error, and a page that
 *      answers nothing at all hits the capture deadline;
 *   7. a page that will not run the overlay script is still captured, with a
 *      warning, and the try just before the picture decides that warning; one
 *      that will not run the viewport script or the element lookup gets
 *      SCREENSHOT_PAGE_NOT_SCRIPTABLE, not a missing element;
 *   8. a value FSB filled is dots in every picture that is returned, also when
 *      the tab lands on the page holding it while the capture runs: the page
 *      the tab shows is looked at again after the picture, the picture is
 *      taken again when the tab moved, and a tab where FSB filled nothing gets
 *      no call more than before.
 *
 * Run: node tests/safari-screenshot-capture.test.js
 */

'use strict';

const { webcrypto } = require('crypto');
const engine = require('../extension/utils/screenshot-capture.js');
const SecretRegistry = require('../extension/vault/secret-registry.js');
// Loading that file installs the worker's own record of filled values, which
// the engine would pick up; each check here says which record it captures with.
delete globalThis.fsbSecretRegistry;
delete globalThis.FsbSecretRegistry;

let passed = 0;
let failed = 0;
function passAssert(cond, msg) {
  if (cond) { passed++; console.log('  PASS:', msg); }
  else { failed++; console.error('  FAIL:', msg); }
}
function passAssertEqual(a, b, msg) { passAssert(a === b, msg + ' (got ' + JSON.stringify(a) + ')'); }

// Just enough PNG for pngDimensions(): signature + IHDR.
function pngBytes(width, height) {
  const bytes = new Uint8Array(33);
  bytes.set([137, 80, 78, 71, 13, 10, 26, 10], 0);
  const view = new DataView(bytes.buffer);
  view.setUint32(8, 13);
  bytes.set([73, 72, 68, 82], 12);
  view.setUint32(16, width);
  view.setUint32(20, height);
  return bytes;
}
const pngDataUrl = (w, h) => 'data:image/png;base64,' + Buffer.from(pngBytes(w, h)).toString('base64');

// Safari's answer for a script it did not run. Chrome rejects the call; Safari
// resolves it, with the reason beside an empty result (WebKit:
// toInjectionResultParameters).
const NO_ACCESS = 'Failed to execute script. Extension does not have access to this frame.';
const notRun = (error = NO_ACCESS) => [{ result: null, frameId: 0, error }];

function harness(opts = {}) {
  const view = Object.assign({ x: 0, y: 1000, width: 800, height: 600, contentWidth: 800, contentHeight: 4000 }, opts.view);
  const dpr = opts.dpr || 2;
  const calls = { scripts: [], captures: [], crops: [] };
  const chrome = {
    tabs: {
      // opts.activeSeq answers successive tabs.get calls, for a tab that
      // leaves the screen partway through the capture.
      get: async (id) => {
        calls.gets = (calls.gets || 0) + 1;
        const seq = opts.activeSeq;
        const active = seq ? seq[Math.min(calls.gets, seq.length) - 1] : opts.active !== false;
        return { id, windowId: 31, active, url: 'https://example.com/page' };
      },
      captureVisibleTab: (windowId, options) => {
        calls.captures.push({ windowId, options });
        if (opts.hang === 'capture') return new Promise(() => {});
        return Promise.resolve(pngDataUrl(view.width * dpr, view.height * dpr));
      }
    },
    scripting: {
      executeScript: async ({ target, func, args }) => {
        calls.scripts.push({ tabId: target.tabId, name: func.name, args });
        // A window that is not painting never reaches its next frame; a hung
        // page answers nothing at all.
        if (opts.hang === 'settle' && func.name === 'settleScript') return new Promise(() => {});
        if (opts.hang === 'page' && func.name !== 'overlayInstallScript') return new Promise(() => {});
        // opts.refuse(name, nth) picks the scripts a page will not run: nth
        // counts the calls of that name.
        const nth = calls.scripts.filter((script) => script.name === func.name).length;
        if (opts.refuse && opts.refuse(func.name, nth)) return notRun(opts.reason);
        if (func.name === 'viewportScript') return [{ result: view }];
        if (func.name === 'elementRectScript') return [{ result: opts.elementRect === undefined ? null : opts.elementRect }];
        return [{ result: true }];
      }
    }
  };
  const imaging = {
    Blob,
    createImageBitmap: async () => ({ width: view.width * dpr, height: view.height * dpr, close() {} }),
    OffscreenCanvas: class {
      constructor(w, h) { this.w = w; this.h = h; }
      getContext() {
        return { drawImage: (...a) => calls.crops.push({ args: a.slice(1), size: [this.w, this.h] }) };
      }
      async convertToBlob() {
        const out = pngBytes(this.w, this.h);
        return { arrayBuffer: async () => out.buffer };
      }
    }
  };
  return {
    calls,
    options: { platform: { caps: { cdp: false } }, chrome, crypto: webcrypto, imaging },
    names: () => calls.scripts.map((s) => s.name)
  };
}

const SHOP = 'https://shop.example';
const CARD = '4111111111111111';
// The pages a tab can show: whether they run scripts, whether they show the
// card number FSB filled on SHOP, and how far they are scrolled.
const PAGES = {
  checkout: { url: SHOP + '/checkout', scripts: true, showsCard: true, scrollY: 1000 },
  'the shop\'s error page': { url: SHOP + '/pay', scripts: false, showsCard: false, scrollY: 0 },
  'a page of another site': { url: 'https://pay.example/3ds', scripts: true, showsCard: false, scrollY: 0 },
  'a page of a third site': { url: 'https://bank.example/done', scripts: true, showsCard: false, scrollY: 400 },
};
// On the checkout alone; 100 px below the top of its viewport.
const CARD_FIELD = { x: 40, y: 1100, width: 120, height: 60 };

// A move that is a step back in history to the page the capture began on: the
// same address again, and the page as it was left.
const BACK = 'back to the first page';

// A tab on screen that moves from one page to another while it is captured,
// with the real record of a card number FSB filled into it on SHOP. `moves`
// names the page the tab commits just before the nth picture is taken
// ('captureVisibleTab': [first, second, ...]) or right after it ('after
// picture'). A move of the form { elsewhere } is a commit the browser reports
// of another tab or of a frame inside this one: the tab stays where it is.
// The browser reports each commit to whoever listens. Every picture notes the
// page it shows and whether the card number was readable in it. As in Safari,
// the browser gives documents no id.
function movingTab(start, moves = {}, extra = {}) {
  const tab = { page: start, dotted: false, overlaysHidden: false };
  const calls = [];
  const browserCalls = [];
  const pictures = [];
  const crops = [];
  const counts = {};
  const listeners = new Set();
  let first = null;
  let left = false;
  const show = (page) => {
    if (page && page.elsewhere) { for (const listener of [...listeners]) listener(page.elsewhere); return; }
    if (!left) { first = { ...tab }; left = true; }
    if (page === BACK) { Object.assign(tab, first); left = false; }
    else Object.assign(tab, { page, dotted: false, overlaysHidden: false });
    for (const listener of [...listeners]) listener({ tabId: 7, frameId: 0, url: PAGES[tab.page].url });
  };
  const step = (name) => {
    counts[name] = (counts[name] || 0) + 1;
    const next = (moves[name] || [])[counts[name] - 1];
    if (next) show(next);
  };
  const scripting = {
    executeScript: async ({ target, func, args }) => {
      const operation = func.name === 'secretFieldsInPage' ? args[0] : null;
      calls.push(operation ? func.name + ':' + operation : func.name);
      const page = PAGES[tab.page];
      if (!page.scripts || (extra.refuse && extra.refuse(func.name, args))) return notRun();
      if (operation === 'unmask') { tab.dotted = false; return [{ result: 1 }]; }
      if (operation) {
        // The page call does nothing in a page of another origin than its values'.
        if (args[4] !== new URL(page.url).origin) return [{ result: 0 }];
        if (operation === 'mask') { tab.dotted = true; return [{ result: page.showsCard ? 1 : 0 }]; }
        if (operation === 'verify') return [{ result: page.showsCard && !tab.dotted ? 1 : 0 }];
      }
      if (func.name === 'overlayInstallScript') tab.overlaysHidden = true;
      if (func.name === 'viewportScript') return [{ result: { x: 0, y: page.scrollY, width: 800, height: 600, contentWidth: 800, contentHeight: 4000 } }];
      if (func.name === 'elementRectScript') return [{ result: tab.page === 'checkout' ? CARD_FIELD : null }];
      return [{ result: target.tabId === 7 }];
    }
  };
  const webNavigation = {
    getFrame: async () => {
      browserCalls.push('webNavigation.getFrame');
      return { frameId: 0, url: PAGES[tab.page].url };
    }
  };
  // extra.commitEvents: false for a browser that reports no commits.
  if (extra.commitEvents !== false) {
    webNavigation.onCommitted = {
      addListener: (listener) => { browserCalls.push('onCommitted.addListener'); listeners.add(listener); },
      removeListener: (listener) => { browserCalls.push('onCommitted.removeListener'); listeners.delete(listener); }
    };
  }
  const registry = SecretRegistry.createSecretRegistry({ chrome: { webNavigation, scripting }, keepAwake() {} });
  if (extra.filled !== false) registry.note(7, [CARD], SHOP);
  const chrome = {
    tabs: {
      get: async (id) => {
        browserCalls.push('tabs.get');
        return { id, windowId: 31, active: true, url: PAGES[tab.page].url };
      },
      captureVisibleTab: async () => {
        step('captureVisibleTab');
        calls.push('captureVisibleTab');
        // Each picture has a length of its own, so a result can be told apart.
        const bytes = new Uint8Array(33 + pictures.length + 1);
        bytes.set(pngBytes(1600, 1200), 0);
        const data = Buffer.from(bytes).toString('base64');
        pictures.push({ page: tab.page, cardReadable: PAGES[tab.page].showsCard && !tab.dotted, overlaysHidden: tab.overlaysHidden, data, size: bytes.length });
        step('after picture');
        return 'data:image/png;base64,' + data;
      }
    },
    scripting
  };
  // extra.webNavigation: false for a browser without it, or the engine's own.
  if (extra.webNavigation !== false) chrome.webNavigation = extra.webNavigation || webNavigation;
  const imaging = {
    Blob,
    // Remembers which picture a crop was cut out of.
    createImageBitmap: async (blob) => ({ from: pictures.find((picture) => picture.size === blob.size), close() {} }),
    OffscreenCanvas: class {
      constructor(w, h) { this.w = w; this.h = h; }
      getContext() {
        return { drawImage: (bitmap, ...at) => crops.push({ from: bitmap.from, at: at.slice(0, 4) }) };
      }
      async convertToBlob() {
        const out = pngBytes(this.w, this.h);
        return { arrayBuffer: async () => out.buffer };
      }
    }
  };
  const options = { platform: { caps: { cdp: false } }, chrome, crypto: webcrypto, imaging };
  if (extra.secrets !== null) options.secrets = registry;
  return {
    tab,
    calls,
    browserCalls,
    pictures,
    crops,
    listeners,
    options,
    // The picture a result shows: the visible-tab image itself, or the one its crop was cut out of.
    returned: (result) => pictures.find((picture) => picture.data === result.image_data)
      || (crops.length > 0 ? crops[crops.length - 1].from : null) || null
  };
}

(async function run() {
  for (const slips of [1, 3]) {
    const h = harness();
    let checks = 0;
    let restores = 0;
    h.options.secrets = {
      async maskForCapture() { return 'mask'; },
      async recheckAfterCapture() { return ++checks <= slips ? 1 : 0; },
      async unmaskAfterCapture() { restores++; }
    };
    const res = await engine.capture({}, 7, h.options);
    passAssertEqual(res.success, slips === 1, 'capture returns only a verified frame');
    passAssertEqual(h.calls.captures.length, Math.min(slips + 1, 3), 'an exposed value triggers a bounded retry');
    passAssertEqual(restores, 1, 'the mask is removed on success and refusal');
  }

  console.log('\n=== 1-2. viewport ===');
  {
    const h = harness();
    const res = await engine.capture({}, 7, h.options);
    passAssert(res.success === true, 'viewport capture succeeds');
    passAssertEqual(h.calls.captures.length, 1, 'one captureVisibleTab call');
    passAssertEqual(h.calls.captures[0].windowId, 31, 'on the tab\'s own window');
    passAssertEqual(h.calls.captures[0].options.format, 'png', 'as PNG');
    passAssertEqual(res.image_data, pngDataUrl(1600, 1200).split(',')[1], 'the visible-tab image is returned untouched');
    passAssertEqual(res.metadata.output_width, 1600, 'output is device pixels wide');
    passAssertEqual(res.metadata.css_rect.y, 1000, 'css_rect is in page space (scrolled viewport)');
    passAssertEqual(res.metadata.effective_emulation.device_scale_factor, 2, 'scale measured from the image');
    passAssert(res.metadata.warnings.some((w) => w.code === 'SCREENSHOT_VISIBLE_VIEWPORT_ONLY'), 'says it is the visible viewport only');
    passAssertEqual(res.metadata.source_url, 'https://example.com/page', 'source_url from the tab');
    passAssert(/^[0-9a-f]{64}$/.test(res.metadata.sha256), 'sha256 recorded');
    const names = h.names();
    passAssertEqual(names.filter((n) => n === 'overlayInstallScript').length, 2, 'overlays hidden before and after the settle wait');
    passAssertEqual(names[names.length - 1], 'overlayRemoveScript', 'and restored last');

    const keep = harness();
    await engine.capture({ include_fsb_overlays: true }, 7, keep.options);
    passAssert(!keep.names().some((n) => /overlay/.test(n)), 'include_fsb_overlays: overlays left alone');
  }

  console.log('\n=== 3. region and element crops ===');
  {
    const h = harness();
    const res = await engine.capture({ mode: 'region', x: 100, y: 50, width: 200, height: 100 }, 7, h.options);
    passAssert(res.success === true, 'viewport-space region succeeds');
    passAssertEqual(JSON.stringify(h.calls.crops[0] && h.calls.crops[0].args.slice(0, 4)), JSON.stringify([200, 100, 400, 200]),
      'cropped at device pixels from the viewport origin');
    passAssertEqual(res.metadata.output_width, 400, 'crop output width');
    passAssertEqual(res.metadata.output_height, 200, 'crop output height');
    passAssert(res.image_data !== pngDataUrl(1600, 1200).split(',')[1], 'the crop, not the whole screen, is returned');

    const e = harness({ elementRect: { x: 40, y: 1100, width: 120, height: 60 } });
    const el = await engine.capture({ mode: 'element', selector: '#card' }, 7, e.options);
    passAssert(el.success === true, 'on-screen element succeeds');
    passAssertEqual(JSON.stringify(e.calls.crops[0] && e.calls.crops[0].args.slice(0, 4)), JSON.stringify([80, 200, 240, 120]),
      'element page rect is shifted by the scroll offset, then scaled');
  }

  console.log('\n=== 4. refused before capture ===');
  {
    const off = harness({ elementRect: { x: 40, y: 1550, width: 120, height: 200 } });
    const res = await engine.capture({ mode: 'element', selector: '#footer' }, 7, off.options);
    passAssertEqual(res.code, 'SCREENSHOT_REGION_OUT_OF_BOUNDS', 'an element running off screen is out of bounds');
    passAssert(/scroll/i.test(res.error), 'and the message says to scroll it into view');
    passAssertEqual(off.calls.captures.length, 0, 'nothing is captured');
    passAssertEqual(off.names()[off.names().length - 1], 'overlayRemoveScript', 'overlays still restored');

    const missing = harness({ elementRect: null });
    const nf = await engine.capture({ mode: 'element', selector: '#nope' }, 7, missing.options);
    passAssertEqual(nf.code, 'SCREENSHOT_TARGET_NOT_FOUND', 'a missing element is not found');

    const full = harness();
    const fp = await engine.capture({ mode: 'full_page' }, 7, full.options);
    passAssertEqual(fp.code, 'INVALID_SCREENSHOT_ARGUMENTS', 'full_page is refused as an argument this browser cannot honour');
    passAssertEqual(full.calls.scripts.length + full.calls.captures.length, 0, 'without touching the page');

    const emu = harness();
    const dm = await engine.capture({ device_mode: 'mobile', viewport_width: 390, viewport_height: 844 }, 7, emu.options);
    passAssertEqual(dm.code, 'INVALID_SCREENSHOT_ARGUMENTS', 'device emulation is refused');

    const hidden = harness({ active: false });
    const bg = await engine.capture({}, 7, hidden.options);
    passAssertEqual(bg.code, 'SCREENSHOT_CAPTURE_FAILED', 'a background tab cannot be captured');
    passAssertEqual(bg.retryable, true, 'retryable: switch_tab then retry');
    passAssert(/switch_tab/.test(bg.error), 'and the message says how');
    passAssertEqual(hidden.calls.scripts.length, 0, 'no script ran in the background tab');

    // Another agent or the user switches tabs during the settle wait.
    const switched = harness({ activeSeq: [true, false] });
    const moved = await engine.capture({}, 7, switched.options);
    passAssertEqual(moved.code, 'SCREENSHOT_CAPTURE_FAILED', 'a tab that left the screen during the capture fails');
    passAssertEqual(moved.retryable, true, 'retryably');
    passAssertEqual(switched.calls.captures.length, 0, 'without capturing the tab that took its place');
    passAssert(switched.names().includes('overlayRemoveScript'), 'and the hidden overlays are restored');
  }

  console.log('\n=== 5. a platform with CDP keeps the debugger path ===');
  {
    const h = harness();
    h.options.platform = { caps: { cdp: true } };
    const res = await engine.capture({}, 7, { platform: h.options.platform, chrome: { tabs: h.options.chrome.tabs } });
    passAssertEqual(res.code, 'SCREENSHOT_CAPTURE_FAILED', 'no debugger API -> the CDP path\'s own error');
    passAssertEqual(h.calls.captures.length, 0, 'captureVisibleTab is not used');
  }

  console.log('\n=== 6. a window that is not painting ===');
  const limits = { deadlineMs: 400, visibleTabSettleMs: 30, visibleTabCaptureMs: 40 };
  {
    const h = harness({ hang: 'settle' });
    const started = Date.now();
    const res = await engine.capture({}, 7, Object.assign(h.options, limits));
    passAssert(res.success === true, 'a settle wait that never ends does not stop the capture');
    passAssert(Date.now() - started < 300, 'it is cut short on its own limit, well inside the deadline');
    passAssert(res.metadata.warnings.some((w) => w.code === 'SCREENSHOT_SETTLE_INCOMPLETE'), 'and the result says the page had not settled');
    passAssertEqual(h.names()[h.names().length - 1], 'overlayRemoveScript', 'overlays are still restored');
  }
  {
    const h = harness({ hang: 'settle' });
    const started = Date.now();
    await engine.capture({ wait_ms: 80 }, 7, Object.assign(h.options, limits));
    passAssert(Date.now() - started >= 100, 'a requested wait_ms is added to the settle limit, not swallowed by it');
  }
  {
    const h = harness({ hang: 'capture' });
    const started = Date.now();
    const res = await engine.capture({}, 7, Object.assign(h.options, limits));
    passAssertEqual(res.code, 'SCREENSHOT_CAPTURE_FAILED', 'a frame that never comes is a typed error');
    passAssertEqual(res.retryable, true, 'that can be retried');
    passAssert(/covered or minimized/.test(res.error || res.message || ''), 'and says the window may be covered or minimized');
    passAssert(Date.now() - started < 300, 'after its own short limit, not the capture deadline');
    passAssertEqual(h.names()[h.names().length - 1], 'overlayRemoveScript', 'overlays are restored after the failure');
  }
  {
    const h = harness({ hang: 'page' });
    const started = Date.now();
    const res = await engine.capture({}, 7, Object.assign(h.options, limits));
    passAssertEqual(res.code, 'PAGE_UNRESPONSIVE', 'a page that answers nothing hits the capture deadline, as on the CDP path');
    passAssert(Date.now() - started >= 380 && Date.now() - started < 1500, 'at the deadline, without waiting on the overlay restore');
    passAssertEqual(h.calls.captures.length, 0, 'and nothing is captured');
  }
  {
    const h = harness();
    const res = await engine.capture({}, 7, Object.assign(h.options, limits));
    passAssert(res.success === true && !res.metadata.warnings.some((w) => w.code === 'SCREENSHOT_SETTLE_INCOMPLETE'),
      'a window that is painting is captured as before, with no settle warning');
  }

  console.log('\n=== 7. a page that will not run scripts ===');
  {
    const h = harness({ refuse: (name) => name === 'overlayInstallScript' });
    const res = await engine.capture({}, 7, h.options);
    passAssert(res.success === true, 'a page that will not run the overlay script is still captured');
    passAssertEqual(res.image_data, pngDataUrl(1600, 1200).split(',')[1], 'as the visible-tab image');
    passAssertEqual(JSON.stringify(((res.metadata || {}).warnings || []).map((w) => w.code)),
      JSON.stringify(['SCREENSHOT_VISIBLE_VIEWPORT_ONLY', 'SCREENSHOT_OVERLAYS_NOT_HIDDEN']), 'and the result says the overlays may show');
    passAssertEqual(h.names().filter((n) => n === 'overlayInstallScript').length, 2, 'after trying before and after the settle wait');
    passAssertEqual(h.names()[h.names().length - 1], 'overlayRemoveScript', 'and the restore is still asked for');

    // The try just before the picture decides whether the overlays count as hidden.
    const overlayWarned = (res) => ((res.metadata || {}).warnings || []).some((w) => w.code === 'SCREENSHOT_OVERLAYS_NOT_HIDDEN');
    const late = harness({ refuse: (name, nth) => name === 'overlayInstallScript' && nth === 1 });
    const hidden = await engine.capture({}, 7, late.options);
    passAssert(hidden.success === true && !overlayWarned(hidden), 'refused on the first try alone, the overlays were hidden for the picture: no warning');
    const early = harness({ refuse: (name, nth) => name === 'overlayInstallScript' && nth === 2 });
    const shown = await engine.capture({}, 7, early.options);
    passAssert(shown.success === true && overlayWarned(shown), 'refused on the second try alone, they may show: the warning is there');
    passAssertEqual(((shown.metadata || {}).warnings || []).filter((w) => w.code === 'SCREENSHOT_OVERLAYS_NOT_HIDDEN').length, 1, 'once');

    const lookup = harness({ refuse: (name) => name === 'elementRectScript' });
    const el = await engine.capture({ mode: 'element', selector: '#card' }, 7, lookup.options);
    passAssertEqual(el.code, 'SCREENSHOT_PAGE_NOT_SCRIPTABLE', 'a lookup the page will not run is not a missing element');
    passAssert(/^The page would not run the element lookup/.test(el.error) && /viewport screenshot/.test(el.error),
      'and the message points to a viewport screenshot');
    passAssertEqual(lookup.calls.captures.length, 0, 'nothing is captured');

    // Without the viewport there is no scale, so no mode can go on.
    for (const reason of ['JavaScript execution targeted an invalid frame', 'A JavaScript exception occurred']) {
      const moving = await engine.capture({ mode: 'element', selector: '#card' }, 7, harness({ refuse: (name) => name === 'elementRectScript', reason }).options);
      passAssert(moving.code === 'SCREENSHOT_PAGE_NOT_SCRIPTABLE' && moving.retryable === true, `"${reason}" comes with a page change, so the next page may take the lookup`);
    }
    const none = harness({ refuse: () => true });
    const res2 = await engine.capture({}, 7, none.options);
    passAssertEqual(res2.code, 'SCREENSHOT_PAGE_NOT_SCRIPTABLE', 'a page that runs no script at all cannot be captured here');
    passAssert(/reads its viewport/.test(res2.error) && res2.error.endsWith(NO_ACCESS), 'and the message says which script, and why');
    passAssertEqual(res2.retryable, false, 'not retryable');
    const unborn = await engine.capture({}, 7, harness({ refuse: () => true, reason: 'Failed to execute script.' }).options);
    passAssert(unborn.code === 'SCREENSHOT_PAGE_NOT_SCRIPTABLE' && unborn.retryable === true, 'a tab without a page yet may have one the next time');
    passAssertEqual(none.calls.captures.length, 0, 'nothing is captured');
    passAssertEqual(none.names()[none.names().length - 1], 'overlayRemoveScript', 'and the restore is still asked for');
  }

  console.log('\n=== 8. a value FSB filled, and a tab that moves on during the capture ===');
  const SAFARI_MODES = {
    viewport: {},
    region: { mode: 'region', x: 100, y: 50, width: 200, height: 100 },
    element: { mode: 'element', selector: '#card' }
  };
  for (const [mode, params] of Object.entries(SAFARI_MODES)) {
    // The tab commits the checkout between the mask pass and the picture.
    const t = movingTab(mode === 'element' ? 'checkout' : 'a page of another site', { captureVisibleTab: ['checkout'] });
    const res = await engine.capture(params, 7, t.options);
    passAssert(res.success === true, mode + ': a capture during which the tab lands on the page holding a filled value still succeeds');
    passAssert(t.pictures.length === 2 && t.pictures[0].cardReadable === true, mode + ': the first picture shows the card number, so a second is taken');
    const returned = t.returned(res);
    passAssert(returned === t.pictures[1] && returned.cardReadable === false, mode + ': the one returned is the second, with the card number as dots');
    passAssert(returned && returned.overlaysHidden === true, mode + ': and FSB\'s overlays hidden on the page it shows');
    passAssertEqual(res.metadata.css_rect.y, { viewport: 1000, region: 1050, element: 1100 }[mode], mode + ': measured on the page the picture shows');
    passAssert(t.tab.dotted === false, mode + ': the dots come off the page afterwards');
    passAssert(!JSON.stringify(res).includes(CARD), mode + ': no value in the result');
  }
  {
    // The element is measured again for the second picture: the crop is cut
    // where the checkout has it, out of the second picture.
    const t = movingTab('checkout', { captureVisibleTab: ['checkout'] });
    await engine.capture(SAFARI_MODES.element, 7, t.options);
    const crop = t.crops[t.crops.length - 1];
    passAssertEqual(JSON.stringify(crop && crop.at), JSON.stringify([80, 200, 240, 120]), 'the element is cut out at device pixels');
    passAssert(!!crop && crop.from === t.pictures[1], 'of the picture taken again');

    const gone = movingTab('checkout', { 'after picture': ['a page of another site'] });
    const none = await engine.capture(SAFARI_MODES.element, 7, gone.options);
    passAssertEqual(none.code, 'SCREENSHOT_TARGET_NOT_FOUND', 'an element the page the tab moved to does not have is looked up again, and not found');
    passAssert(!none.image_data && gone.pictures.length === 1, 'so no picture is returned');

    const full = movingTab('a page of another site', { captureVisibleTab: ['checkout'] });
    const fp = await engine.capture({ mode: 'full_page' }, 7, full.options);
    passAssert(fp.code === 'INVALID_SCREENSHOT_ARGUMENTS' && full.pictures.length === 0 && full.calls.length === 0,
      'full_page is refused here as before, without a picture or a page call');
  }
  {
    const t = movingTab('a page of another site', { captureVisibleTab: ['the shop\'s error page'] });
    const res = await engine.capture({}, 7, t.options);
    passAssertEqual(res.code, 'SCREENSHOT_CAPTURE_FAILED', 'a page the tab lands on that cannot be dotted gets no screenshot');
    passAssert(res.success === false && !res.image_data && /could not hide the values it filled/.test(res.error), 'and the answer says why');
    passAssertEqual(res.retryable, true, 'Safari does not say that it is an error page, so the next try may find another page');
  }
  {
    // A script Safari did not run comes back as an answer, not an error. Taken
    // for a mask it would let the value through: the dots script before the
    // picture, or the check after it.
    const silent = (operation) => movingTab('checkout', {}, { refuse: (name, args) => name === 'secretFieldsInPage' && args[0] === operation });
    const unmasked = silent('mask');
    const res = await engine.capture({}, 7, unmasked.options);
    passAssert(res.success === false && !res.image_data && res.retryable === true && unmasked.pictures.length === 0,
      'a dots script Safari did not run gets no picture');
    const unchecked = await engine.capture({}, 7, silent('verify').options);
    passAssert(unchecked.success === false && !unchecked.image_data && /could not check that the values it filled stayed hidden/.test(unchecked.error),
      'and a check Safari did not run returns none');
  }
  {
    // Two moves inside one capture: the checkout commits before the picture
    // and the tab has left it again before the page is checked.
    for (const [mode, params] of Object.entries(SAFARI_MODES)) {
      if (mode === 'element') continue;
      const t = movingTab('a page of another site', { captureVisibleTab: ['checkout'], 'after picture': ['a page of a third site'] });
      const res = await engine.capture(params, 7, t.options);
      passAssert(t.pictures[0].cardReadable === true, mode + ': the tab left the checkout again before the check, and the first picture shows the card number');
      const returned = t.returned(res);
      passAssert(res.success === true && returned === t.pictures[1], mode + ': the tab moved, so that picture is dropped for a second one');
      passAssert(returned && returned.page === 'a page of a third site' && returned.cardReadable === false, mode + ': of the page the tab shows now');
    }
    // The same in a browser that reports no commits: the address tells.
    const quiet = movingTab('a page of another site', { captureVisibleTab: ['checkout'], 'after picture': ['a page of a third site'] }, { commitEvents: false });
    const told = await engine.capture({}, 7, quiet.options);
    passAssert(told.success === true && quiet.pictures.length === 2 && quiet.returned(told).cardReadable === false,
      'with no commits reported the address the browser names tells that the tab moved');

    // No webNavigation at all: the tab's own address tells that it moved.
    const plain = movingTab('a page of another site', { captureVisibleTab: ['checkout'], 'after picture': ['a page of a third site'] }, { webNavigation: false });
    const res = await engine.capture({}, 7, plain.options);
    passAssert(res.success === true && plain.pictures.length === 2 && plain.returned(res).cardReadable === false,
      'without webNavigation the tab\'s address tells that it moved');

    // A browser that cannot say what the tab shows: nothing can tell that the
    // tab moved, and the page it shows after the picture is still asked.
    const blind = movingTab('a page of another site', { captureVisibleTab: ['checkout'] },
      { webNavigation: { getFrame: () => Promise.reject(new Error('No frame with id 0 in tab with id 7.')) } });
    const seen = await engine.capture({}, 7, blind.options);
    passAssert(seen.success === true && blind.pictures.length === 2 && blind.pictures[0].cardReadable === true && blind.returned(seen).cardReadable === false,
      'the look after the picture does not depend on the browser naming what the tab shows');

    const restless = movingTab('a page of another site', {
      captureVisibleTab: ['checkout'],
      'after picture': ['a page of a third site', 'a page of another site', 'a page of a third site']
    });
    const refused = await engine.capture({}, 7, restless.options);
    passAssertEqual(refused.code, 'SCREENSHOT_CAPTURE_FAILED', 'a tab that moves at every picture gets no screenshot');
    passAssert(refused.retryable === true && /kept moving to another page/.test(refused.error) && !refused.image_data, 'retryably, and the answer says the tab kept moving');
    passAssertEqual(restless.pictures.length, 3, 'after three pictures');
    passAssertEqual(restless.calls[restless.calls.length - 1], 'overlayRemoveScript', 'and the overlays are restored');
  }
  {
    // The checkout commits before the picture and the tab steps back right
    // after it, to the address the mask pass saw, where nothing is to hide:
    // only the commits tell that the picture is of a page in between.
    for (const [mode, params] of Object.entries(SAFARI_MODES)) {
      if (mode === 'element') continue;
      const t = movingTab('a page of another site', { captureVisibleTab: ['checkout'], 'after picture': [BACK] });
      const res = await engine.capture(params, 7, t.options);
      passAssert(t.pictures[0].page === 'checkout' && t.pictures[0].cardReadable === true && t.tab.page === 'a page of another site',
        mode + ': the tab showed the checkout for the picture and stepped back to the address it had before');
      const returned = t.returned(res);
      passAssert(res.success === true && t.pictures.length === 2 && returned === t.pictures[1], mode + ': its commits tell that it moved, so that picture is dropped for a second one');
      passAssert(returned && returned.page === 'a page of another site' && returned.cardReadable === false, mode + ': of the page the tab is back on');
    }
    // A commit of another tab, or of a frame inside this one, is no move.
    for (const [label, elsewhere] of [['another tab', { tabId: 8, frameId: 0 }], ['a frame inside this tab', { tabId: 7, frameId: 3 }]]) {
      const t = movingTab('checkout', { captureVisibleTab: [{ elsewhere }], 'after picture': [{ elsewhere }] });
      const res = await engine.capture({}, 7, t.options);
      passAssert(res.success === true && t.pictures.length === 1, 'a commit in ' + label + ' is no reason for a second picture');
    }
    // One listener for the capture, taken off when it ends, picture or not.
    const listening = (t) => JSON.stringify(t.browserCalls.filter((call) => call.startsWith('onCommitted.')));
    const once = JSON.stringify(['onCommitted.addListener', 'onCommitted.removeListener']);
    const fine = movingTab('checkout');
    await engine.capture({}, 7, fine.options);
    passAssert(listening(fine) === once && fine.listeners.size === 0, 'the tab\'s commits are listened to for the length of the capture');
    const none = movingTab('a page of another site', { captureVisibleTab: ['the shop\'s error page'] });
    const refusedHere = await engine.capture({}, 7, none.options);
    passAssert(refusedHere.success === false && !refusedHere.image_data && listening(none) === once && none.listeners.size === 0,
      'and the listener comes off when the capture ends without a picture');
  }
  {
    // The mask stays in force on a page that refuses the overlay script.
    const t = movingTab('checkout', {}, { refuse: (name) => name === 'overlayInstallScript' });
    const res = await engine.capture({}, 7, t.options);
    passAssert(res.success === true && t.returned(res).cardReadable === false, 'a page that refuses the overlay script alone is captured with the card number as dots');
    const shot = t.calls.indexOf('captureVisibleTab');
    passAssert(t.calls.indexOf('secretFieldsInPage:mask') >= 0 && t.calls.indexOf('secretFieldsInPage:mask') < shot
        && t.calls.indexOf('secretFieldsInPage:verify') > shot, 'dotted before the picture and checked after it');
    passAssert(res.metadata.warnings.some((w) => w.code === 'SCREENSHOT_OVERLAYS_NOT_HIDDEN'), 'and the result says the overlays may show');
  }
  {
    // A tab that stays where it is: one picture, and no call more than before.
    const ordinary = ['overlayInstallScript', 'settleScript', 'overlayInstallScript', 'viewportScript', 'captureVisibleTab', 'overlayRemoveScript'];
    for (const [label, extra] of [['no record of filled values', { secrets: null }], ['a record that holds nothing', { filled: false }]]) {
      const t = movingTab('a page of another site', {}, extra);
      const res = await engine.capture({}, 7, t.options);
      passAssert(res.success === true && JSON.stringify(t.calls) === JSON.stringify(ordinary), label + ': the page is asked what a capture always asked it');
      passAssertEqual(JSON.stringify(t.browserCalls), JSON.stringify(['tabs.get', 'tabs.get', 'tabs.get']), label + ': and the browser too');
    }
    const elsewhere = movingTab('a page of another site');
    const res = await engine.capture({}, 7, elsewhere.options);
    passAssert(res.success === true && JSON.stringify(elsewhere.calls) === JSON.stringify(ordinary),
      'a value FSB filled on another site: this page still gets no call more');
    passAssertEqual(elsewhere.browserCalls.filter((call) => call === 'tabs.get').length, 3, 'only the browser is asked which document the tab shows');
    passAssert(elsewhere.browserCalls.every((call) => call === 'tabs.get' || call === 'webNavigation.getFrame' || call.startsWith('onCommitted.')) && elsewhere.listeners.size === 0,
      'and told to report the tab\'s commits while the capture runs');
    const stays = movingTab('checkout');
    const kept = await engine.capture({}, 7, stays.options);
    passAssert(kept.success === true && stays.pictures.length === 1 && stays.returned(kept).cardReadable === false,
      'on the page holding the value, one picture is enough: dotted before it, checked after it');
  }

  console.log('\n---');
  for (const hang of [undefined, 'capture']) {
    const h = harness({ hang });
    const executeScript = h.options.chrome.scripting.executeScript;
    h.options.chrome.scripting.executeScript = (params) => params.func.name === 'overlayRemoveScript'
      ? new Promise(() => {}) : executeScript(params);
    let watchdog;
    const result = await Promise.race([
      engine.capture({}, 7, Object.assign(h.options, { deadlineMs: 80, visibleTabCaptureMs: 20 })),
      new Promise((resolve) => { watchdog = setTimeout(() => resolve(null), 1000); })
    ]);
    clearTimeout(watchdog);
    passAssert(result !== null, 'a stalled overlay restore cannot hold the result beyond the deadline');
    passAssert(h.names().includes('viewportScript'), 'the capture reached the page before cleanup stalled');
    if (hang === 'capture') {
      passAssertEqual(result && result.code, 'SCREENSHOT_CAPTURE_FAILED', 'cleanup preserves the capture failure');
    } else {
      passAssert(result && result.success === true, 'cleanup preserves a successful capture');
    }
  }
  console.log('passed:', passed, 'failed:', failed);
  if (failed > 0) process.exit(1);
})().catch((err) => {
  console.error('TEST HARNESS ERROR:', err);
  process.exit(1);
});
