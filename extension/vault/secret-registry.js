/**
 * The secret values FSB filled into each tab, as the service worker keeps
 * them: self.fsbSecretRegistry.
 *
 * Every fill that types a password, a one-time code, a card number, a
 * card security code or a card PIN into a tab notes those values here
 * (note, noteFillMessage): vault/vault-fill.js before each fill it sends
 * (MCP's fills, the typed sheet, autopilot's card tools), background.js
 * sendMessageWithRetry, for any fill message it delivers, and autopilot's
 * own sign-in (background.js fillCredentialsOnPageDirect). They live in
 * this worker's memory only, never in storage, a log or a reply, until
 * TTL_MS after the last note, the tab closes, or the vault is reset. The
 * worker is kept awake while it holds any, so they are not lost to an
 * idle stop meanwhile; a stop for any other reason (an update, Chrome
 * closing) forgets them.
 *
 * What FSB's tools return is scrubbed of them at the boundary (scrub), by
 * the value itself, whichever field or node holds it by then:
 *   - a string equal to a value, white space around it aside, reads as
 *     HIDDEN;
 *   - a value of MIN_INNER_LENGTH characters or more is replaced inside a
 *     longer string too, and so is a number of that many digits written
 *     with single spaces or hyphens between its digits
 *     ("4111 1111 1111 1111");
 *   - a shorter value (a security code, a short PIN) is hidden only where
 *     it is a whole string, so a price or a quantity holding its digits is
 *     left alone. A short value inside longer text is the limit, and so
 *     is any value a script changed before it was read (encoded, split
 *     across fields, cut short).
 * A short value counts on the tab it was filled on, a long one on every
 * tab; with no tab given (null), every value counts.
 *
 * Screenshots: just before a capture, every field on the tab whose value
 * the scrub would hide, in open and closed shadow roots and same-origin
 * frames too, is drawn as dots, and put back exactly as it was afterwards
 * (maskForCapture, unmaskAfterCapture, utils/screenshot-capture.js).
 * Nothing on the page stays changed. set_attribute may not change the
 * type, style or value attribute of such a field (attributeWriteRefusal:
 * vault_field_protected). The values reach only the tab's own top frame,
 * in the content scripts' world, for the length of that one call.
 */
