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
 * this worker's memory only, never in storage, a log or a reply, for as
 * long as the tab still shows them. TTL_MS after a value's fill, or after
 * the scrub last found it in a result from its tab, the tab's top frame is
 * checked (its open and closed shadow roots and same-origin frames too):
 * a value a field or the page's text still holds counts for TTL_MS more,
 * and the rest are forgotten. Until the check answers, the value counts; a
 * check that cannot be made is tried again after RECHECK_MS, and a page
 * Chrome keeps scripts off holds nothing. A value noted with no tab, or
 * where no page can be checked, goes at TTL_MS. A closed tab and a vault
 * reset forget their values at once. The worker is kept awake while it
 * holds any, so they are not lost to an idle stop meanwhile; a stop for
 * any other reason (an update, Chrome closing) forgets them.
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
 *     longer string too, and a card number (MIN_SPACED_DIGITS digits or
 *     more) also where single spaces or hyphens separate its digits
 *     ("4111 1111 1111 1111"); a shorter number, such as a one-time code,
 *     only as it is, so a date or a time holding its digits stays;
 *   - such a value cut short is hidden from its first MIN_INNER_LENGTH
 *     characters on, where the string ends or "...", "…" or "[..."
 *     follows, as FSB's page reads cut a long field value;
 *   - a shorter value (a security code, a short PIN), and a code written
 *     with spaces or hyphens between its digits ("482 913"), is hidden
 *     where it stands alone: a whole string, in quotes (`= "737"` in a page
 *     snapshot, `["737"]` in an execute_js result), or a bare number in a
 *     JSON array or object (`{"cvc":737}`). A price or a quantity holding
 *     its digits is left alone, and so is a script's own text around it
 *     (`cvc: 737`). A short value inside longer text is the limit, and so
 *     is any value a script changed before it was read (encoded, split
 *     across fields, cut short to fewer than MIN_INNER_LENGTH characters).
 * A short value counts on the tab it was filled on, a long one on every
 * tab; with no tab given (null), every value counts. Object keys are never
 * renamed, and screenshot pixels (image_data, an image's data field, a
 * base64 image data URL) are passed over whole. scrubFrame leaves an MCP
 * frame's own id, type and method alone; scrubRequest scrubs only the
 * conversation in a provider request, leaving its tools, roles, block
 * types, ids and tool names alone (a tool's output or arguments held as
 * an object in it are scrubbed all through).
 *
 * Page recordings (utils/page-recorder-host.js) keep every chunk and
 * marker a recorded tab sends only as scrubRecording leaves it: the same
 * rules, string by string, with the recording's own node ids, snapshot and
 * stream ids, and its numbers (times, sizes, scroll offsets) left alone.
 *
 * Screenshots: just before a capture, every field on the tab whose value
 * the scrub would hide, and every element whose text shows one (a card
 * preview a page draws beside its fields), in open and closed shadow roots
 * and same-origin frames too, is drawn as dots (maskForCapture); until the
 * capture is done, a field or text the page puts in or changes meanwhile
 * is dotted as it appears, before the page can draw it. After the picture
 * the page is checked again (recheckAfterCapture), and a value found
 * without dots means the picture is taken again. Then every element is put
 * back exactly as it was, or as the page restyled it meanwhile
 * (unmaskAfterCapture; utils/screenshot-capture.js). Nothing on the page
 * stays changed. set_attribute may not change the
 * type, style or value attribute of such a field (attributeWriteRefusal:
 * vault_field_protected). The values reach only the tab's own top frame,
 * in the content scripts' world, for the length of that one call.
 */
