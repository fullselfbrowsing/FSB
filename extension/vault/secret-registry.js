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
 * the value itself, whichever field or node holds it by then. A value is
 * looked for as it is and as FSB's own output writes it: escaped inside a
 * JSON string (execute_js results), escaped as the browser writes it into
 * HTML (outerHTML), and URL-encoded as a form sends it.
 *   - a string equal to a value, white space around it aside, reads as
 *     HIDDEN, and so does a number equal to one of MIN_INNER_LENGTH digits
 *     or more (a shorter one on the tab it was filled on);
 *   - a value of MIN_INNER_LENGTH characters or more is replaced inside a
 *     longer string too, and so is a number of that many digits written
 *     with single spaces or hyphens between its digits
 *     ("4111 1111 1111 1111");
 *   - such a value cut short is hidden from its first MIN_INNER_LENGTH
 *     characters on, where the string ends or "...", "…" or "[..."
 *     follows, as FSB's page reads cut a long field value;
 *   - a shorter value (a security code, a short PIN) is hidden where it
 *     stands alone: a whole string, in quotes (`= "737"` in a page
 *     snapshot, `["737"]` in an execute_js result), or a bare number in a
 *     JSON array or object (`{"cvc":737}`). A price or a quantity holding
 *     its digits is left alone. A short value inside longer text is the
 *     limit, and so is any value a script changed before it was read
 *     (encoded, split across fields, cut short to fewer than
 *     MIN_INNER_LENGTH characters).
 * A short value counts on the tab it was filled on, a long one on every
 * tab; with no tab given (null), every value counts. Object keys are never
 * renamed, and screenshot pixels (image_data, an image's data field, a
 * base64 image data URL) are passed over whole. scrubFrame leaves an MCP
 * frame's own id, type and method alone; scrubRequest scrubs only the
 * conversation in a provider request, leaving its tools, roles, block
 * types, ids and tool names alone (a tool's output or arguments held as
 * an object in it are scrubbed all through).
 *
 * Screenshots: just before a capture, every field on the tab whose value
 * the scrub would hide, in open and closed shadow roots and same-origin
 * frames too, is drawn as dots (maskForCapture); until the capture is
 * done, a field the page puts in or changes meanwhile is dotted as it
 * appears, before the page can draw it. After the picture the page is
 * checked again (recheckAfterCapture), and a field found holding a value
 * without dots means the picture is taken again. Then every field is put
 * back exactly as it was (unmaskAfterCapture; utils/screenshot-capture.js).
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
  // Values this long are found inside longer strings as well, and cut
  // short from this many characters on.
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
  // An MCP frame's own fields, which carry no tool output.
  const FRAME_ENVELOPE = new Set(['id', 'type', 'method']);
  // The parts of a provider request that carry the conversation.
  const REQUEST_CONTENT = ['messages', 'contents', 'system', 'systemInstruction', 'system_instruction', 'input', 'instructions', 'prompt'];
  // Inside those, the provider protocol's own fields: roles, block types,
  // ids, tool names, media types, cache markers and opaque signatures.
  const REQUEST_PROTOCOL = new Set(['role', 'type', 'id', 'tool_call_id', 'tool_use_id', 'call_id', 'name',
    'mimeType', 'mime_type', 'media_type', 'cache_control', 'signature', 'thoughtSignature', 'thought_signature',
    'encrypted_content']);
  // Inside the conversation, the fields that hold a tool's own output or
  // arguments as an object (Gemini's functionResponse.response and
  // functionCall.args, a tool_use block's input): all of it is content.
  const REQUEST_PAYLOAD = new Set(['response', 'args', 'input']);
  // An opening quote a short value stands in, closed by the same quote:
  // plain, backslash-escaped (inside a JSON string), or an HTML entity.
  const QUOTE_SOURCE = /\\*["'`]|&quot;|&#0*3[49];|&#[xX]0*2[27];|&apos;/.source;

  function escapeRegExp(text) {
    return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }

  // The ways FSB's own output writes a value: as it is; as the browser
  // writes it into an HTML attribute or text; URL-encoded, as a form sends
  // it; and each of those inside a JSON string, once or twice over.
  function formsOf(value) {
    const forms = new Set([value]);
    const amp = value.replace(/&/g, '&amp;');
    const angles = amp.replace(/</g, '&lt;').replace(/>/g, '&gt;');
    forms.add(amp.replace(/"/g, '&quot;'));
    forms.add(angles);
    forms.add(angles.replace(/"/g, '&quot;'));
    try {
      forms.add(encodeURIComponent(value));
    } catch (_error) { /* a lone surrogate has no URL form */ }
    if (typeof URLSearchParams === 'function') {
      try {
        forms.add(new URLSearchParams([['v', value]]).toString().slice(2));
      } catch (_error) { /* nor a form one */ }
    }
    Array.from(forms).forEach((form) => {
      const once = JSON.stringify(form).slice(1, -1);
      forms.add(once);
      forms.add(JSON.stringify(once).slice(1, -1));
    });
    return Array.from(forms);
  }

  function spacedDigits(value) {
    return new RegExp(value.split('').join('[\\s-]?'), 'g');
  }

  function byLength(a, b) {
    return b.length - a.length;
  }

  function matcherOf(exactValues, innerValues, tabScoped) {
    const innerSet = new Set(innerValues);
    const exact = new Set();
    const innerForms = new Set();
    const shortForms = new Set();
    exactValues.forEach((value) => {
      formsOf(value).forEach((form) => {
        exact.add(form);
        (innerSet.has(value) ? innerForms : shortForms).add(form);
      });
    });
    const inner = Array.from(innerForms).sort(byLength);
    const digits = innerValues.filter((value) => /^\d+$/.test(value));
    const shortList = Array.from(shortForms).sort(byLength);
    const shortDigits = exactValues.filter((value) => !innerSet.has(value) && /^\d+$/.test(value)).sort(byLength);
    return {
      exact,
      inner,
      // Long values cut short: digits are walked with their separators.
      cutForms: inner.filter((form) => !/^\d+$/.test(form)),
      digits,
      spaced: digits.map(spacedDigits),
      quoted: shortList.length > 0
        ? new RegExp('(' + QUOTE_SOURCE + ')(?:' + shortList.map(escapeRegExp).join('|') + ')\\1', 'g')
        : null,
      jsonNumber: shortDigits.length > 0
        ? new RegExp('([\\[,:]\\s*)(?:' + shortDigits.join('|') + ')(?=\\s*(?:[,\\]}]|$))', 'g')
        : null,
      shortNumbers: tabScoped === true,
    };
  }

  // Where the start of form (its digits, single spaces or hyphens between
  // them allowed, when spaced) found at `at` stops matching, if it ran for
  // MIN_INNER_LENGTH characters of form or more; -1 otherwise.
  function prefixEnd(text, at, form, spaced) {
    let p = at;
    let j = 0;
    while (j < form.length && p < text.length) {
      if (text[p] === form[j]) {
        p += 1;
        j += 1;
      } else if (spaced && j > 0 && /[\s-]/.test(text[p]) && text[p + 1] === form[j]) {
        p += 2;
        j += 1;
      } else {
        break;
      }
    }
    return j >= MIN_INNER_LENGTH ? p : -1;
  }

  // What FSB's own output puts after text it cut short: "...", "…" or
  // "[...", white space before it allowed.
  const CUT_MARK = /^\s*\[?(?:\.\.\.|…)/;

  // A long value FSB's own output cut short: MIN_INNER_LENGTH characters
  // or more of its start, where the text ends (atEnd) or a cut mark
  // follows.
  function hideCut(text, form, spaced, atEnd) {
    const lead = spaced ? form[0] : form.slice(0, MIN_INNER_LENGTH);
    let at = text.indexOf(lead);
    if (at < 0) return text;
    let out = '';
    let from = 0;
    while (at >= 0) {
      const end = prefixEnd(text, at, form, spaced);
      const cut = end > 0 && (end === text.length ? atEnd : CUT_MARK.test(text.slice(end, end + 8)));
      if (cut) {
        out += text.slice(from, at) + HIDDEN;
        from = end;
        at = text.indexOf(lead, end);
      } else {
        at = text.indexOf(lead, at + 1);
      }
    }
    return from === 0 ? text : out + text.slice(from);
  }

  function hideIn(part, matcher, atEnd, jsonLike) {
    let out = part;
    for (let i = 0; i < matcher.inner.length; i += 1) {
      const form = matcher.inner[i];
      if (out.indexOf(form) >= 0) out = out.split(form).join(HIDDEN);
    }
    for (let i = 0; i < matcher.spaced.length; i += 1) {
      out = out.replace(matcher.spaced[i], HIDDEN);
    }
    for (let i = 0; i < matcher.cutForms.length; i += 1) {
      out = hideCut(out, matcher.cutForms[i], false, atEnd);
    }
    for (let i = 0; i < matcher.digits.length; i += 1) {
      out = hideCut(out, matcher.digits[i], true, atEnd);
    }
    if (matcher.quoted) out = out.replace(matcher.quoted, '$1' + HIDDEN + '$1');
    if (jsonLike && matcher.jsonNumber) {
      out = out.replace(matcher.jsonNumber, (_match, lead, at, whole) => {
        const quote = jsonQuoteAt(whole, at);
        return lead + quote + HIDDEN + quote;
      });
    }
    return out;
  }

  // The quote a JSON string standing at `at` in text would open with: the
  // nearest quote before it, escaped as deep as that one is (JSON written
  // inside a JSON string, once or twice over), a plain one otherwise.
  function jsonQuoteAt(text, at) {
    const before = text.lastIndexOf('"', at);
    let slashes = 0;
    while (before - slashes > 0 && text[before - slashes - 1] === '\\') slashes += 1;
    return (slashes === 1 || slashes === 3 ? '\\'.repeat(slashes) : '') + '"';
  }

  function scrubText(text, matcher) {
    if (text.length < MIN_LENGTH) return text;
    const trimmed = text.trim();
    if (matcher.exact.has(text) || matcher.exact.has(trimmed)) return HIDDEN;
    const jsonLike = trimmed[0] === '[' || trimmed[0] === '{';
    // A value is not looked for across a HIDDEN already there, so a
    // result scrubbed twice reads the same.
    if (text.indexOf(HIDDEN) < 0) return hideIn(text, matcher, true, jsonLike);
    const parts = text.split(HIDDEN);
    let changed = false;
    for (let i = 0; i < parts.length; i += 1) {
      const next = hideIn(parts[i], matcher, i === parts.length - 1, jsonLike);
      if (next !== parts[i]) {
        parts[i] = next;
        changed = true;
      }
    }
    return changed ? parts.join(HIDDEN) : text;
  }

  // A number is a value written without quotes: one equal to a filled
  // value reads as HIDDEN, a short one only on the tab it was filled on,
  // so a count or a size elsewhere is not taken for a PIN.
  function scrubNumber(value, matcher) {
    if (typeof value === 'number' && (!Number.isInteger(value) || value < 0)) return value;
    const text = String(value);
    if (text.length < MIN_LENGTH || !matcher.exact.has(text)) return value;
    return text.length >= MIN_INNER_LENGTH || matcher.shortNumbers ? HIDDEN : value;
  }

  // Screenshot pixels hold no text, and a change would break them: a
  // screenshot's image_data, the data of a part whose media type is an
  // image, and a base64 image data URL, each base64 all through.
  function isImageField(key, text, parent) {
    if (text.length < 64) return false;
    if (text.charCodeAt(0) === 100 && /^data:image\/[a-z0-9.+-]+;base64,[A-Za-z0-9+/]+={0,2}$/i.test(text)) return true;
    const mime = parent && typeof parent === 'object'
      ? String(parent.mimeType || parent.mime_type || parent.media_type || '')
      : '';
    if (key === 'image_data' || (key === 'data' && /^image\//i.test(mime))) return /^[A-Za-z0-9+/]+={0,2}$/.test(text);
    return false;
  }

  function isOpaqueObject(value) {
    return (typeof ArrayBuffer !== 'undefined' && (value instanceof ArrayBuffer || ArrayBuffer.isView(value)))
      || value instanceof Date || value instanceof RegExp;
  }

  // A copy of value with every string and number in it scrubbed (key is
  // the name it sits under, parent what holds it); keys are kept as they
  // are, and fields named in protocol are left alone, except inside a
  // REQUEST_PAYLOAD field, which is content all through. Parts with nothing
  // to hide are the originals, and value itself when nothing changed. A
  // part met again is the same copy; a part that holds itself (no JSON
  // result does) reads as CIRCULAR where it comes round again.
  function scrubDeep(value, matcher, seen, depth, key, parent, protocol) {
    if (protocol && protocol.has(key)) return value;
    if (typeof value === 'string') return isImageField(key, value, parent) ? value : scrubText(value, matcher);
    if (typeof value === 'number' || typeof value === 'bigint') return scrubNumber(value, matcher);
    if (value === null || typeof value !== 'object' || isOpaqueObject(value)) return value;
    if (seen.has(value)) return seen.get(value);
    if (depth > MAX_DEPTH) return HIDDEN;
    seen.set(value, CIRCULAR);
    let copy = null;
    if (Array.isArray(value)) {
      for (let i = 0; i < value.length; i += 1) {
        const next = scrubDeep(value[i], matcher, seen, depth + 1, key, value, protocol);
        if (next !== value[i]) {
          if (!copy) copy = value.slice();
          copy[i] = next;
        }
      }
    } else {
      const keys = Object.keys(value);
      for (let i = 0; i < keys.length; i += 1) {
        const name = keys[i];
        const child = value[name];
        const inner = protocol && REQUEST_PAYLOAD.has(name) ? null : protocol;
        const next = scrubDeep(child, matcher, seen, depth + 1, name, value, inner);
        if (next === child) continue;
        if (!copy) {
          copy = {};
          for (let j = 0; j < keys.length; j += 1) copy[keys[j]] = value[keys[j]];
        }
        copy[name] = next;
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
   *               remembering the inline value and priority it had, and
   *               whether it had a style attribute, under token; until
   *               'unmask', a field the page adds, restyles or types into
   *               is dotted as it appears (an added one while it is still
   *               empty, too), before the page draws again; returns how
   *               many fields it dotted;
   *   'verify'    after the picture: how many fields hold one of values
   *               without the dots, dotting them as well;
   *   'unmask'    puts back what 'mask' changed under token, on every field
   *               that still wears those dots (a page that set its own
   *               meanwhile keeps them), taking off a style attribute that
   *               was not there before; returns how many;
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
    // Every field under rootNode; onRoot meets each document and shadow
    // root on the way.
    function eachField(rootNode, visit, depth, onRoot) {
      if (!rootNode || typeof rootNode.querySelectorAll !== 'function' || depth > 12) return;
      if (onRoot) onRoot(rootNode);
      const all = rootNode.querySelectorAll('*');
      for (let i = 0; i < all.length; i += 1) {
        const node = all[i];
        if (isField(node)) visit(node);
        const shadow = shadowOf(node);
        if (shadow) eachField(shadow, visit, depth + 1, onRoot);
        const tag = String(node.tagName || '').toUpperCase();
        if (tag === 'IFRAME' || tag === 'FRAME') {
          let inner = null;
          try { inner = node.contentDocument; } catch (_error) { inner = null; }
          if (inner) eachField(inner, visit, depth + 1, onRoot);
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
      if (state.observer) {
        try { state.observer.disconnect(); } catch (_error) { /* already gone */ }
      }
      if (state.onInput) {
        try { document.removeEventListener('input', state.onInput, true); } catch (_error) { /* already gone */ }
      }
      let restored = 0;
      state.entries.forEach((prior, field) => {
        if (!wearsMask(field)) return;
        try {
          if (prior.value) field.style.setProperty(PROPERTY, prior.value, prior.priority);
          else field.style.removeProperty(PROPERTY);
          if (!prior.hadStyle && field.style.length === 0 && typeof field.removeAttribute === 'function') {
            // Chrome writes a style change into the attribute only when it
            // is read; removed before that, it comes back as style="".
            if (typeof field.getAttribute === 'function') field.getAttribute('style');
            field.removeAttribute('style');
          }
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
    if ((operation !== 'mask' && operation !== 'verify') || list.length === 0) return 0;
    let state = states.get(token) || null;
    if (!state && operation === 'mask') {
      // The dots come off on their own after 15 s, should the capture
      // never ask.
      state = { entries: new Map(), roots: new Set(), observer: null, onInput: null, timer: setTimeout(() => unmask(token), 15000) };
      states.set(token, state);
    }
    // late: met after this capture began dotting, so a field already
    // wearing FSB's dots is a copy the page made of a dotted one.
    function remember(field, late) {
      if (!state || state.entries.has(field)) return;
      const copied = late && wearsMask(field);
      state.entries.set(field, {
        value: copied ? '' : field.style.getPropertyValue(PROPERTY),
        priority: copied ? '' : field.style.getPropertyPriority(PROPERTY),
        hadStyle: copied
          ? field.style.length > 1
          : (typeof field.hasAttribute === 'function' ? field.hasAttribute('style') : true),
      });
    }
    function dot(field, late) {
      if (!field.style || typeof field.style.setProperty !== 'function') return;
      remember(field, late);
      if (wearsMask(field)) return;
      try {
        field.style.setProperty(PROPERTY, 'disc', 'important');
      } catch (_error) { /* the page froze the field's style */ }
    }
    function consider(field, added) {
      if (state.entries.has(field)) {
        if (!wearsMask(field) && holds(field.value)) dot(field, true);
      } else if (wearsMask(field) || holds(field.value) || (added && !field.value)) {
        dot(field, true);
      }
    }
    function visitTree(node) {
      if (isField(node)) consider(node, true);
      const shadow = node && typeof node === 'object' ? shadowOf(node) : null;
      if (shadow) eachField(shadow, (field) => consider(field, true), 1, observe);
      eachField(node, (field) => consider(field, true), 0, observe);
    }
    // Documents and shadow roots are watched whole; an element under one
    // is watched with it.
    function observe(rootNode) {
      if (!state || !state.observer || rootNode.nodeType === 1 || state.roots.has(rootNode)) return;
      state.roots.add(rootNode);
      try {
        state.observer.observe(rootNode, { childList: true, subtree: true, attributes: true, attributeFilter: ['style', 'type', 'class'] });
      } catch (_error) { /* a node from a document that is gone */ }
    }
    if (operation === 'verify') {
      let bare = 0;
      eachField(document, (field) => {
        if (!holds(field.value) || wearsMask(field)) return;
        bare += 1;
        if (state) dot(field, true);
      }, 0, observe);
      return bare;
    }
    if (!state.observer && typeof globalThis.MutationObserver === 'function') {
      state.observer = new globalThis.MutationObserver((records) => {
        for (let i = 0; i < records.length; i += 1) {
          const record = records[i];
          if (record.type === 'attributes') {
            if (isField(record.target)) consider(record.target, false);
          } else {
            const added = record.addedNodes || [];
            for (let j = 0; j < added.length; j += 1) visitTree(added[j]);
          }
        }
      });
    }
    if (!state.onInput && typeof document.addEventListener === 'function') {
      state.onInput = (event) => {
        const path = event && typeof event.composedPath === 'function' ? event.composedPath() : [];
        const target = path.length > 0 ? path[0] : (event && event.target);
        if (isField(target)) consider(target, false);
      };
      document.addEventListener('input', state.onInput, true);
    }
    eachField(document, (field) => {
      if (holds(field.value)) dot(field, false);
    }, 0, observe);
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

    function matcherFor(tabId) {
      if (tabs.size === 0) return null;
      const [exact, inner] = liveValues(tabId);
      return exact.length > 0 ? matcherOf(exact, inner, Number.isInteger(tabId)) : null;
    }

    /**
     * value with every secret FSB filled hidden in each string and number
     * in it (see the top of this file): a copy where anything changed,
     * value itself otherwise. tabId is the tab the result came from, or
     * null.
     */
    function scrub(tabId, value) {
      const matcher = matcherFor(tabId);
      return matcher ? scrubDeep(value, matcher, new Map(), 0, '', null, null) : value;
    }

    // The fields of object that wanted() names, scrubbed; protocol fields
    // left alone at any depth.
    function scrubFields(object, wanted, matcher, protocol) {
      const seen = new Map();
      let copy = null;
      Object.keys(object).forEach((key) => {
        if (!wanted(key)) return;
        const child = object[key];
        const next = scrubDeep(child, matcher, seen, 1, key, object, protocol);
        if (next === child) return;
        if (!copy) copy = Object.assign({}, object);
        copy[key] = next;
      });
      return copy || object;
    }

    /**
     * An MCP frame on its way out, every live value counting: everything
     * but the frame's own id, type and method, which carry no tool output.
     */
    function scrubFrame(frame) {
      if (!frame || typeof frame !== 'object' || Array.isArray(frame)) return scrub(null, frame);
      const matcher = matcherFor(null);
      return matcher ? scrubFields(frame, (key) => !FRAME_ENVELOPE.has(key), matcher, null) : frame;
    }

    /**
     * A provider request on its way out, every live value counting: only
     * the conversation (messages, contents, system and the like), and in
     * it everything but the protocol's own fields, so tool schemas, roles,
     * block types, ids and tool names are never rewritten. A request with
     * none of those parts is scrubbed whole, protocol fields aside.
     */
    function scrubRequest(body) {
      if (!body || typeof body !== 'object' || Array.isArray(body)) return scrub(null, body);
      const matcher = matcherFor(null);
      if (!matcher) return body;
      const content = REQUEST_CONTENT.filter((key) => Object.prototype.hasOwnProperty.call(body, key));
      const wanted = content.length > 0 ? (key) => content.indexOf(key) >= 0 : (key) => !REQUEST_PROTOCOL.has(key);
      return scrubFields(body, wanted, matcher, REQUEST_PROTOCOL);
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
     * counts there as dots, and keeps dotting the fields the page puts in
     * until unmaskAfterCapture. Resolves a token for it (token, when given,
     * from an earlier pass of the same capture), or null when there is
     * nothing to hide. Rejects when the page could not be reached for any
     * reason but being one Chrome keeps scripts off, so the capture can be
     * refused instead of showing a value.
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

    /**
     * Right after a screenshot of tabId taken under token: how many fields
     * hold a value that counts there without the dots (so the picture may
     * show it and is to be taken again), dotting them too. Rejects when the
     * page could not be asked, so the picture can be withheld.
     */
    async function recheckAfterCapture(tabId, token, scriptingApi) {
      if (!token || !Number.isInteger(tabId) || tabs.size === 0) return 0;
      const values = liveValues(tabId)[0];
      if (values.length === 0) return 0;
      const api = scripting(scriptingApi);
      if (!api) throw new Error('FSB could not reach the page to check the values it filled');
      try {
        return Number(await inTopFrame(api, tabId, ['verify', token, values, null])) || 0;
      } catch (error) {
        if (isRestrictedPageError(error)) return 0;
        throw error;
      }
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
      scrubFrame,
      scrubRequest,
      maskForCapture,
      recheckAfterCapture,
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