(function initSecretRegistry(root) {
  'use strict';

  const HIDDEN = '[hidden]';
  const CIRCULAR = '[circular]';
  const TTL_MS = 30 * 60 * 1000;
  // Shorter values are never kept: one box of a split code holds a digit.
  const MIN_LENGTH = 3;
  // Values this long are found inside longer strings as well.
  const MIN_INNER_LENGTH = 6;
  // An API call this often keeps the worker from its idle stop while
  // values are held.
  const AWAKE_INTERVAL_MS = 20 * 1000;
  // Deeper than this, a part of a result reads as HIDDEN whole.
  const MAX_DEPTH = 400;
  // The params of each fill message that hold a secret.
  const FILL_SECRET_PARAMS = Object.freeze({
    fillCredentialFields: Object.freeze(['password', 'oneTimeCode']),
    fillPaymentFields: Object.freeze(['cardNumber', 'cvv', 'pin']),
  });
  // The attributes that decide whether a field shows its value.
  const GUARDED_ATTRIBUTES = /^(type|style|value)$/;
  const NO_TAB = 'none';

  // Screenshot pixels (base64, or a base64 data URL) hold no text; they
  // are passed over whole.
  function isImagePayload(text) {
    if (text.length < 1024) return false;
    if (text.slice(0, 11) === 'data:image/') return text.slice(0, 64).indexOf(';base64,') > 0;
    return /^[A-Za-z0-9+/]+={0,2}$/.test(text) && /[A-Za-z+/]/.test(text);
  }

  function spacedDigits(value) {
    return new RegExp(value.split('').join('[\\s-]?'), 'g');
  }

  function matcherOf(exactValues, innerValues) {
    const inner = innerValues.slice().sort((a, b) => b.length - a.length);
    return {
      exact: new Set(exactValues),
      inner,
      spaced: inner.filter((value) => /^\d+$/.test(value)).map(spacedDigits),
    };
  }

  function hideInside(text, matcher) {
    let out = text;
    for (let i = 0; i < matcher.inner.length; i += 1) {
      const value = matcher.inner[i];
      if (out.indexOf(value) >= 0) out = out.split(value).join(HIDDEN);
    }
    for (let i = 0; i < matcher.spaced.length; i += 1) {
      const pattern = matcher.spaced[i];
      pattern.lastIndex = 0;
      out = out.replace(pattern, HIDDEN);
    }
    return out;
  }

  function scrubText(text, matcher) {
    if (text.length < MIN_LENGTH || isImagePayload(text)) return text;
    if (matcher.exact.has(text) || matcher.exact.has(text.trim())) return HIDDEN;
    if (matcher.inner.length === 0) return text;
    // A value is not looked for across a HIDDEN already there, so a
    // result scrubbed twice reads the same.
    if (text.indexOf(HIDDEN) >= 0) {
      return text.split(HIDDEN).map((part) => hideInside(part, matcher)).join(HIDDEN);
    }
    return hideInside(text, matcher);
  }

  function isOpaqueObject(value) {
    return (typeof ArrayBuffer !== 'undefined' && (value instanceof ArrayBuffer || ArrayBuffer.isView(value)))
      || value instanceof Date || value instanceof RegExp;
  }

  // A copy of value with every string in it scrubbed, keys included; parts
  // with nothing to hide are the originals, and value itself when nothing
  // changed. A part met again is the same copy; a part that holds itself
  // (no JSON result does) reads as CIRCULAR where it comes round again.
  function scrubDeep(value, matcher, seen, depth) {
    if (typeof value === 'string') return scrubText(value, matcher);
    if (value === null || typeof value !== 'object' || isOpaqueObject(value)) return value;
    if (seen.has(value)) return seen.get(value);
    if (depth > MAX_DEPTH) return HIDDEN;
    seen.set(value, CIRCULAR);
    let copy = null;
    if (Array.isArray(value)) {
      for (let i = 0; i < value.length; i += 1) {
        const next = scrubDeep(value[i], matcher, seen, depth + 1);
        if (next !== value[i]) {
          if (!copy) copy = value.slice();
          copy[i] = next;
        }
      }
    } else {
      const keys = Object.keys(value);
      for (let i = 0; i < keys.length; i += 1) {
        const key = keys[i];
        const child = value[key];
        const next = scrubDeep(child, matcher, seen, depth + 1);
        const nextKey = scrubText(key, matcher);
        if (next === child && nextKey === key) continue;
        if (!copy) {
          copy = {};
          for (let j = 0; j < keys.length; j += 1) copy[keys[j]] = value[keys[j]];
        }
        if (nextKey !== key) delete copy[key];
        copy[nextKey] = next;
      }
    }
    seen.set(value, copy || value);
    return copy || value;
  }

  /**
   * Runs in a tab's top frame, in the content scripts' world (chrome.
   * scripting), so it holds nothing it does not get. operation:
   *   'mask'      draws every field whose value holds one of values as
   *               dots (-webkit-text-security: disc !important, inline),
   *               remembering the inline value and priority it had, under
   *               token; returns how many it drew;
   *   'unmask'    puts back what 'mask' changed under token, on every field
   *               that still wears those dots (a page that set its own
   *               meanwhile keeps them); returns how many;
   *   'protects'  whether the field selector names holds one of values.
   * A field holds a value as scrub would find it: the whole value, or a
   * long one inside it, digits apart from spaces and hyphens included.
   * Open and closed shadow roots and same-origin frames are searched too.
   */
  function secretFieldsInPage(operation, token, values, selector) {
    const STATE_KEY = '__fsbSecretCaptureMasks';
    const PROPERTY = '-webkit-text-security';
    const list = Array.isArray(values) ? values.filter((value) => typeof value === 'string' && value.length >= 3) : [];
    function holds(text) {
      if (typeof text !== 'string' || text.length < 3) return false;
      const trimmed = text.trim();
      let digits = null;
      for (let i = 0; i < list.length; i += 1) {
        const value = list[i];
        if (text === value || trimmed === value) return true;
        if (value.length < 6) continue;
        if (text.indexOf(value) >= 0) return true;
        if (/^\d+$/.test(value)) {
          if (digits === null) digits = text.replace(/[\s-]/g, '');
          if (digits.indexOf(value) >= 0) return true;
        }
      }
      return false;
    }
    function isField(node) {
      const tag = node && typeof node.tagName === 'string' ? node.tagName.toUpperCase() : '';
      return tag === 'INPUT' || tag === 'TEXTAREA';
    }
    function shadowOf(node) {
      try {
        const api = globalThis.chrome && globalThis.chrome.dom;
        const shadow = api && typeof api.openOrClosedShadowRoot === 'function' ? api.openOrClosedShadowRoot(node) : null;
        if (shadow) return shadow;
      } catch (_error) { /* chrome.dom takes HTML elements only */ }
      return node.shadowRoot || null;
    }
    function eachField(rootNode, visit, depth) {
      if (!rootNode || typeof rootNode.querySelectorAll !== 'function' || depth > 12) return;
      const all = rootNode.querySelectorAll('*');
      for (let i = 0; i < all.length; i += 1) {
        const node = all[i];
        if (isField(node)) visit(node);
        const shadow = shadowOf(node);
        if (shadow) eachField(shadow, visit, depth + 1);
        const tag = String(node.tagName || '').toUpperCase();
        if (tag === 'IFRAME' || tag === 'FRAME') {
          let inner = null;
          try { inner = node.contentDocument; } catch (_error) { inner = null; }
          if (inner) eachField(inner, visit, depth + 1);
        }
      }
    }
    function wearsMask(field) {
      try {
        return field.style.getPropertyValue(PROPERTY) === 'disc' && field.style.getPropertyPriority(PROPERTY) === 'important';
      } catch (_error) {
        return false;
      }
    }
    const states = globalThis[STATE_KEY] instanceof Map ? globalThis[STATE_KEY] : (globalThis[STATE_KEY] = new Map());
    function unmask(key) {
      const state = states.get(key);
      if (!state) return 0;
      states.delete(key);
      clearTimeout(state.timer);
      let restored = 0;
      state.entries.forEach((prior, field) => {
        if (!wearsMask(field)) return;
        try {
          if (prior.value) field.style.setProperty(PROPERTY, prior.value, prior.priority);
          else field.style.removeProperty(PROPERTY);
          restored += 1;
        } catch (_error) { /* the page froze the field's style */ }
      });
      return restored;
    }
    if (operation === 'unmask') return unmask(token);
    if (operation === 'protects') {
      let field = null;
      try {
        const fsb = globalThis.FSB;
        if (fsb && typeof fsb.querySelectorWithShadow === 'function') field = fsb.querySelectorWithShadow(selector);
        if (!field && typeof selector === 'string' && selector) field = document.querySelector(selector);
      } catch (_error) {
        field = null;
      }
      return !!field && isField(field) && holds(field.value);
    }
    if (operation !== 'mask' || list.length === 0) return 0;
    let state = states.get(token);
    if (!state) {
      // The dots come off on their own after 15 s, should the capture
      // never ask.
      state = { entries: new Map(), timer: setTimeout(() => unmask(token), 15000) };
      states.set(token, state);
    }
    eachField(document, (field) => {
      if (!holds(field.value) || !field.style || typeof field.style.setProperty !== 'function') return;
      if (!state.entries.has(field)) {
        state.entries.set(field, {
          value: field.style.getPropertyValue(PROPERTY),
          priority: field.style.getPropertyPriority(PROPERTY),
        });
      }
      try {
        field.style.setProperty(PROPERTY, 'disc', 'important');
      } catch (_error) { /* the page froze the field's style */ }
    }, 0);
    return state.entries.size;
  }

  // Chrome refuses scripts on its own pages and the Web Store; FSB never
  // filled anything there.
  function isRestrictedPageError(error) {
    return /cannot access|cannot be scripted|no tab with id/i.test(String((error && error.message) || error || ''));
  }

  function createSecretRegistry(options) {
    const opts = options || {};
    const ttlMs = Number.isFinite(opts.ttlMs) && opts.ttlMs > 0 ? opts.ttlMs : TTL_MS;
    const now = () => (typeof opts.now === 'function' ? opts.now() : Date.now());
    const setTimer = opts.setTimeout || setTimeout;
    const clearTimer = opts.clearTimeout || clearTimeout;
    const setRepeat = opts.setInterval || setInterval;
    const clearRepeat = opts.clearInterval || clearInterval;
    // tab -> Map(value -> expiry time)
    const tabs = new Map();
    let expiryTimer = null;
    let awakeTimer = null;
    let maskCount = 0;

    function chromeApi() {
      return opts.chrome || root.chrome || null;
    }

    function unref(timer) {
      if (timer && typeof timer.unref === 'function') timer.unref();
      return timer;
    }

    function keepAwake() {
      if (typeof opts.keepAwake === 'function') {
        opts.keepAwake();
        return;
      }
      const api = chromeApi();
      if (api && api.runtime && typeof api.runtime.getPlatformInfo === 'function') {
        try {
          api.runtime.getPlatformInfo(() => { void (api.runtime && api.runtime.lastError); });
        } catch (_error) { /* the call only keeps the worker awake */ }
      }
    }

    function prune() {
      const at = now();
      tabs.forEach((values, tab) => {
        values.forEach((expiry, value) => { if (expiry <= at) values.delete(value); });
        if (values.size === 0) tabs.delete(tab);
      });
    }

    function schedule() {
      if (expiryTimer !== null) clearTimer(expiryTimer);
      expiryTimer = null;
      let next = Infinity;
      tabs.forEach((values) => values.forEach((expiry) => { if (expiry < next) next = expiry; }));
      if (next === Infinity) {
        if (awakeTimer !== null) clearRepeat(awakeTimer);
        awakeTimer = null;
        return;
      }
      expiryTimer = unref(setTimer(() => {
        expiryTimer = null;
        prune();
        schedule();
      }, Math.max(1000, next - now())));
      if (awakeTimer === null) awakeTimer = unref(setRepeat(keepAwake, AWAKE_INTERVAL_MS));
    }

    function tabKey(tabId) {
      return Number.isInteger(tabId) ? tabId : NO_TAB;
    }

    /**
     * Keeps the secret values a fill typed into tabId, for TTL_MS from now.
     * Values that are not strings, or shorter than MIN_LENGTH, are left
     * out; a number written with spaces or hyphens is kept as its digits
     * too.
     * @param {number} tabId
     * @param {Array<string>|string} values
     */
    function note(tabId, values) {
      const list = Array.isArray(values) ? values : [values];
      const expiry = now() + ttlMs;
      let added = false;
      list.forEach((raw) => {
        if (typeof raw !== 'string' && typeof raw !== 'number') return;
        const value = String(raw);
        const forms = [value];
        if (/^[\d\s-]+$/.test(value)) forms.push(value.replace(/[\s-]/g, ''));
        forms.forEach((form) => {
          if (form.length < MIN_LENGTH) return;
          const key = tabKey(tabId);
          if (!tabs.has(key)) tabs.set(key, new Map());
          tabs.get(key).set(form, expiry);
          added = true;
        });
      });
      if (added) schedule();
    }

    /**
     * Notes the secrets of a fill message on its way to tabId's content
     * script ({ action: 'executeAction', tool: 'fillCredentialFields' or
     * 'fillPaymentFields', params }); any other message is left alone.
     */
    function noteFillMessage(tabId, message) {
      if (!message || typeof message !== 'object' || message.action !== 'executeAction') return;
      const names = Object.prototype.hasOwnProperty.call(FILL_SECRET_PARAMS, message.tool) ? FILL_SECRET_PARAMS[message.tool] : null;
      const params = message.params;
      if (!names || !params || typeof params !== 'object') return;
      note(tabId, names.map((name) => params[name]));
    }

    function forgetTab(tabId) {
      if (tabs.delete(tabKey(tabId))) schedule();
    }

    function clear() {
      tabs.clear();
      schedule();
    }

    function hasAny() {
      prune();
      return tabs.size > 0;
    }

    // The values that count for tabId: [exact, inner].
    function liveValues(tabId) {
      prune();
      const all = new Set();
      const inner = new Set();
      tabs.forEach((values) => values.forEach((_expiry, value) => {
        all.add(value);
        if (value.length >= MIN_INNER_LENGTH) inner.add(value);
      }));
      if (!Number.isInteger(tabId)) return [Array.from(all), Array.from(inner)];
      const exact = new Set(inner);
      [tabs.get(tabId), tabs.get(NO_TAB)].forEach((values) => {
        if (values) values.forEach((_expiry, value) => exact.add(value));
      });
      return [Array.from(exact), Array.from(inner)];
    }

    /**
     * value with every secret FSB filled hidden in each string in it (see
     * the top of this file): a copy where anything changed, value itself
     * otherwise. tabId is the tab the result came from, or null.
     */
    function scrub(tabId, value) {
      if (tabs.size === 0) return value;
      const [exact, inner] = liveValues(tabId);
      if (exact.length === 0) return value;
      return scrubDeep(value, matcherOf(exact, inner), new Map(), 0);
    }

    function scripting(api) {
      if (api && typeof api.executeScript === 'function') return api;
      const chrome = chromeApi();
      return chrome && chrome.scripting && typeof chrome.scripting.executeScript === 'function' ? chrome.scripting : null;
    }

    function inTopFrame(scriptingApi, tabId, args) {
      return scriptingApi.executeScript({
        target: { tabId, frameIds: [0] },
        world: 'ISOLATED',
        func: secretFieldsInPage,
        args,
      }).then((results) => (Array.isArray(results) && results[0] ? results[0].result : null));
    }

    /**
     * Before a screenshot of tabId: draws every field holding a value that
     * counts there as dots. Resolves a token for unmaskAfterCapture (token,
     * when given, from an earlier pass of the same capture), or null when
     * there is nothing to hide. Rejects when the page could not be reached
     * for any reason but being one Chrome keeps scripts off, so the capture
     * can be refused instead of showing a value.
     */
    async function maskForCapture(tabId, scriptingApi, token) {
      if (!Number.isInteger(tabId) || tabs.size === 0) return token || null;
      const values = liveValues(tabId)[0];
      const api = scripting(scriptingApi);
      if (values.length === 0) return token || null;
      if (!api) throw new Error('FSB could not reach the page to hide the values it filled');
      if (!token) {
        maskCount += 1;
        token = 'fsb-secret-mask-' + now().toString(36) + '-' + maskCount;
      }
      try {
        await inTopFrame(api, tabId, ['mask', token, values, null]);
      } catch (error) {
        if (isRestrictedPageError(error)) return null;
        throw error;
      }
      return token;
    }

    /** Puts back what maskForCapture changed; never rejects. */
    async function unmaskAfterCapture(tabId, token, scriptingApi) {
      const api = scripting(scriptingApi);
      if (!token || !api || !Number.isInteger(tabId)) return 0;
      try {
        return Number(await inTopFrame(api, tabId, ['unmask', token, null, null])) || 0;
      } catch (_error) {
        return 0;
      }
    }

    /**
     * Why set_attribute may not set `attribute` on the field `selector`
     * names in tabId, or null when it may: the type, style and value
     * attributes of a field holding a value FSB filled stay as they are
     * while it holds it (vault_field_protected).
     */
    async function attributeWriteRefusal(tabId, selector, attribute, scriptingApi) {
      const name = String(attribute || '').trim().toLowerCase();
      if (!GUARDED_ATTRIBUTES.test(name) || !Number.isInteger(tabId) || tabs.size === 0) return null;
      const values = liveValues(tabId)[0];
      const api = scripting(scriptingApi);
      if (values.length === 0 || !api) return null;
      let holds = false;
      try {
        holds = (await inTopFrame(api, tabId, ['protects', null, values, String(selector || '')])) === true;
      } catch (_error) {
        holds = false;
      }
      if (!holds) return null;
      return {
        success: false,
        errorCode: 'vault_field_protected',
        hadEffect: false,
        error: 'This field holds a value FSB filled from the vault, so its ' + name
          + ' attribute stays as it is while it holds that value; nothing was changed',
      };
    }

    /**
     * The values that count on tabId, for this file's own page calls and
     * its tests; nothing else reads them.
     */
    function valuesForPage(tabId) {
      return liveValues(tabId)[0];
    }

    return Object.freeze({
      note,
      noteFillMessage,
      forgetTab,
      clear,
      hasAny,
      scrub,
      maskForCapture,
      unmaskAfterCapture,
      attributeWriteRefusal,
      valuesForPage,
    });
  }

  const api = Object.freeze({
    HIDDEN,
    TTL_MS,
    MIN_LENGTH,
    MIN_INNER_LENGTH,
    FILL_SECRET_PARAMS,
    createSecretRegistry,
    secretFieldsInPage,
  });

  root.FsbSecretRegistry = api;
  root.fsbSecretRegistry = createSecretRegistry();

  // A closed tab's values go with it. Registered as this file loads, at the
  // worker's top level, so the event wakes the worker.
  try {
    if (root.chrome && root.chrome.tabs && root.chrome.tabs.onRemoved
        && typeof root.chrome.tabs.onRemoved.addListener === 'function') {
      root.chrome.tabs.onRemoved.addListener((tabId) => root.fsbSecretRegistry.forgetTab(tabId));
    }
  } catch (_error) { /* no tabs API here */ }

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : self);