(function initSecretRegistry(root) {
  'use strict';

  const HIDDEN = '[hidden]';
  const CIRCULAR = '[circular]';
  // How long a value counts after its fill, or after it was last found on
  // its tab, before the tab is checked for it again.
  const TTL_MS = 30 * 60 * 1000;
  // A check of the tab that could not be made is tried again this much
  // later, and one that has not answered in CHECK_TIMEOUT_MS counts as not
  // made.
  const RECHECK_MS = 60 * 1000;
  const CHECK_TIMEOUT_MS = 10 * 1000;
  // Shorter values are never kept: one box of a split code holds a digit.
  const MIN_LENGTH = 3;
  // Values this long are found inside longer strings as well, and cut
  // short from this many characters on.
  const MIN_INNER_LENGTH = 6;
  // Numbers this long (card numbers) are found with single spaces or
  // hyphens between their digits inside longer strings too.
  const MIN_SPACED_DIGITS = 12;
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
  // A page recording's own identity fields (the capture kit in
  // dist/content/page-recorder-capture.js): node ids, which are strings
  // numbered from 1 up ("737"), the nodeIds list beside a snapshot or an
  // added subtree, and the snapshot, stream and style source ids. A short
  // PIN equal to one of them is not taken for the value: hiding the id
  // would tell the value by its place in the sequence, and break playback.
  const RECORDING_PROTOCOL = new Set(['nid', 'parentNid', 'beforeNid', 'nodeIds', 'bodyNid', 'htmlNid',
    'hostNid', 'frameNid', 'snapshotId', 'streamSessionId', 'sourceId']);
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

  function isCardNumber(value) {
    return /^\d+$/.test(value) && value.length >= MIN_SPACED_DIGITS;
  }

  // A code of MIN_INNER_LENGTH digits or more, short of a card number.
  function isCode(value) {
    return /^\d+$/.test(value) && value.length >= MIN_INNER_LENGTH && value.length < MIN_SPACED_DIGITS;
  }

  function byLength(a, b) {
    return b.length - a.length;
  }

  function matcherOf(exactValues, innerValues, tabScoped) {
    const innerSet = new Set(innerValues);
    const exact = new Set();
    // form -> the value it writes, so a hit can be told back to the record.
    const valueOf = new Map();
    const innerForms = new Set();
    const shortForms = new Set();
    exactValues.forEach((value) => {
      formsOf(value).forEach((form) => {
        exact.add(form);
        if (!valueOf.has(form)) valueOf.set(form, value);
        (innerSet.has(value) ? innerForms : shortForms).add(form);
      });
    });
    const inner = Array.from(innerForms).sort(byLength);
    const cards = innerValues.filter(isCardNumber);
    const cardSet = new Set(cards);
    const codes = innerValues.filter(isCode);
    // Where a value stands alone: short values as written, and codes with
    // single spaces or hyphens between their digits.
    const standAlone = Array.from(shortForms).sort(byLength).map(escapeRegExp)
      .concat(codes.slice().sort(byLength).map((code) => code.split('').join('[ -]?')));
    const shortDigits = exactValues.filter((value) => !innerSet.has(value) && /^\d+$/.test(value)).sort(byLength);
    return {
      exact,
      valueOf,
      // The values this matcher hid, for the record (refresh).
      found: new Set(),
      inner,
      // Long values cut short: card numbers are walked with their
      // separators, everything else as it is.
      cutForms: inner.filter((form) => !cardSet.has(form)),
      digits: cards,
      spaced: cards.map(spacedDigits),
      codes: new Set(codes),
      quoted: standAlone.length > 0
        ? new RegExp('(' + QUOTE_SOURCE + ')(' + standAlone.join('|') + ')\\1', 'g')
        : null,
      jsonNumber: shortDigits.length > 0
        ? new RegExp('([\\[,:]\\s*)(' + shortDigits.join('|') + ')(?=\\s*(?:[,\\]}]|$))', 'g')
        : null,
      shortNumbers: tabScoped === true,
    };
  }

  // Tells the record which value a hidden form (or a code written with
  // separators) was.
  function noteHit(matcher, form) {
    const value = matcher.valueOf.get(form) || matcher.valueOf.get(String(form).replace(/[\s-]/g, ''));
    if (value) matcher.found.add(value);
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
      if (out.indexOf(form) >= 0) {
        out = out.split(form).join(HIDDEN);
        noteHit(matcher, form);
      }
    }
    for (let i = 0; i < matcher.spaced.length; i += 1) {
      const card = matcher.digits[i];
      out = out.replace(matcher.spaced[i], () => {
        noteHit(matcher, card);
        return HIDDEN;
      });
    }
    for (let i = 0; i < matcher.cutForms.length; i += 1) {
      const next = hideCut(out, matcher.cutForms[i], false, atEnd);
      if (next !== out) noteHit(matcher, matcher.cutForms[i]);
      out = next;
    }
    for (let i = 0; i < matcher.digits.length; i += 1) {
      const next = hideCut(out, matcher.digits[i], true, atEnd);
      if (next !== out) noteHit(matcher, matcher.digits[i]);
      out = next;
    }
    if (matcher.quoted) {
      out = out.replace(matcher.quoted, (_match, quote, form) => {
        noteHit(matcher, form);
        return quote + HIDDEN + quote;
      });
    }
    if (jsonLike && matcher.jsonNumber) {
      out = out.replace(matcher.jsonNumber, (_match, lead, digits, at, whole) => {
        noteHit(matcher, digits);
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

  // A code written whole with single spaces or hyphens between its digits
  // ("482 913"), as a page's own formatting of a code field writes it.
  function spacedCodeOf(trimmed, matcher) {
    if (matcher.codes.size === 0 || !/^\d(?:[ -]?\d)+$/.test(trimmed)) return null;
    const digits = trimmed.replace(/[ -]/g, '');
    return matcher.codes.has(digits) ? digits : null;
  }

  function scrubText(text, matcher) {
    if (text.length < MIN_LENGTH) return text;
    const trimmed = text.trim();
    if (matcher.exact.has(text) || matcher.exact.has(trimmed)) {
      noteHit(matcher, matcher.exact.has(text) ? text : trimmed);
      return HIDDEN;
    }
    const code = spacedCodeOf(trimmed, matcher);
    if (code) {
      noteHit(matcher, code);
      return HIDDEN;
    }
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
  // so a count or a size elsewhere is not taken for a PIN. A page
  // recording's numbers are its own times, sizes and scroll offsets, never
  // text a page shows, so they are left alone there (keepNumbers).
  function scrubNumber(value, matcher) {
    if (matcher.keepNumbers === true) return value;
    if (typeof value === 'number' && (!Number.isInteger(value) || value < 0)) return value;
    const text = String(value);
    if (text.length < MIN_LENGTH || !matcher.exact.has(text)) return value;
    if (text.length < MIN_INNER_LENGTH && !matcher.shortNumbers) return value;
    noteHit(matcher, text);
    return HIDDEN;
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
   *               and every element whose text shows one, remembering the
   *               inline value and priority it had, and whether it had a
   *               style attribute, under token; until 'unmask', a field the
   *               page adds, restyles or types into, and text it adds or
   *               changes, is dotted as it appears (an added field while it
   *               is still empty, too), before the page draws again; a
   *               change the page makes to the property on an element FSB
   *               dotted is remembered as the element's own; returns how
   *               many elements it dotted;
   *   'verify'    after the picture: how many fields and texts show one of
   *               values without the dots, dotting them as well;
   *   'unmask'    puts back what 'mask' changed under token, on every
   *               element that still wears those dots (a page that set its
   *               own meanwhile keeps them), taking off a style attribute
   *               that was not there before; returns how many;
   *   'holds'     the indexes in values of those a field or the page's
   *               text still shows;
   *   'protects'  whether the field selector names holds one of values.
   * A field or a text node holds a value as scrub would find it: the whole
   * value (a code also with spaces or hyphens between its digits), or a
   * long one inside it (a card number also with those between its digits).
   * An element's text shows a long value when its innermost element
   * holding it does (a value spread over several children counts for
   * their parent), a short one when a text node is that value whole.
   * Open and closed shadow roots and same-origin frames are searched too.
   */
  function secretFieldsInPage(operation, token, values, selector) {
    const STATE_KEY = '__fsbSecretCaptureMasks';
    const PROPERTY = '-webkit-text-security';
    // Elements whose text is never drawn as text, or is a field's own.
    const SILENT = /^(HEAD|SCRIPT|STYLE|NOSCRIPT|TEMPLATE|TITLE|TEXTAREA|INPUT|SELECT|OPTION)$/;
    const list = Array.isArray(values) ? values.filter((value) => typeof value === 'string' && value.length >= 3) : [];
    const isNumber = (value) => /^\d+$/.test(value);
    function whole(text, value) {
      if (typeof text !== 'string') return false;
      const trimmed = text.trim();
      if (text === value || trimmed === value) return true;
      return value.length >= 6 && isNumber(value) && /^\d(?:[ -]?\d)+$/.test(trimmed) && trimmed.replace(/[ -]/g, '') === value;
    }
    function inside(text, value, digits) {
      if (value.length < 6) return false;
      if (text.indexOf(value) >= 0) return true;
      return value.length >= 12 && isNumber(value) && digits().indexOf(value) >= 0;
    }
    // The indexes in list of the values text holds, whole or (wholeOnly
    // false) inside it.
    function heldIn(text, wholeOnly) {
      const found = [];
      if (typeof text !== 'string' || text.length < 3) return found;
      let stripped = null;
      const digits = () => (stripped === null ? (stripped = text.replace(/[\s-]/g, '')) : stripped);
      for (let i = 0; i < list.length; i += 1) {
        if (whole(text, list[i]) || (!wholeOnly && inside(text, list[i], digits))) found.push(i);
      }
      return found;
    }
    function holds(text) {
      return heldIn(text, false).length > 0;
    }
    function holdsInside(text) {
      if (typeof text !== 'string' || text.length < 6) return false;
      let stripped = null;
      const digits = () => (stripped === null ? (stripped = text.replace(/[\s-]/g, '')) : stripped);
      for (let i = 0; i < list.length; i += 1) if (inside(text, list[i], digits)) return true;
      return false;
    }
    function tagOf(node) {
      return node && typeof node.tagName === 'string' ? node.tagName.toUpperCase() : '';
    }
    function isField(node) {
      const tag = tagOf(node);
      return tag === 'INPUT' || tag === 'TEXTAREA';
    }
    function textOf(node) {
      try {
        return node && typeof node.textContent === 'string' ? node.textContent : '';
      } catch (_error) {
        return '';
      }
    }
    // The text of node's own text children, not its elements'.
    function ownText(node) {
      let text = '';
      const kids = (node && node.childNodes) || [];
      for (let i = 0; i < kids.length; i += 1) if (kids[i].nodeType === 3) text += kids[i].data;
      return text;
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
        const tag = tagOf(node);
        if (tag === 'IFRAME' || tag === 'FRAME') {
          let inner = null;
          try { inner = node.contentDocument; } catch (_error) { inner = null; }
          if (inner) eachField(inner, visit, depth + 1, onRoot);
        }
      }
    }
    // Where a root's text starts: a document's body, or the shadow root.
    function textStart(rootNode) {
      if (!rootNode) return null;
      return rootNode.nodeType === 9 ? (rootNode.body || rootNode.documentElement || null) : rootNode;
    }
    // An element a visit may dot: itself, or a shadow root's host.
    function elementOf(node) {
      if (!node) return null;
      if (node.nodeType === 1) return node;
      return node.nodeType === 11 && node.host && node.host.nodeType === 1 ? node.host : null;
    }
    // Under node, the innermost elements whose text holds a long value: one
    // whose own text holds it, or whose children share it with no one child
    // holding it.
    function innermost(node, visit, depth) {
      let deeper = false;
      const kids = node.children || [];
      for (let i = 0; i < kids.length; i += 1) {
        if (SILENT.test(tagOf(kids[i])) || !holdsInside(textOf(kids[i]))) continue;
        deeper = true;
        if (depth < 64) innermost(kids[i], visit, depth + 1);
        else visit(kids[i]);
      }
      if (!deeper || holdsInside(ownText(node))) {
        const element = elementOf(node);
        if (element) visit(element);
      }
    }
    // Every text node under start that is a value whole: visit(its
    // element, its text).
    function wholeTexts(start, visit) {
      const doc = start && (start.nodeType === 9 ? start : start.ownerDocument);
      if (!doc || typeof doc.createTreeWalker !== 'function') return;
      let walker = null;
      try { walker = doc.createTreeWalker(start, 4); } catch (_error) { return; }
      // A code with a separator between each pair of digits is at most
      // twice its length.
      const longest = 2 * list.reduce((most, value) => Math.max(most, value.length), 0);
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        const data = node.data;
        if (typeof data !== 'string' || data.length < 3) continue;
        const trimmed = data.length > longest ? data.trim() : data;
        if (trimmed.length < 3 || trimmed.length > longest) continue;
        const parent = node.parentNode;
        if (!parent || SILENT.test(tagOf(parent)) || !list.some((value) => whole(trimmed, value))) continue;
        const element = elementOf(parent);
        if (element) visit(element, data);
      }
    }
    // Every element under rootNode (a document or a shadow root) whose text
    // shows a value.
    function eachTextHolder(rootNode, visit) {
      const start = textStart(rootNode);
      if (!start) return;
      if (holdsInside(textOf(start))) innermost(start, visit, 0);
      wholeTexts(start, visit);
    }
    function wearsMask(element) {
      try {
        return element.style.getPropertyValue(PROPERTY) === 'disc' && element.style.getPropertyPriority(PROPERTY) === 'important';
      } catch (_error) {
        return false;
      }
    }
    // Drawn as dots: by its own inline dots or an ancestor's.
    function covered(element) {
      for (let node = element, hops = 0; node && hops < 512; hops += 1) {
        if (node.nodeType === 1 && wearsMask(node)) return true;
        node = node.nodeType === 11 ? node.host : node.parentNode;
      }
      return false;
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
      state.entries.forEach((prior, element) => {
        if (!wearsMask(element)) return;
        try {
          if (prior.value) element.style.setProperty(PROPERTY, prior.value, prior.priority);
          else element.style.removeProperty(PROPERTY);
          if (!prior.hadStyle && element.style.length === 0 && typeof element.removeAttribute === 'function') {
            // Chrome writes a style change into the attribute only when it
            // is read; removed before that, it comes back as style="".
            if (typeof element.getAttribute === 'function') element.getAttribute('style');
            element.removeAttribute('style');
          }
          restored += 1;
        } catch (_error) { /* the page froze the element's style */ }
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
    if (operation === 'holds') {
      const held = new Set();
      const roots = [];
      eachField(document, (field) => heldIn(field.value, false).forEach((i) => held.add(i)), 0, (rootNode) => roots.push(rootNode));
      roots.forEach((rootNode) => {
        const start = textStart(rootNode);
        if (!start) return;
        const text = textOf(start);
        let stripped = null;
        const digits = () => (stripped === null ? (stripped = text.replace(/[\s-]/g, '')) : stripped);
        list.forEach((value, i) => { if (inside(text, value, digits)) held.add(i); });
        wholeTexts(start, (_element, data) => heldIn(data, true).forEach((i) => held.add(i)));
      });
      return Array.from(held).sort((a, b) => a - b).map((i) => values.indexOf(list[i]));
    }
    if ((operation !== 'mask' && operation !== 'verify') || list.length === 0) return 0;
    let state = states.get(token) || null;
    if (!state && operation === 'mask') {
      // The dots come off on their own after 15 s, should the capture
      // never ask.
      state = { entries: new Map(), roots: new Set(), observer: null, onInput: null, timer: setTimeout(() => unmask(token), 15000) };
      states.set(token, state);
    }
    // late: met after this capture began dotting, so an element already
    // wearing FSB's dots is a copy the page made of a dotted one.
    function remember(element, late) {
      if (!state || state.entries.has(element)) return;
      const copied = late && wearsMask(element);
      state.entries.set(element, {
        value: copied ? '' : element.style.getPropertyValue(PROPERTY),
        priority: copied ? '' : element.style.getPropertyPriority(PROPERTY),
        hadStyle: copied
          ? element.style.length > 1
          : (typeof element.hasAttribute === 'function' ? element.hasAttribute('style') : true),
      });
    }
    function dot(element, late) {
      if (!element || !element.style || typeof element.style.setProperty !== 'function') return;
      remember(element, late);
      if (wearsMask(element)) return;
      try {
        element.style.setProperty(PROPERTY, 'disc', 'important');
      } catch (_error) { /* the page froze the element's style */ }
    }
    const dotLate = (element) => dot(element, true);
    // The page changed the property on an element FSB dotted (took the
    // dots off, or set its own): what goes back afterwards is the page's.
    function adopt(element) {
      const prior = state ? state.entries.get(element) : null;
      if (!prior || wearsMask(element)) return;
      try {
        prior.value = element.style.getPropertyValue(PROPERTY);
        prior.priority = element.style.getPropertyPriority(PROPERTY);
      } catch (_error) { /* the page froze the element's style */ }
    }
    function consider(field, added) {
      if (state.entries.has(field)) {
        adopt(field);
        if (!wearsMask(field) && holds(field.value)) dot(field, true);
      } else if (wearsMask(field) || holds(field.value) || (added && !field.value)) {
        dot(field, true);
      }
    }
    // Text under parent changed (nodes added or edited): the elements
    // around it that now show a value are dotted.
    function considerText(parent, nodes) {
      if (!state || !parent) return;
      for (let i = 0; i < nodes.length; i += 1) {
        const node = nodes[i];
        if (node && node.nodeType === 3) {
          const element = elementOf(parent);
          if (element && !SILENT.test(tagOf(element)) && list.some((value) => whole(node.data, value))) dot(element, true);
        } else if (node && node.nodeType === 1 && !SILENT.test(tagOf(node))) {
          wholeTexts(node, dotLate);
        }
      }
      // A long value: the nearest of parent and its next three ancestors
      // whose text holds one.
      let at = parent;
      for (let hops = 0; at && (at.nodeType === 1 || at.nodeType === 11) && hops < 4; hops += 1) {
        if (SILENT.test(tagOf(at))) return;
        if (holdsInside(textOf(at))) {
          innermost(at, dotLate, 0);
          return;
        }
        at = at.nodeType === 11 ? null : at.parentNode;
      }
    }
    function visitTree(node) {
      if (isField(node)) consider(node, true);
      const shadow = node && typeof node === 'object' ? shadowOf(node) : null;
      if (shadow) {
        eachField(shadow, (field) => consider(field, true), 1, observe);
        eachTextHolder(shadow, dotLate);
      }
      eachField(node, (field) => consider(field, true), 0, observe);
    }
    // Documents and shadow roots are watched whole; an element under one
    // is watched with it.
    function observe(rootNode) {
      if (!state || !state.observer || rootNode.nodeType === 1 || state.roots.has(rootNode)) return;
      state.roots.add(rootNode);
      try {
        state.observer.observe(rootNode, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['style', 'type', 'class'] });
      } catch (_error) { /* a node from a document that is gone */ }
    }
    if (operation === 'verify') {
      let bare = 0;
      const roots = [];
      eachField(document, (field) => {
        if (!holds(field.value) || wearsMask(field)) return;
        bare += 1;
        if (state) {
          adopt(field);
          dot(field, true);
        }
      }, 0, (rootNode) => {
        roots.push(rootNode);
        observe(rootNode);
      });
      roots.forEach((rootNode) => eachTextHolder(rootNode, (element) => {
        if (covered(element)) return;
        bare += 1;
        if (state) {
          adopt(element);
          dot(element, true);
        }
      }));
      return bare;
    }
    if (!state.observer && typeof globalThis.MutationObserver === 'function') {
      state.observer = new globalThis.MutationObserver((records) => {
        for (let i = 0; i < records.length; i += 1) {
          const record = records[i];
          const target = record.target;
          if (record.type === 'attributes') {
            if (isField(target)) {
              consider(target, false);
            } else if (state.entries.has(target)) {
              adopt(target);
              if (!wearsMask(target)) considerText(target, Array.from(target.childNodes || []));
            }
          } else if (record.type === 'characterData') {
            considerText(target && target.parentNode, [target]);
          } else {
            const added = record.addedNodes || [];
            for (let j = 0; j < added.length; j += 1) visitTree(added[j]);
            if (added.length > 0) considerText(target, Array.from(added));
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
    const roots = [];
    eachField(document, (field) => {
      if (holds(field.value)) dot(field, false);
    }, 0, (rootNode) => {
      roots.push(rootNode);
      observe(rootNode);
    });
    roots.forEach((rootNode) => eachTextHolder(rootNode, (element) => dot(element, false)));
    return state.entries.size;
  }

  // Chrome refuses scripts on its own pages and the Web Store; FSB never
  // filled anything there.
  function isRestrictedPageError(error) {
    return /cannot access|cannot be scripted|no tab with id/i.test(String((error && error.message) || error || ''));
  }

  function isGoneTabError(error) {
    return /no tab with id/i.test(String((error && error.message) || error || ''));
  }

  function createSecretRegistry(options) {
    const opts = options || {};
    const ttlMs = Number.isFinite(opts.ttlMs) && opts.ttlMs > 0 ? opts.ttlMs : TTL_MS;
    const now = () => (typeof opts.now === 'function' ? opts.now() : Date.now());
    const setTimer = opts.setTimeout || setTimeout;
    const clearTimer = opts.clearTimeout || clearTimeout;
    const setRepeat = opts.setInterval || setInterval;
    const clearRepeat = opts.clearInterval || clearInterval;
    // tab -> Map(value -> when the tab is next checked for it)
    const tabs = new Map();
    // The tabs being checked now.
    const checking = new Set();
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

    // Values whose time is up: a tab's are checked against its page (they
    // count until it answers); those noted with no tab, or where no page
    // can be checked, go now.
    function prune() {
      const at = now();
      const api = scripting(null);
      let dropped = false;
      tabs.forEach((values, key) => {
        if (checking.has(key)) return;
        const due = [];
        values.forEach((checkAt, value) => { if (checkAt <= at) due.push(value); });
        if (due.length === 0) return;
        if (key === NO_TAB || !api) {
          due.forEach((value) => values.delete(value));
          if (values.size === 0) tabs.delete(key);
          dropped = true;
          return;
        }
        checkTab(api, key, due, at);
      });
      if (dropped) schedule();
    }

    // Asks tabId's page which of due it still shows: those count for ttlMs
    // more, the rest are forgotten. A closed tab forgets everything; a page
    // Chrome keeps scripts off shows nothing; no answer (an error, or none
    // within CHECK_TIMEOUT_MS) asks again after RECHECK_MS. A value noted
    // again meanwhile keeps its new time.
    function checkTab(api, tabId, due, startedAt) {
      checking.add(tabId);
      let timer = null;
      const late = new Promise((resolve) => {
        timer = unref(setTimer(() => resolve({ unknown: true }), CHECK_TIMEOUT_MS));
      });
      const asked = Promise.resolve()
        .then(() => inTopFrame(api, tabId, ['holds', null, due, null]))
        .then((held) => (Array.isArray(held) ? { held } : { unknown: true }), (error) => {
          if (isGoneTabError(error)) return { gone: true };
          return isRestrictedPageError(error) ? { held: [] } : { unknown: true };
        });
      return Promise.race([asked, late]).then((outcome) => {
        clearTimer(timer);
        checking.delete(tabId);
        const values = tabs.get(tabId);
        if (values && outcome.gone) {
          tabs.delete(tabId);
        } else if (values) {
          const shown = new Set(outcome.held || []);
          const at = now();
          due.forEach((value, index) => {
            if (!values.has(value) || values.get(value) > startedAt) return;
            if (outcome.unknown) values.set(value, at + RECHECK_MS);
            else if (shown.has(index)) values.set(value, at + ttlMs);
            else values.delete(value);
          });
          if (values.size === 0) tabs.delete(tabId);
        }
        schedule();
      });
    }

    function schedule() {
      if (expiryTimer !== null) clearTimer(expiryTimer);
      expiryTimer = null;
      let next = Infinity;
      tabs.forEach((values, key) => {
        if (checking.has(key)) return;
        values.forEach((checkAt) => { if (checkAt < next) next = checkAt; });
      });
      if (next !== Infinity) {
        expiryTimer = unref(setTimer(() => {
          expiryTimer = null;
          prune();
          schedule();
        }, Math.max(1000, next - now())));
      }
      if (tabs.size === 0) {
        if (awakeTimer !== null) clearRepeat(awakeTimer);
        awakeTimer = null;
      } else if (awakeTimer === null) {
        awakeTimer = unref(setRepeat(keepAwake, AWAKE_INTERVAL_MS));
      }
    }

    // Values the scrub found in a result from tabId still show there: they
    // count for ttlMs more there (with no tab, on every tab that has them).
    function refresh(tabId, found) {
      if (!found || found.size === 0) return;
      const later = now() + ttlMs;
      const keys = Number.isInteger(tabId) ? [tabId] : Array.from(tabs.keys());
      keys.forEach((key) => {
        const values = tabs.get(key);
        if (!values) return;
        found.forEach((value) => {
          if (values.has(value) && values.get(value) < later) values.set(value, later);
        });
      });
    }

    function tabKey(tabId) {
      return Number.isInteger(tabId) ? tabId : NO_TAB;
    }

    /**
     * Keeps the secret values a fill typed into tabId, counting for TTL_MS
     * from now, then for as long as the tab still shows them.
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
     * null. A value it hid counts for TTL_MS more (refresh).
     */
    function scrub(tabId, value) {
      const matcher = matcherFor(tabId);
      if (!matcher) return value;
      const out = scrubDeep(value, matcher, new Map(), 0, '', null, null);
      refresh(tabId, matcher.found);
      return out;
    }

    /**
     * A page recording's chunks or markers from tabId on their way to the
     * store (utils/page-recorder-host.js), scrubbed as scrub does, string
     * by string: an HTML snapshot, a text node, an attribute or a field's
     * value. The recording's own identity fields (RECORDING_PROTOCOL: node
     * ids, which are strings, and snapshot and stream ids) and its numbers
     * (times, sizes, scroll offsets) are left as they are, so one equal to
     * a short PIN or security code neither gives the value away by its
     * place among the ids nor breaks playback, and does not keep the value
     * alive (refresh) as a hit would.
     */
    function scrubRecording(tabId, value) {
      const matcher = matcherFor(tabId);
      if (!matcher) return value;
      matcher.keepNumbers = true;
      const out = scrubDeep(value, matcher, new Map(), 0, '', null, RECORDING_PROTOCOL);
      refresh(tabId, matcher.found);
      return out;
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
      if (!matcher) return frame;
      const out = scrubFields(frame, (key) => !FRAME_ENVELOPE.has(key), matcher, null);
      refresh(null, matcher.found);
      return out;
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
      const out = scrubFields(body, wanted, matcher, REQUEST_PROTOCOL);
      refresh(null, matcher.found);
      return out;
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
      scrubRecording,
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
    RECHECK_MS,
    MIN_LENGTH,
    MIN_INNER_LENGTH,
    MIN_SPACED_DIGITS,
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
