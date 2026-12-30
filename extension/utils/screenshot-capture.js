/**
 * Chromium compositor screenshot engine used by autopilot and MCP.
 *
 * The engine intentionally returns base64 only to its immediate caller. Each
 * front door is responsible for its delivery policy (transient model image or
 * private MCP-managed file/native image result).
 */
(function initFsbScreenshotCapture(root) {
  'use strict';

  const PNG_MIME_TYPE = 'image/png';
  const MAX_EDGE = 16384;
  const MAX_PIXELS = 25000000;
  const MAX_BYTES = 25 * 1024 * 1024;
  // A hung page never settles an injected script or a CDP command. Give up
  // before the 20s lease watchdog and the MCP call timeout do.
  const CAPTURE_DEADLINE_MS = 15000;
  // A browser without CDP captures what is on screen, and Safari paints nothing
  // while its window is covered or minimized: a wait for the next frame never
  // ends there, and captureVisibleTab may never answer. Neither is a hung page,
  // so each gets a short limit of its own inside the capture deadline.
  const VISIBLE_TAB_SETTLE_MS = 2000;
  const VISIBLE_TAB_CAPTURE_MS = 5000;
  // Pictures taken in all when a page keeps putting a value FSB filled into
  // fields without dots; past this, no screenshot.
  const SECRET_CAPTURE_ATTEMPTS = 3;
  const VALID_MODES = new Set(['viewport', 'full_page', 'region', 'element']);
  const VALID_COORDINATE_SPACES = new Set(['viewport', 'page']);
  const VALID_DEVICE_MODES = new Set(['current', 'desktop', 'mobile']);
  const VALID_ORIENTATIONS = new Set(['auto', 'portrait', 'landscape']);

  class ScreenshotError extends Error {
    constructor(code, message, options = {}) {
      super(message);
      this.name = 'ScreenshotError';
      this.code = code;
      this.retryable = options.retryable === true;
      if (options.cause) this.cause = options.cause;
    }
  }

  function fail(code, message, options) {
    throw new ScreenshotError(code, message, options);
  }

  // What a browser says of a page that is changing, which the next page may not
  // repeat: Chrome's script calls, its debugger, and Safari (the last three).
  const PASSING_REFUSAL = /\b(?:was removed|is not ready|no (?:frame|document) with id|not attached to an active page|targeted an invalid frame)\b|^(?:Failed to execute script\.|A JavaScript exception occurred)$/i;

  // The page refused a script this capture cannot do without. That says
  // nothing about what the caller asked for, a selector included.
  const LOOKUP_REFUSED = 'The page would not run the element lookup, so the selector was never tried. Take a viewport screenshot instead.';
  const VIEWPORT_REFUSED = 'The page would not run the script that reads its viewport, and this browser cannot take a screenshot without it.';
  function failNotScriptable(message, error) {
    const reason = error && error.message ? error.message : String(error);
    fail('SCREENSHOT_PAGE_NOT_SCRIPTABLE', `${message} Reason: ${reason}`, { retryable: PASSING_REFUSAL.test(reason), cause: error });
  }

  function own(object, key) {
    return Object.prototype.hasOwnProperty.call(object, key);
  }

  function finite(value) {
    return typeof value === 'number' && Number.isFinite(value);
  }

  function validateArguments(raw = {}) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      fail('INVALID_SCREENSHOT_ARGUMENTS', 'Screenshot arguments must be an object.');
    }

    const params = { ...raw };
    params.mode = params.mode === undefined ? 'viewport' : params.mode;
    params.coordinate_space = params.coordinate_space === undefined ? 'viewport' : params.coordinate_space;
    params.wait_ms = params.wait_ms === undefined ? 250 : params.wait_ms;
    if (own(params, 'include_fsb_overlays') && typeof params.include_fsb_overlays !== 'boolean') {
      fail('INVALID_SCREENSHOT_ARGUMENTS', 'include_fsb_overlays must be a boolean.');
    }
    params.include_fsb_overlays = params.include_fsb_overlays === true;

    if (!VALID_MODES.has(params.mode)) {
      fail('INVALID_SCREENSHOT_ARGUMENTS', 'mode must be viewport, full_page, region, or element.');
    }
    if (!finite(params.wait_ms) || params.wait_ms < 0 || params.wait_ms > 5000) {
      fail('INVALID_SCREENSHOT_ARGUMENTS', 'wait_ms must be a finite number from 0 through 5000.');
    }

    const hasDimensions = own(params, 'viewport_width') || own(params, 'viewport_height');
    if (hasDimensions && params.device_mode === undefined) params.device_mode = 'desktop';
    params.device_mode = params.device_mode === undefined ? 'current' : params.device_mode;
    if (!VALID_DEVICE_MODES.has(params.device_mode)) {
      fail('INVALID_SCREENSHOT_ARGUMENTS', 'device_mode must be current, desktop, or mobile.');
    }

    const emulating = params.device_mode !== 'current';
    if (emulating) {
      if (!finite(params.viewport_width) || !finite(params.viewport_height)
          || params.viewport_width <= 0 || params.viewport_height <= 0) {
        fail('INVALID_SCREENSHOT_ARGUMENTS', 'desktop and mobile device modes require positive viewport_width and viewport_height values.');
      }
      if (!Number.isInteger(params.viewport_width) || !Number.isInteger(params.viewport_height)) {
        fail('INVALID_SCREENSHOT_ARGUMENTS', 'viewport dimensions must be integer CSS pixels.');
      }
    } else if (hasDimensions || own(params, 'device_scale_factor')) {
      fail('INVALID_SCREENSHOT_ARGUMENTS', 'Viewport dimensions and device_scale_factor require desktop or mobile emulation.');
    }

    if (own(params, 'device_scale_factor')) {
      if (!finite(params.device_scale_factor) || params.device_scale_factor < 1 || params.device_scale_factor > 4) {
        fail('INVALID_SCREENSHOT_ARGUMENTS', 'device_scale_factor must be a finite number from 1 through 4.');
      }
    } else if (emulating) {
      params.device_scale_factor = 1;
    }
    if (emulating) {
      assertSize(
        Math.ceil(params.viewport_width * params.device_scale_factor),
        Math.ceil(params.viewport_height * params.device_scale_factor)
      );
    }

    params.orientation = params.orientation === undefined ? 'auto' : params.orientation;
    if (!VALID_ORIENTATIONS.has(params.orientation)) {
      fail('INVALID_SCREENSHOT_ARGUMENTS', 'orientation must be auto, portrait, or landscape.');
    }
    if (params.device_mode !== 'mobile' && own(raw, 'orientation')) {
      fail('INVALID_SCREENSHOT_ARGUMENTS', 'orientation is supported only in mobile device mode.');
    }

    const regionFields = ['x', 'y', 'width', 'height'];
    const hasRegionField = regionFields.some((field) => own(params, field));
    if (params.mode === 'region') {
      if (!VALID_COORDINATE_SPACES.has(params.coordinate_space)) {
        fail('INVALID_SCREENSHOT_ARGUMENTS', 'coordinate_space must be viewport or page.');
      }
      for (const field of regionFields) {
        if (!finite(params[field])) {
          fail('INVALID_SCREENSHOT_ARGUMENTS', `Region ${field} must be a finite number.`);
        }
      }
      if (params.x < 0 || params.y < 0 || params.width <= 0 || params.height <= 0) {
        fail('INVALID_SCREENSHOT_ARGUMENTS', 'Region coordinates must be non-negative and dimensions must be positive.');
      }
    } else if (hasRegionField || own(raw, 'coordinate_space')) {
      fail('INVALID_SCREENSHOT_ARGUMENTS', 'Region coordinates and coordinate_space are valid only when mode is region.');
    }

    if (params.mode === 'element') {
      if (typeof params.selector !== 'string' || !params.selector.trim()) {
        fail('INVALID_SCREENSHOT_ARGUMENTS', 'Element mode requires a CSS selector or FSB element ref.');
      }
      params.selector = params.selector.trim();
    } else if (own(params, 'selector')) {
      fail('INVALID_SCREENSHOT_ARGUMENTS', 'selector is valid only when mode is element.');
    }

    if (own(params, 'tab_id') && (!Number.isInteger(params.tab_id) || params.tab_id <= 0)) {
      fail('INVALID_SCREENSHOT_ARGUMENTS', 'tab_id must be a positive integer.');
    }

    return params;
  }

  // Throws for a script the page did not run. Chrome rejects the call for one;
  // Safari answers it, with the reason beside an empty result.
  function scriptResult(results) {
    const first = Array.isArray(results) ? results[0] : null;
    if (first && typeof first.error === 'string' && first.error) throw new Error(first.error);
    return first ? first.result : undefined;
  }

  async function executeScript(scripting, tabId, func, args = []) {
    return scriptResult(await scripting.executeScript({ target: { tabId }, func, args }));
  }

  function overlayInstallScript(styleId) {
    const stateKey = '__fsbScreenshotOverlayStates';
    let states = globalThis[stateKey];
    if (!(states instanceof Map)) {
      states = new Map();
      Object.defineProperty(globalThis, stateKey, {
        value: states,
        configurable: true,
        enumerable: false,
        writable: false
      });
    }

    let state = states.get(styleId);
    if (!state) {
      const priorStyle = document.getElementById(styleId);
      if (priorStyle) priorStyle.remove();
      const style = document.createElement('style');
      style.id = styleId;
      style.textContent = '[data-fsb-overlay]{display:none!important;visibility:hidden!important;opacity:0!important}';
      (document.head || document.documentElement).appendChild(style);
      state = { style, entries: new Map(), observer: null, apply: null };
      states.set(styleId, state);

      state.apply = (element) => {
        if (!element || element.nodeType !== 1) return;
        const candidates = [];
        if (element.matches && element.matches('[data-fsb-overlay]')) candidates.push(element);
        if (element.querySelectorAll) candidates.push(...element.querySelectorAll('[data-fsb-overlay]'));
        for (const overlay of candidates) {
          if (!state.entries.has(overlay)) {
            const prior = {};
            for (const property of ['display', 'visibility', 'opacity']) {
              prior[property] = {
                value: overlay.style.getPropertyValue(property),
                priority: overlay.style.getPropertyPriority(property)
              };
            }
            state.entries.set(overlay, prior);
          }
          overlay.style.setProperty('display', 'none', 'important');
          overlay.style.setProperty('visibility', 'hidden', 'important');
          overlay.style.setProperty('opacity', '0', 'important');
        }
      };
      state.apply(document.documentElement);
      state.observer = new MutationObserver((records) => {
        for (const record of records) {
          for (const node of record.addedNodes) state.apply(node);
        }
      });
      state.observer.observe(document.documentElement, { childList: true, subtree: true });
    } else if (typeof state.apply === 'function') {
      state.apply(document.documentElement);
    }
    return state.entries.size;
  }

  function overlayRemoveScript(styleId) {
    const stateKey = '__fsbScreenshotOverlayStates';
    const states = globalThis[stateKey];
    const state = states instanceof Map ? states.get(styleId) : null;
    if (state) {
      if (state.observer) state.observer.disconnect();
      for (const [overlay, prior] of state.entries) {
        for (const property of ['display', 'visibility', 'opacity']) {
          const original = prior[property];
          if (original && original.value) {
            overlay.style.setProperty(property, original.value, original.priority || '');
          } else {
            overlay.style.removeProperty(property);
          }
        }
      }
      if (state.style) state.style.remove();
      states.delete(styleId);
      if (states.size === 0) {
        try { delete globalThis[stateKey]; } catch (_error) { /* non-critical */ }
      }
    } else {
      const style = document.getElementById(styleId);
      if (style) style.remove();
    }
    return true;
  }

  // With `adaptive` (the caller named no wait_ms and asked for it) the wait
  // after the two frames ends as soon as the page has come to rest: nothing
  // under the document changed or scrolled for 60 ms, no image that will show
  // is still loading, and no animation is on its way to an end. waitMs is then
  // the longest it lasts. Timers only: a hidden page gets no frames.
  async function settleScript(waitMs, adaptive) {
    if (document.fonts && document.fonts.ready) {
      await Promise.race([
        document.fonts.ready.catch(() => undefined),
        new Promise((resolve) => setTimeout(resolve, 1500))
      ]);
    }
    // A hidden page gets no animation frames, so a timer stands in for them.
    await new Promise((resolve) => {
      let settled = false;
      const done = () => { if (!settled) { settled = true; resolve(); } };
      requestAnimationFrame(() => requestAnimationFrame(done));
      setTimeout(done, document.visibilityState === 'hidden' ? 50 : 500);
    });
    if (waitMs > 0 && adaptive === true) {
      await new Promise((resolve) => {
        const quietMs = 60;
        let observer = null;
        let quietTimer = null;
        let capTimer = null;
        let ended = false;
        const end = () => {
          if (ended) return;
          ended = true;
          clearTimeout(quietTimer);
          clearTimeout(capTimer);
          try { if (observer) observer.disconnect(); } catch (_) { /* idempotent */ }
          document.removeEventListener('scroll', rest, true);
          resolve();
        };
        const imageLoading = () => {
          const images = document.images || [];
          const width = window.innerWidth || 0;
          const height = window.innerHeight || 0;
          for (let i = 0; i < images.length; i++) {
            const image = images[i];
            if (image.complete || !(image.currentSrc || image.src)) continue;
            // A lazy image off screen does not load until it is scrolled to.
            if (image.loading !== 'lazy') return true;
            const rect = image.getBoundingClientRect();
            if (rect.bottom > 0 && rect.top < height && rect.right > 0 && rect.left < width) return true;
          }
          return false;
        };
        const animating = () => {
          try {
            return document.getAnimations().some((animation) => {
              if (animation.playState !== 'running' || !animation.effect) return false;
              const endTime = animation.effect.getComputedTiming().endTime;
              return typeof endTime === 'number' && Number.isFinite(endTime);
            });
          } catch (_) { return false; }
        };
        const rest = () => {
          clearTimeout(quietTimer);
          quietTimer = setTimeout(() => {
            if (imageLoading() || animating()) rest();
            else end();
          }, quietMs);
        };
        try {
          observer = new MutationObserver(rest);
          observer.observe(document.documentElement, { subtree: true, childList: true, attributes: true, characterData: true });
        } catch (_) { observer = null; }
        document.addEventListener('scroll', rest, { capture: true, passive: true });
        capTimer = setTimeout(end, waitMs);
        rest();
      });
    } else if (waitMs > 0) await new Promise((resolve) => setTimeout(resolve, waitMs));
    return true;
  }

  function elementRectScript(selector) {
    // chrome.dom reaches closed shadow roots; without it only open ones are visible.
    function shadowOf(node) {
      try {
        const root = globalThis.chrome?.dom?.openOrClosedShadowRoot?.(node);
        if (root) return root;
      } catch (_error) { /* chrome.dom accepts HTML elements only */ }
      return node.shadowRoot || null;
    }

    function deepQuery(rootNode, query) {
      let match = null;
      try { match = rootNode.querySelector(query); } catch (_error) { return null; }
      if (match) return match;
      const all = rootNode.querySelectorAll('*');
      for (const node of all) {
        const shadowRoot = shadowOf(node);
        if (!shadowRoot) continue;
        const nested = deepQuery(shadowRoot, query);
        if (nested) return nested;
      }
      return null;
    }

    let element = null;
    try {
      if (globalThis.FSB && typeof globalThis.FSB.resolveRef === 'function') {
        element = globalThis.FSB.resolveRef(selector);
      }
    } catch (_error) { /* fall through */ }
    if (!element) {
      try {
        if (globalThis.FSB && typeof globalThis.FSB.querySelectorWithShadow === 'function') {
          element = globalThis.FSB.querySelectorWithShadow(selector);
        }
      } catch (_error) { /* fall through */ }
    }
    if (!element) element = deepQuery(document, selector);
    if (!element || !element.isConnected) return null;
    const rect = element.getBoundingClientRect();
    return {
      x: rect.left + globalThis.scrollX,
      y: rect.top + globalThis.scrollY,
      width: rect.width,
      height: rect.height
    };
  }

  function metricRect(metric, fallback = {}) {
    return {
      x: finite(metric && (metric.pageX ?? metric.x)) ? (metric.pageX ?? metric.x) : (fallback.x || 0),
      y: finite(metric && (metric.pageY ?? metric.y)) ? (metric.pageY ?? metric.y) : (fallback.y || 0),
      width: finite(metric && metric.clientWidth) ? metric.clientWidth
        : (finite(metric && metric.width) ? metric.width : fallback.width),
      height: finite(metric && metric.clientHeight) ? metric.clientHeight
        : (finite(metric && metric.height) ? metric.height : fallback.height)
    };
  }

  function within(inner, outer, epsilon = 0.01) {
    return inner.x >= outer.x - epsilon
      && inner.y >= outer.y - epsilon
      && inner.x + inner.width <= outer.x + outer.width + epsilon
      && inner.y + inner.height <= outer.y + outer.height + epsilon;
  }

  function selectCaptureRect(params, metrics, elementRect) {
    const viewport = metricRect(metrics.cssVisualViewport || metrics.visualViewport,
      metricRect(metrics.cssLayoutViewport || metrics.layoutViewport, { x: 0, y: 0, width: 0, height: 0 }));
    const content = metricRect(metrics.cssContentSize || metrics.contentSize, {
      x: 0,
      y: 0,
      width: viewport.x + viewport.width,
      height: viewport.y + viewport.height
    });
    content.x = 0;
    content.y = 0;

    if (![viewport.width, viewport.height, content.width, content.height].every(finite)) {
      fail('SCREENSHOT_CAPTURE_FAILED', 'Chromium returned incomplete page layout metrics.');
    }

    let rect;
    let bounds;
    if (params.mode === 'viewport') {
      rect = viewport;
      bounds = content;
    } else if (params.mode === 'full_page') {
      rect = content;
      bounds = content;
    } else if (params.mode === 'element') {
      if (!elementRect) fail('SCREENSHOT_TARGET_NOT_FOUND', `No element matched ${params.selector}.`);
      rect = elementRect;
      bounds = content;
    } else {
      bounds = params.coordinate_space === 'viewport' ? viewport : content;
      rect = {
        x: params.x + (params.coordinate_space === 'viewport' ? viewport.x : 0),
        y: params.y + (params.coordinate_space === 'viewport' ? viewport.y : 0),
        width: params.width,
        height: params.height
      };
    }

    if (!finite(rect.x) || !finite(rect.y) || !finite(rect.width) || !finite(rect.height)
        || rect.x < 0 || rect.y < 0 || rect.width <= 0 || rect.height <= 0) {
      const code = params.mode === 'element' ? 'SCREENSHOT_TARGET_NOT_FOUND' : 'SCREENSHOT_REGION_OUT_OF_BOUNDS';
      fail(code, 'The selected screenshot rectangle has no capturable area.');
    }
    // The viewport is what the page shows, so it can always be captured. At a 2x display
    // scale Chromium scrolls in half CSS pixels and can report an offset half a pixel
    // past the rounded content size, which the strict comparison would refuse.
    if (!within(rect, bounds, params.mode === 'viewport' ? 1 : 0.01)) {
      fail('SCREENSHOT_REGION_OUT_OF_BOUNDS', 'The selected screenshot rectangle is outside the requested viewport or page.');
    }
    return rect;
  }

  function assertSize(width, height, byteLength) {
    if (!finite(width) || !finite(height) || width <= 0 || height <= 0
        || width > MAX_EDGE || height > MAX_EDGE || width * height > MAX_PIXELS
        || (finite(byteLength) && byteLength > MAX_BYTES)) {
      fail('SCREENSHOT_TOO_LARGE', `Screenshot exceeds the ${MAX_EDGE}px edge, ${MAX_PIXELS} pixel, or 25 MiB limit.`);
    }
  }

  function decodeBase64(data) {
    if (typeof data !== 'string' || !data || !/^[A-Za-z0-9+/]*={0,2}$/.test(data) || data.length % 4 !== 0) {
      fail('SCREENSHOT_CAPTURE_FAILED', 'Chromium returned invalid screenshot data.');
    }
    if (typeof Buffer !== 'undefined') return new Uint8Array(Buffer.from(data, 'base64'));
    const binary = atob(data);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
    return bytes;
  }

  function pngDimensions(bytes) {
    const signature = [137, 80, 78, 71, 13, 10, 26, 10];
    if (bytes.length < 24 || !signature.every((value, index) => bytes[index] === value)) {
      fail('SCREENSHOT_CAPTURE_FAILED', 'Chromium did not return a valid PNG image.');
    }
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    return { width: view.getUint32(16), height: view.getUint32(20) };
  }

  async function sha256(bytes, cryptoApi) {
    const subtle = cryptoApi && cryptoApi.subtle;
    if (!subtle || typeof subtle.digest !== 'function') {
      fail('SCREENSHOT_CAPTURE_FAILED', 'SHA-256 support is unavailable.');
    }
    const digest = new Uint8Array(await subtle.digest('SHA-256', bytes));
    return Array.from(digest, (value) => value.toString(16).padStart(2, '0')).join('');
  }

  function captureId(cryptoApi) {
    if (cryptoApi && typeof cryptoApi.randomUUID === 'function') return cryptoApi.randomUUID();
    return `capture-${Date.now()}-${Math.random().toString(16).slice(2)}`;
  }

  function isDebuggerContention(error) {
    const message = error && error.message ? error.message : String(error || '');
    return /another debugger|already attached|debugger is busy|target is being debugged/i.test(message);
  }

  function errorResult(error) {
    const message = error && error.message ? error.message : String(error);
    const typed = error instanceof ScreenshotError
      ? error
      : new ScreenshotError('SCREENSHOT_CAPTURE_FAILED', message, { retryable: PASSING_REFUSAL.test(message), cause: error });
    return {
      success: false,
      error: typed.message,
      code: typed.code,
      retryable: typed.retryable === true
    };
  }

  // ---- Safari: tabs.captureVisibleTab --------------------------------------
  // No chrome.debugger means no Page.captureScreenshot, no layout metrics, no
  // device emulation and nothing beyond the viewport. captureVisibleTab returns
  // what is on screen in a window's active tab, so viewport is that image and
  // region and element are cut out of it. Anything that needs more than the
  // visible viewport, or a tab that is not the one on screen, gets a typed
  // error rather than a picture of something else. The codes are the ones the
  // MCP server already maps (mcp/src/tools/screenshots.ts).

  function viewportScript() {
    const doc = document.documentElement;
    return {
      x: globalThis.scrollX,
      y: globalThis.scrollY,
      width: globalThis.innerWidth,
      height: globalThis.innerHeight,
      contentWidth: Math.max(doc ? doc.scrollWidth : 0, globalThis.innerWidth),
      contentHeight: Math.max(doc ? doc.scrollHeight : 0, globalThis.innerHeight)
    };
  }

  function pngDataUrlBase64(dataUrl) {
    const match = typeof dataUrl === 'string' && /^data:image\/png;base64,(.+)$/.exec(dataUrl);
    if (!match) fail('SCREENSHOT_CAPTURE_FAILED', 'tabs.captureVisibleTab did not return a PNG data URL.');
    return match[1];
  }

  function encodeBase64(bytes) {
    if (typeof Buffer !== 'undefined') return Buffer.from(bytes).toString('base64');
    let binary = '';
    for (let i = 0; i < bytes.length; i += 0x8000) {
      binary += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    }
    return btoa(binary);
  }

  async function cropPng(bytes, crop, imaging) {
    if (!imaging || typeof imaging.createImageBitmap !== 'function' || typeof imaging.OffscreenCanvas !== 'function') {
      fail('SCREENSHOT_CAPTURE_FAILED', 'Cropping needs OffscreenCanvas and createImageBitmap.');
    }
    const bitmap = await imaging.createImageBitmap(new imaging.Blob([bytes], { type: PNG_MIME_TYPE }));
    try {
      const canvas = new imaging.OffscreenCanvas(crop.width, crop.height);
      canvas.getContext('2d').drawImage(bitmap, crop.x, crop.y, crop.width, crop.height, 0, 0, crop.width, crop.height);
      const blob = await canvas.convertToBlob({ type: PNG_MIME_TYPE });
      return new Uint8Array(await blob.arrayBuffer());
    } finally {
      if (bitmap && typeof bitmap.close === 'function') bitmap.close();
    }
  }

  // Rejects with late() once work has not settled in ms. The work is left
  // running: nothing here can cancel a page script or a browser call.
  function limited(work, ms, late) {
    let timer = null;
    const expiry = new Promise((_, reject) => { timer = setTimeout(() => reject(late()), ms); });
    return Promise.race([work, expiry]).finally(() => clearTimeout(timer));
  }

  function reasonOf(error) {
    return error && error.message ? error.message : String(error);
  }

  // FSB's own overlays are hidden for the picture. A page that will not run
  // the script (a browser error page, a page in mid-navigation) is captured
  // all the same: this then resolves false, and the result says so in a
  // warning. Only the capture deadline rejects.
  async function hideOverlays(scripting, tabId, styleId, bounded) {
    try {
      await bounded(executeScript(scripting, tabId, overlayInstallScript, [styleId]));
      return true;
    } catch (error) {
      if (error instanceof ScreenshotError) throw error;
      return false;
    }
  }

  function overlaysNotHidden() {
    return {
      code: 'SCREENSHOT_OVERLAYS_NOT_HIDDEN',
      message: 'The page would not run the script that hides FSB overlays; they may show in the picture.'
    };
  }

  // No picture after SECRET_CAPTURE_ATTEMPTS tries because the tab showed a
  // new page at every one of them.
  function failTabKeptMoving() {
    fail('SCREENSHOT_CAPTURE_FAILED',
      'The tab kept moving to another page while the picture was taken, so FSB could not check the picture for the values it filled and returned no screenshot.',
      { retryable: true });
  }

  // browser: { webNavigation, tabs }, asked which document the tab shows.
  function captureMask(secrets, targetTabId, scripting, bounded, browser) {
    const canMask = !!secrets && typeof secrets.maskForCapture === 'function';
    let maskToken = null;
    // The document the tab showed when the latest mask pass began.
    let maskedDocument = null;
    // The tab is watched only while FSB keeps a value it filled: with none
    // kept, a capture makes no call and hears no event for this.
    const guarding = () => canMask && typeof secrets.hasAny === 'function' && secrets.hasAny();
    // Pages the tab's top frame committed since the capture began to watch,
    // and how many it had committed when the latest mask pass began. A step
    // in history can bring back the very document the tab showed before
    // (Chrome keeps it whole, under the same id), so the tab can show another
    // page for a moment and the document's name alone not tell.
    let commits = 0;
    let maskedCommits = 0;
    let commitEvent = null;
    const countCommit = (details) => {
      if (details && details.tabId === targetTabId && details.frameId === 0) commits += 1;
    };
    const watchCommits = () => {
      if (commitEvent || !guarding()) return;
      const event = browser && browser.webNavigation && browser.webNavigation.onCommitted;
      if (!event || typeof event.addListener !== 'function') return;
      try {
        event.addListener(countCommit);
        commitEvent = event;
      } catch (_) { /* the document's name still tells of most moves */ }
    };
    const stopWatchingCommits = () => {
      if (!commitEvent) return;
      try { commitEvent.removeListener(countCommit); } catch (_) { /* nothing to take off */ }
      commitEvent = null;
    };
    // The document in the tab's top frame, by the browser's own id for it, or
    // by its URL where the browser gives none; null when the browser cannot
    // tell. Answered by the browser, not the page.
    const shownDocument = async () => {
      if (!guarding()) return null;
      try {
        const nav = browser && browser.webNavigation;
        const frame = nav && typeof nav.getFrame === 'function'
          ? await bounded(nav.getFrame({ tabId: targetTabId, frameId: 0 }))
          : null;
        if (frame && (frame.documentId || frame.url)) return frame.documentId || frame.url;
        const tabs = browser && browser.tabs;
        const tab = tabs && typeof tabs.get === 'function' ? await bounded(tabs.get(targetTabId)) : null;
        return (tab && tab.url) || null;
      } catch (error) {
        if (error instanceof ScreenshotError) throw error;
        return null;
      }
    };
    // Every field holding a value FSB filled is drawn as dots, here and
    // again just before the capture, and until the capture is done the
    // page call dots a field the page puts in or restyles as it appears.
    // After the picture the page is checked again; a field holding one
    // without dots means the picture is taken again. Each field is put
    // back exactly as it was once the capture is done. A page that
    // cannot be reached for this gets no screenshot.
    const maskFilledValues = async () => {
      if (!canMask) return;
      try {
        const token = await bounded(secrets.maskForCapture(targetTabId, scripting, maskToken));
        if (token) maskToken = token;
      } catch (error) {
        if (error instanceof ScreenshotError) throw error;
        // The browser's error page for a site FSB filled a value on runs no
        // script, and a second try would find it no different. Any other
        // refusal ("Frame with ID 0 was removed" while the tab changes page)
        // passes, so it stays retryable.
        const reason = reasonOf(error);
        if (/\bshowing error page\b/i.test(reason)) {
          fail('SCREENSHOT_CAPTURE_FAILED',
            'This page runs no script, so FSB cannot hide the values it filled on this site and took no screenshot. '
            + `Trying again changes nothing while the tab shows this page. Reason: ${reason}`,
            { cause: error });
        }
        fail('SCREENSHOT_CAPTURE_FAILED', 'FSB could not hide the values it filled on this page, so it took no screenshot.',
          { retryable: true, cause: error });
      }
    };
    // After a picture: whether it may show a value FSB filled, so that it is
    // dropped and taken again. 'shown' when the page the tab shows now held
    // one without dots, or has one to hide where nothing was hidden before
    // the picture (the tab landed on that page meanwhile). 'moved' when the
    // tab's top document is not the one the latest mask pass began on, or
    // the tab committed a page since then: the picture may be of a page that
    // was never looked at. false when the picture is of a page that was
    // dotted before it and checked after it. The commits are counted last:
    // the browser tells of a commit before it answers a call with the page
    // that commit brought.
    const filledValuesSlipped = async () => {
      if (!canMask) return false;
      if (!maskToken) {
        await maskFilledValues();
        if (maskToken) return 'shown';
      } else if (typeof secrets.recheckAfterCapture === 'function') {
        try {
          if ((await bounded(secrets.recheckAfterCapture(targetTabId, maskToken, scripting))) > 0) return 'shown';
        } catch (error) {
          if (error instanceof ScreenshotError) throw error;
          fail('SCREENSHOT_CAPTURE_FAILED', 'FSB could not check that the values it filled stayed hidden, so it returned no screenshot.',
            { retryable: true, cause: error });
        }
      }
      const shown = await shownDocument();
      return shown === maskedDocument && commits === maskedCommits ? false : 'moved';
    };
    return {
      async apply() {
        watchCommits();
        maskedCommits = commits;
        maskedDocument = await shownDocument();
        await maskFilledValues();
      },
      slipped: filledValuesSlipped,
      restore() {
        stopWatchingCommits();
        if (!maskToken) return Promise.resolve();
        return secrets.unmaskAfterCapture(targetTabId, maskToken, scripting).catch(() => {});
      }
    };
  }

  async function captureVisibleTabFrame(params, targetTabId, deps) {
    const { tabs, scripting, cryptoApi, imaging, startedAt, secrets } = deps;
    const warnings = [{
      code: 'SCREENSHOT_VISIBLE_VIEWPORT_ONLY',
      message: 'Captured with tabs.captureVisibleTab: without chrome.debugger only the visible viewport of the active tab can be captured.'
    }];
    const limitOf = (value, fallback) => (finite(value) && value > 0 ? value : fallback);
    const settleMs = limitOf(deps.settleMs, VISIBLE_TAB_SETTLE_MS);
    const captureMs = limitOf(deps.captureMs, VISIBLE_TAB_CAPTURE_MS);
    let overlayStyleId = null;
    // One deadline for every step that waits on the page, as on the CDP path:
    // a hung page becomes a typed error instead of the caller's own timeout.
    let expiredError = null;
    let deadlineTimer = null;
    const expiry = new Promise((_, reject) => {
      deadlineTimer = setTimeout(() => {
        expiredError = new ScreenshotError('PAGE_UNRESPONSIVE',
          'The page did not respond before the capture deadline. Navigate or close the tab to recover it.');
        reject(expiredError);
      }, limitOf(deps.deadlineMs, CAPTURE_DEADLINE_MS));
    });
    expiry.catch(() => {});
    const bounded = (work) => Promise.race([work, expiry]);
    const mask = captureMask(secrets, targetTabId, scripting, bounded, { webNavigation: deps.webNavigation, tabs });
    try {
      if (params.mode === 'full_page') {
        fail('INVALID_SCREENSHOT_ARGUMENTS', 'full_page needs chrome.debugger, which this browser does not provide. Use viewport, region or element for what is on screen.');
      }
      if (params.device_mode !== 'current') {
        fail('INVALID_SCREENSHOT_ARGUMENTS', 'Device emulation needs chrome.debugger, which this browser does not provide.');
      }
      if (!tabs || typeof tabs.get !== 'function' || typeof tabs.captureVisibleTab !== 'function' || !scripting) {
        fail('SCREENSHOT_CAPTURE_FAILED', 'tabs.captureVisibleTab is unavailable.');
      }

      const tab = await bounded(tabs.get(targetTabId));
      if (!tab || tab.active !== true) {
        fail('SCREENSHOT_CAPTURE_FAILED',
          'Only the tab on screen can be captured here. Use switch_tab with active:true, then retry.', { retryable: true });
      }

      if (!params.include_fsb_overlays) {
        overlayStyleId = `fsb-screenshot-hide-${captureId(cryptoApi)}`;
        await hideOverlays(scripting, targetTabId, overlayStyleId, bounded);
      }
      try {
        // The settle wait ends on the page's next painted frame. A window that
        // is not painting never has one, so this wait is cut short on its own.
        await bounded(limited(executeScript(scripting, targetTabId, settleScript, [params.wait_ms]),
          settleMs + params.wait_ms, () => new Error('The page painted no frame')));
      } catch (error) {
        if (error === expiredError) throw error;
        warnings.push({ code: 'SCREENSHOT_SETTLE_INCOMPLETE', message: 'The page settle wait did not complete; the live frame was captured.' });
      }

      let overlaysShown = false;
      let view = null;
      let rect = null;
      // What a picture needs just before it: FSB's overlays hidden and the page
      // measured. Done again before a picture that is taken again, because the
      // tab may show another page by then.
      const prepare = async () => {
        // Hidden again right before the picture. This try decides the warning.
        overlaysShown = !!overlayStyleId && !(await hideOverlays(scripting, targetTabId, overlayStyleId, bounded));

        // Every mode needs the viewport here: it gives the picture its scale.
        try {
          view = await bounded(executeScript(scripting, targetTabId, viewportScript, []));
        } catch (error) {
          if (error === expiredError) throw error;
          failNotScriptable(VIEWPORT_REFUSED, error);
        }
        if (!view || ![view.x, view.y, view.width, view.height].every(finite) || view.width <= 0 || view.height <= 0) {
          fail('SCREENSHOT_CAPTURE_FAILED', 'Could not read the page viewport.');
        }
        let elementRect = null;
        if (params.mode === 'element') {
          try {
            elementRect = await bounded(executeScript(scripting, targetTabId, elementRectScript, [params.selector]));
          } catch (error) {
            if (error === expiredError) throw error;
            failNotScriptable(LOOKUP_REFUSED, error);
          }
        }
        const visible = { x: view.x, y: view.y, width: view.width, height: view.height };
        rect = selectCaptureRect(params, {
          cssVisualViewport: { pageX: view.x, pageY: view.y, clientWidth: view.width, clientHeight: view.height },
          cssContentSize: { width: view.contentWidth, height: view.contentHeight }
        }, elementRect);
        if (!within(rect, visible)) {
          fail('SCREENSHOT_REGION_OUT_OF_BOUNDS', 'Only what is on screen can be captured here. Scroll the target into view, then retry.');
        }
      };
      await prepare();

      const checkActive = async () => {
        const current = await bounded(tabs.get(targetTabId));
        if (!current || current.active !== true || current.windowId !== tab.windowId) {
          fail('SCREENSHOT_CAPTURE_FAILED',
            'The tab left the screen before it could be captured. Use switch_tab with active:true, then retry.', { retryable: true });
        }
      };
      let screenBase64;
      for (let attempt = 1; ; attempt++) {
        await mask.apply();
        await checkActive();
        screenBase64 = pngDataUrlBase64(await bounded(limited(
          Promise.resolve(tabs.captureVisibleTab(tab.windowId, { format: 'png' })), captureMs,
          () => new ScreenshotError('SCREENSHOT_CAPTURE_FAILED',
            'The browser returned no frame. Its window may be covered or minimized: bring it to the front, then retry.',
            { retryable: true }))));
        // captureVisibleTab chooses the active tab asynchronously.
        await checkActive();
        const slipped = await mask.slipped();
        if (!slipped) break;
        if (attempt >= SECRET_CAPTURE_ATTEMPTS) {
          if (slipped === 'moved') failTabKeptMoving();
          fail('SCREENSHOT_CAPTURE_FAILED', 'FSB could not keep filled values hidden during capture.', { retryable: true });
        }
        await prepare();
      }
      if (overlaysShown) warnings.push(overlaysNotHidden());
      let bytes = decodeBase64(screenBase64);
      const screen = pngDimensions(bytes);
      const scale = screen.width / view.width;
      let imageData = screenBase64;
      if (params.mode !== 'viewport') {
        const x = Math.max(0, Math.round((rect.x - view.x) * scale));
        const y = Math.max(0, Math.round((rect.y - view.y) * scale));
        const crop = {
          x,
          y,
          width: Math.max(1, Math.min(screen.width - x, Math.round(rect.width * scale))),
          height: Math.max(1, Math.min(screen.height - y, Math.round(rect.height * scale)))
        };
        bytes = await cropPng(bytes, crop, imaging);
        imageData = encodeBase64(bytes);
      }
      const output = pngDimensions(bytes);
      assertSize(output.width, output.height, bytes.byteLength);
      const hash = await sha256(bytes, cryptoApi);

      return {
        success: true,
        image_data: imageData,
        mime_type: PNG_MIME_TYPE,
        metadata: {
          capture_id: captureId(cryptoApi),
          source_url: (tab && tab.url) || '',
          timestamp: new Date().toISOString(),
          mode: params.mode,
          css_rect: { x: rect.x, y: rect.y, width: rect.width, height: rect.height },
          output_width: output.width,
          output_height: output.height,
          byte_length: bytes.byteLength,
          mime_type: PNG_MIME_TYPE,
          sha256: hash,
          effective_emulation: {
            device_mode: 'current',
            viewport_width: null,
            viewport_height: null,
            device_scale_factor: scale,
            orientation: null,
            touch: false
          },
          delivery_status: 'captured',
          duration_ms: Date.now() - startedAt,
          warnings
        }
      };
    } catch (error) {
      return errorResult(expiredError || error);
    } finally {
      const unmask = mask.restore();
      if (!expiredError) await bounded(unmask).catch(() => {});
      if (overlayStyleId) {
        // A hung page holds the restore until it answers again, so past the
        // deadline it runs on its own instead of holding this capture open.
        const restore = executeScript(scripting, targetTabId, overlayRemoveScript, [overlayStyleId]).catch(() => {});
        if (!expiredError) await bounded(restore).catch(() => {});
      }
      clearTimeout(deadlineTimer);
    }
  }

  async function capture(rawParams, tabId, options = {}) {
    let params;
    try {
      params = validateArguments(rawParams);
    } catch (error) {
      return errorResult(error);
    }

    // The default wait may end early on a page at rest; a wait the caller
    // named is waited out in full.
    const adaptiveSettle = options.adaptiveSettle === true
      && !(rawParams && typeof rawParams === 'object' && rawParams.wait_ms !== undefined);
    const chromeApi = options.chrome || root.chrome;
    const debuggerApi = options.debugger || (chromeApi && chromeApi.debugger);
    const sessions = options.sessions || ((!options.debugger && !options.chrome) ? root.FsbDebuggerSessions : null);
    const connectionApi = sessions || debuggerApi;
    const scripting = options.scripting || (chromeApi && chromeApi.scripting);
    const tabs = options.tabs || (chromeApi && chromeApi.tabs);
    const leaseApi = options.lease || root.FsbCdpLease;
    const releaseOwnedDebugger = options.releaseOwnedDebugger || root.FsbReleaseOwnedDebuggerForTab;
    const cryptoApi = options.crypto || root.crypto;
    const targetTabId = tabId || params.tab_id;
    // The record of the secret values FSB filled (vault/secret-registry.js):
    // fields holding one are drawn as dots for the capture only.
    const secrets = options.secrets || root.fsbSecretRegistry || null;
    const warnings = [];
    let lease = null;
    let attached = false;
    let metricsApplied = false;
    let touchApplied = false;
    let overlayStyleId = null;
    let expiry = null;
    let expiredError = null;
    let deadlineTimer = null;
    const bounded = (work) => (expiry ? Promise.race([work, expiry]) : work);
    const webNavigation = options.webNavigation || (chromeApi && chromeApi.webNavigation);
    const mask = captureMask(secrets, targetTabId, scripting, bounded, { webNavigation, tabs });
    const deadlineMs = finite(options.deadlineMs) && options.deadlineMs > 0
      ? options.deadlineMs
      : CAPTURE_DEADLINE_MS;
    const startedAt = Date.now();

    if (!Number.isInteger(targetTabId) || targetTabId <= 0) {
      return errorResult(new ScreenshotError('INVALID_SCREENSHOT_ARGUMENTS', 'A positive tab_id is required.'));
    }
    // A platform without CDP (Safari): FsbPlatform is undefined on Chrome and in
    // the Node harnesses, so they keep the debugger path below.
    const platform = own(options, 'platform') ? options.platform : root.FsbPlatform;
    if (platform && platform.caps && platform.caps.cdp === false) {
      return captureVisibleTabFrame(params, targetTabId, {
        tabs,
        scripting,
        webNavigation,
        cryptoApi,
        secrets,
        imaging: options.imaging || {
          Blob: root.Blob,
          createImageBitmap: typeof root.createImageBitmap === 'function' ? root.createImageBitmap.bind(root) : undefined,
          OffscreenCanvas: root.OffscreenCanvas
        },
        startedAt,
        deadlineMs: options.deadlineMs,
        settleMs: options.visibleTabSettleMs,
        captureMs: options.visibleTabCaptureMs
      });
    }
    if (!debuggerApi || !scripting || !tabs) {
      return errorResult(new ScreenshotError('SCREENSHOT_CAPTURE_FAILED', 'Required Chrome capture APIs are unavailable.'));
    }

    try {
      if (!options.skipLease) {
        if (!leaseApi || typeof leaseApi.acquire !== 'function') {
          fail('SCREENSHOT_CAPTURE_FAILED', 'The CDP lease coordinator is unavailable.');
        }
        try {
          // The wait for the lease has a limit and an error of its own. It is
          // another FSB operation that holds the tab then, not the page.
          lease = await leaseApi.acquire(targetTabId, { timeoutMs: options.leaseTimeoutMs ?? 10000 });
        } catch (error) {
          fail('SCREENSHOT_DEBUGGER_BUSY', error.message || 'The debugger is busy.', { retryable: true, cause: error });
        }
      }

      // One deadline for the attach and every step that waits on the page. A
      // capture that is stuck at any of them ends in a typed error while it
      // still owns the lease.
      expiry = new Promise((_, reject) => {
        deadlineTimer = setTimeout(() => {
          expiredError = new ScreenshotError('PAGE_UNRESPONSIVE',
            'The page did not respond before the capture deadline. Navigate or close the tab to recover it.');
          reject(expiredError);
        }, deadlineMs);
      });
      expiry.catch(() => {});

      if (!sessions && typeof releaseOwnedDebugger === 'function') {
        try {
          await bounded(releaseOwnedDebugger(targetTabId));
        } catch (error) {
          if (error === expiredError) throw error;
          warnings.push({
            code: 'SCREENSHOT_FSB_DEBUGGER_RELEASE_FAILED',
            message: 'Could not release an idle FSB debugger attachment before capture.'
          });
        }
      }

      let attaching = null;
      try {
        attaching = Promise.resolve(connectionApi.attach({ tabId: targetTabId }, '1.3'));
        await bounded(attaching);
        attached = true;
      } catch (error) {
        if (expiredError && error === expiredError) {
          // An attach that lands after the deadline gets the detach this
          // capture would have given it at its end.
          attaching.then(() => connectionApi.detach({ tabId: targetTabId })).catch(() => {});
          throw error;
        }
        if (isDebuggerContention(error)) {
          fail('SCREENSHOT_DEBUGGER_BUSY', 'Another debugger owns this tab. Close DevTools or retry later.', { retryable: true, cause: error });
        }
        if (error?.code === 'FOREIGN_EXTENSION_FRAME') fail(error.code, error.message, { retryable: true, cause: error });
        throw error;
      }

      // An agent's tab is captured under the visibility lease, with frames
      // running, so a background tab yields the same picture as a front one.
      await bounded(root.FsbVisibilityLease?.touch(targetTabId));

      const emulating = params.device_mode !== 'current';
      if (emulating) {
        const mobile = params.device_mode === 'mobile';
        const orientation = params.orientation === 'auto'
          ? (params.viewport_width > params.viewport_height ? 'landscape' : 'portrait')
          : params.orientation;
        const metricsParams = {
          width: params.viewport_width,
          height: params.viewport_height,
          deviceScaleFactor: params.device_scale_factor,
          mobile,
          screenWidth: params.viewport_width,
          screenHeight: params.viewport_height
        };
        if (mobile) {
          metricsParams.screenOrientation = orientation === 'landscape'
            ? { type: 'landscapePrimary', angle: 90 }
            : { type: 'portraitPrimary', angle: 0 };
        }
        await bounded(debuggerApi.sendCommand({ tabId: targetTabId }, 'Emulation.setDeviceMetricsOverride', metricsParams));
        metricsApplied = true;
        if (mobile) {
          await bounded(debuggerApi.sendCommand({ tabId: targetTabId }, 'Emulation.setTouchEmulationEnabled', {
            enabled: true,
            maxTouchPoints: 5
          }));
          touchApplied = true;
        }
      }

      // A tab with no live page (its renderer crashed) refuses a script at
      // once and then answers no CDP command, which would hold this capture to
      // its deadline, so that tab is answered now. Asked of the browser only
      // when a script was refused: a page that runs it costs no call for this.
      const failIfUnloaded = async () => {
        let tab = null;
        try {
          tab = await bounded(tabs.get(targetTabId));
        } catch (error) {
          if (error === expiredError) throw error;
        }
        if (tab && tab.status === 'unloaded') {
          fail('PAGE_UNRESPONSIVE', 'The tab has no page loaded: its page crashed or was unloaded. Navigate the tab or close it to recover it.');
        }
      };
      // Hides FSB's overlays; resolves whether the page ran the script.
      const hideOverlaysOfLivePage = async () => {
        if (await hideOverlays(scripting, targetTabId, overlayStyleId, bounded)) return true;
        await failIfUnloaded();
        return false;
      };

      if (!params.include_fsb_overlays) {
        overlayStyleId = `fsb-screenshot-hide-${captureId(cryptoApi)}`;
        await hideOverlaysOfLivePage();
      }

      await mask.apply();

      try {
        await bounded(executeScript(scripting, targetTabId, settleScript,
          adaptiveSettle ? [params.wait_ms, true] : [params.wait_ms]));
      } catch (error) {
        // An unsettled page still yields the live frame; a missed deadline ends the capture.
        if (error === expiredError) throw error;
        // With the overlays left in, this is the first script the page is sent.
        if (!overlayStyleId) await failIfUnloaded();
        warnings.push({ code: 'SCREENSHOT_SETTLE_INCOMPLETE', message: 'The page settle wait did not complete; the live frame was captured.' });
      }

      let overlaysShown = false;
      let scaleUnknown = false;
      let rect = null;
      let scaleFactor = 1;
      // What a picture needs just before it: FSB's overlays hidden, the filled
      // values dotted and the page measured. Done again before a picture that
      // is taken again, because the tab may show another page by then.
      const prepare = async () => {
        // Hidden again right before the picture. This try decides the warning.
        overlaysShown = !!overlayStyleId && !(await hideOverlaysOfLivePage());
        await mask.apply();

        const metrics = await bounded(debuggerApi.sendCommand({ tabId: targetTabId }, 'Page.getLayoutMetrics'));
        let elementRect = null;
        if (params.mode === 'element') {
          try {
            elementRect = await bounded(executeScript(scripting, targetTabId, elementRectScript, [params.selector]));
          } catch (error) {
            if (error === expiredError) throw error;
            failNotScriptable(LOOKUP_REFUSED, error);
          }
        }
        rect = selectCaptureRect(params, metrics || {}, elementRect);

        scaleFactor = params.device_mode === 'current' ? 1 : params.device_scale_factor;
        scaleUnknown = false;
        if (params.device_mode === 'current') {
          try {
            const evaluated = await bounded(debuggerApi.sendCommand({ tabId: targetTabId }, 'Runtime.evaluate', {
              expression: 'window.devicePixelRatio',
              returnByValue: true
            }));
            const measured = evaluated && evaluated.result && evaluated.result.value;
            if (finite(measured) && measured > 0) scaleFactor = measured;
          } catch (_error) {
            scaleUnknown = true;
          }
        }
        assertSize(Math.ceil(rect.width * scaleFactor), Math.ceil(rect.height * scaleFactor));
      };
      await prepare();

      let captured = null;
      // A hidden tab stalls every second capture of a page that is not
      // animating, so frames are kept coming for as long as the capture takes.
      const withFrames = root.FsbVisibilityLease?.withFrames || ((_tabId, work) => work());
      await withFrames(targetTabId, async () => {
        for (let attempt = 1; ; attempt += 1) {
          captured = await bounded(debuggerApi.sendCommand({ tabId: targetTabId }, 'Page.captureScreenshot', {
            format: 'png',
            fromSurface: true,
            captureBeyondViewport: params.mode !== 'viewport',
            clip: { x: rect.x, y: rect.y, width: rect.width, height: rect.height, scale: 1 }
          }));
          const slipped = await mask.slipped();
          if (!slipped) break;
          if (attempt >= SECRET_CAPTURE_ATTEMPTS) {
            if (slipped === 'moved') failTabKeptMoving();
            fail('SCREENSHOT_CAPTURE_FAILED', 'The page kept showing a value FSB filled in fields it could not hide in time, so FSB returned no screenshot.',
              { retryable: true });
          }
          await prepare();
        }
      });
      if (overlaysShown) warnings.push(overlaysNotHidden());
      if (scaleUnknown) {
        warnings.push({ code: 'SCREENSHOT_SCALE_FACTOR_UNKNOWN', message: 'Could not read devicePixelRatio; output limits were checked again after capture.' });
      }
      const imageData = captured && captured.data;
      const bytes = decodeBase64(imageData);
      const output = pngDimensions(bytes);
      assertSize(output.width, output.height, bytes.byteLength);
      const tab = await tabs.get(targetTabId);
      const hash = await sha256(bytes, cryptoApi);
      const effectiveOrientation = params.device_mode === 'mobile'
        ? (params.orientation === 'auto'
          ? (params.viewport_width > params.viewport_height ? 'landscape' : 'portrait')
          : params.orientation)
        : null;

      return {
        success: true,
        image_data: imageData,
        mime_type: PNG_MIME_TYPE,
        metadata: {
          capture_id: captureId(cryptoApi),
          source_url: (tab && tab.url) || '',
          timestamp: new Date().toISOString(),
          mode: params.mode,
          css_rect: { x: rect.x, y: rect.y, width: rect.width, height: rect.height },
          output_width: output.width,
          output_height: output.height,
          byte_length: bytes.byteLength,
          mime_type: PNG_MIME_TYPE,
          sha256: hash,
          effective_emulation: {
            device_mode: params.device_mode,
            viewport_width: params.device_mode === 'current' ? null : params.viewport_width,
            viewport_height: params.device_mode === 'current' ? null : params.viewport_height,
            device_scale_factor: params.device_mode === 'current' ? scaleFactor : params.device_scale_factor,
            orientation: effectiveOrientation,
            touch: params.device_mode === 'mobile'
          },
          delivery_status: 'captured',
          duration_ms: Date.now() - startedAt,
          warnings
        }
      };
    } catch (error) {
      return errorResult(expiredError || error);
    } finally {
      const unmask = mask.restore();
      if (!expiredError) await bounded(unmask).catch(() => {});
      if (overlayStyleId) {
        // A hung page holds the restore until it answers again, so past the
        // deadline it runs on its own instead of pinning the tab. It is asked
        // for even where no overlay was hidden: the script copes with that.
        const restore = executeScript(scripting, targetTabId, overlayRemoveScript, [overlayStyleId]).catch(() => {});
        if (!expiredError) await bounded(restore).catch(() => {});
      }
      clearTimeout(deadlineTimer);
      // Retained sessions survive capture timeouts so navigation can interrupt
      // the renderer. Queue their restores before releasing the lease; after
      // interruption they run before the next operation's page commands.
      if (touchApplied && (!expiredError || sessions)) {
        const restore = debuggerApi.sendCommand({ tabId: targetTabId }, 'Emulation.setTouchEmulationEnabled', { enabled: false }).catch(() => {});
        if (!expiredError) await restore;
      }
      if (metricsApplied && (!expiredError || sessions)) {
        const restore = debuggerApi.sendCommand({ tabId: targetTabId }, 'Emulation.clearDeviceMetricsOverride').catch(() => {});
        if (!expiredError) await restore;
      }
      if (attached) {
        try { await connectionApi.detach({ tabId: targetTabId }); } catch (_error) { /* best-effort */ }
      }
      if (lease) lease.release();
    }
  }

  const api = {
    capture,
    validateArguments,
    selectCaptureRect,
    assertSize,
    pngDimensions,
    errorResult,
    ScreenshotError,
    constants: { PNG_MIME_TYPE, MAX_EDGE, MAX_PIXELS, MAX_BYTES }
  };
  root.FsbScreenshotCapture = api;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = Object.assign({}, api, {
      _test: { overlayInstallScript, overlayRemoveScript, elementRectScript, viewportScript, settleScript }
    });
  }
})(typeof globalThis !== 'undefined' ? globalThis : self);
