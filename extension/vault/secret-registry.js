/**
 * The secret values FSB filled into each tab, as the service worker keeps
 * them: self.fsbSecretRegistry.
 *
 * Every fill that types a password, a one-time code, a card number, a
 * card security code or a card PIN into a tab notes those values here,
 * with the origin of the page it fills (note, noteFillMessage):
 * vault/vault-fill.js before each fill it sends (MCP's fills, the typed
 * sheet, autopilot's card tools), background.js sendMessageWithRetry, for
 * any fill message it delivers, and autopilot's own sign-in (background.js
 * fillCredentialsOnPageDirect). They live in this worker's memory only,
 * never in storage, a log or a reply, until the tab closes or the vault is
 * reset, whatever the tab shows meanwhile: a page can take a value away
 * and show it again (Back to a page Chrome kept, a checkout step that
 * redraws its fields, a field that shows the last four until it is
 * focused), so whether a page shows a value now says nothing about later.
 * A tab Chrome replaces with another hands its values on. A value noted
 * with no tab goes TTL_MS after its note. The worker is kept awake while
 * it holds any, so they are not lost to an idle stop; a stop for any other
 * reason (an update, Chrome closing) forgets them.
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
 * an object in it are scrubbed all through). Each pass is linear in the
 * size of what it scrubs.
 *
 * Page recordings (utils/page-recorder-host.js) keep every chunk and
 * marker a recorded tab sends only as scrubRecording leaves it: the same
 * rules, string by string, with the recording's own node ids, snapshot and
 * stream ids, and its numbers (times, sizes, scroll offsets) left alone.
 *
 * A select_text_range result reaches the worker with the whole text of the
 * element it selected in, which the worker takes out at once
 * (scrubSelection: background.js sendMessageWithRetry, ai/tool-executor.js):
 * where that text shows a value, the selection reads as HIDDEN, whatever
 * piece of it the offsets picked.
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
 * stays changed. set_attribute may not change the type, style or value
 * attribute of such a field (attributeWriteRefusal: vault_field_protected).
 *
 * A page call carries values into a page only where FSB filled them: the
 * values filled into that tab on the origin its top frame shows now, and
 * the long values filled into another tab on that same origin. A page of
 * any other origin is sent none, so it is not called at all. The call
 * goes to the very document Chrome names as the tab's top frame
 * (webNavigation.getFrame's documentId), in the content scripts' world,
 * for the length of that one call, and does nothing in a page of another
 * origin. The scrub itself, in this worker, uses every live value.
 */
(function initSecretRegistry(root) {
  'use strict';

  const HIDDEN = '[hidden]';
  const CIRCULAR = '[circular]';
  // How long a value noted with no tab counts. A tab's values count until
  // the tab closes.
  const TTL_MS = 30 * 60 * 1000;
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
  // plain, backslash-escaped (inside a JSON string), or an HTML entity. A
  // run of backslashes is taken whole only from its start, and from inside
  // it only by its last three, so each place in a string costs the same
  // however long a run of backslashes is.
  const QUOTE_SOURCE = /(?<!\\)\\+["'`]|\\{0,3}["'`]|&quot;|&#0*3[49];|&#[xX]0*2[27];|&apos;/.source;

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
    const innerForms = new Set();
    const shortForms = new Set();
    exactValues.forEach((value) => {
      formsOf(value).forEach((form) => {
        exact.add(form);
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
      inner,
      // Long values cut short: card numbers are walked with their
      // separators, everything else as it is.
      cutForms: inner.filter((form) => !cardSet.has(form)),
      digits: cards,
      spaced: cards.map(spacedDigits),
      codes: new Set(codes),
      longestCode: codes.reduce((most, code) => Math.max(most, code.length), 0),
      quoted: standAlone.length > 0
        ? new RegExp('(' + QUOTE_SOURCE + ')(' + standAlone.join('|') + ')\\1', 'g')
        : null,
      jsonNumber: shortDigits.length > 0
        ? new RegExp('([\\[,:]\\s*)(' + shortDigits.join('|') + ')(?=\\s*(?:[,\\]}]|$))', 'g')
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
    for (let i = 0; i < matcher.spaced.length; i += 1) out = out.replace(matcher.spaced[i], HIDDEN);
    for (let i = 0; i < matcher.cutForms.length; i += 1) out = hideCut(out, matcher.cutForms[i], false, atEnd);
    for (let i = 0; i < matcher.digits.length; i += 1) out = hideCut(out, matcher.digits[i], true, atEnd);
    if (matcher.quoted) out = out.replace(matcher.quoted, (_match, quote) => quote + HIDDEN + quote);
    if (jsonLike && matcher.jsonNumber) {
      const quoteAt = jsonQuotes(out);
      out = out.replace(matcher.jsonNumber, (_match, lead, _digits, at) => {
        const quote = quoteAt(at);
        return lead + quote + HIDDEN + quote;
      });
    }
    return out;
  }

  // For places in text asked in order, the quote a JSON string standing
  // there would open with: the nearest quote before it, escaped as deep as
  // that one is (JSON written inside a JSON string, once or twice over), a
  // plain one otherwise. One walk forward over text in all, however many
  // places are asked, so a long array of numbers costs no more than its
  // length.
  function jsonQuotes(text) {
    let next = text.indexOf('"');
    let last = -1;
    let quote = '"';
    return (at) => {
      if (next >= 0 && next <= at) {
        while (next >= 0 && next <= at) {
          last = next;
          next = text.indexOf('"', next + 1);
        }
        // Counted to four at most: only one or three escape it.
        let slashes = 0;
        while (slashes < 4 && last - slashes > 0 && text[last - slashes - 1] === '\\') slashes += 1;
        quote = (slashes === 1 || slashes === 3 ? '\\'.repeat(slashes) : '') + '"';
      }
      return last < 0 ? '"' : quote;
    };
  }

  // A code written whole with single spaces or hyphens between its digits
  // ("482 913"), as a page's own formatting of a code field writes it: at
  // most twice as long as the longest code, which is checked first.
  function spacedCodeOf(trimmed, matcher) {
    if (matcher.codes.size === 0 || trimmed.length > 2 * matcher.longestCode
        || !/^\d(?:[ -]?\d)+$/.test(trimmed)) return null;
    const digits = trimmed.replace(/[ -]/g, '');
    return matcher.codes.has(digits) ? digits : null;
  }

  function scrubText(text, matcher) {
    if (text.length < MIN_LENGTH) return text;
    const trimmed = text.trim();
    if (matcher.exact.has(text) || matcher.exact.has(trimmed) || spacedCodeOf(trimmed, matcher)) return HIDDEN;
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
   *   'protects'  whether the field selector names holds one of values.
   * origin, when given, is the origin the worker sent values for: in a
   * page of any other origin the call does nothing (0, or false).
   * A field or a text node holds a value as scrub would find it: the whole
   * value (a code also with spaces or hyphens between its digits), or a
   * long one inside it (a card number also with those between its digits).
   * An element's text shows a long value when its innermost element
   * holding it does (a value spread over several children counts for
   * their parent), a short one when a text node is that value whole.
   * Open and closed shadow roots and same-origin frames are searched too.
   */
  function secretFieldsInPage(operation, token, values, selector, origin) {
    const STATE_KEY = '__fsbSecretCaptureMasks';
    const PROPERTY = '-webkit-text-security';
    // Elements whose text is never drawn as text, or is a field's own.
    const SILENT = /^(HEAD|SCRIPT|STYLE|NOSCRIPT|TEMPLATE|TITLE|TEXTAREA|INPUT|SELECT|OPTION)$/;
    let here = null;
    try {
      here = globalThis.location ? globalThis.location.origin : null;
    } catch (_error) {
      here = null;
    }
    const elsewhere = typeof origin === 'string' && origin !== '' && typeof here === 'string' && here !== origin;
    const list = Array.isArray(values) && !elsewhere ? values.filter((value) => typeof value === 'string' && value.length >= 3) : [];
    const isNumber = (value) => /^\d+$/.test(value);
    function whole(text, value) {
      if (typeof text !== 'string') return false;
      const trimmed = text.trim();
      if (text === value || trimmed === value) return true;
      return value.length >= 6 && isNumber(value) && trimmed.length <= 2 * value.length
        && /^\d(?:[ -]?\d)+$/.test(trimmed) && trimmed.replace(/[ -]/g, '') === value;
    }
    function inside(text, value, digits) {
      if (value.length < 6) return false;
      if (text.indexOf(value) >= 0) return true;
      return value.length >= 12 && isNumber(value) && digits().indexOf(value) >= 0;
    }
    // Whether text holds one of the values, whole or inside it.
    function holds(text) {
      if (typeof text !== 'string' || text.length < 3) return false;
      let stripped = null;
      const digits = () => (stripped === null ? (stripped = text.replace(/[\s-]/g, '')) : stripped);
      for (let i = 0; i < list.length; i += 1) if (whole(text, list[i]) || inside(text, list[i], digits)) return true;
      return false;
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
    // element).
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
        if (element) visit(element);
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
      if (list.length === 0) return false;
      let field = null;
      try {
        const fsb = globalThis.FSB;
        if (fsb && typeof fsb.parseNameSelector === 'function') {
          const name = fsb.parseNameSelector(selector);
          if (name !== null) {
            const bound = fsb.bindTargetByName(name, 'setAttribute');
            if (!bound || !bound.ok) {
              return bound && { success: false, errorCode: bound.errorCode, error: bound.error, candidateCount: bound.candidateCount };
            }
            if (isField(bound.element) && holds(bound.element.value)) return true;
            return { bound: bound.bound };
          }
        }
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

  // The origin of an http(s) URL or origin, or null. A blob: URL an http(s)
  // page made (blob:https://shop.example/...) names a document that page
  // built, which carries the page's origin.
  function originOf(url) {
    if (typeof url !== 'string' || url === '') return null;
    try {
      const parsed = new URL(url);
      if (parsed.protocol === 'http:' || parsed.protocol === 'https:') return parsed.origin;
      return parsed.protocol === 'blob:' && /^https?:\/\//.test(parsed.origin) ? parsed.origin : null;
    } catch (_error) {
      return null;
    }
  }

  function createSecretRegistry(options) {
    const opts = options || {};
    const ttlMs = Number.isFinite(opts.ttlMs) && opts.ttlMs > 0 ? opts.ttlMs : TTL_MS;
    const now = () => (typeof opts.now === 'function' ? opts.now() : Date.now());
    const setTimer = opts.setTimeout || setTimeout;
    const clearTimer = opts.clearTimeout || clearTimeout;
    const setRepeat = opts.setInterval || setInterval;
    const clearRepeat = opts.clearInterval || clearInterval;
    // tab -> Map(value -> { origins, anyOrigin, until }): the origins of the
    // pages it was filled into (anyOrigin when a note named none), and when
    // it goes (Infinity for a tab's: they go with the tab).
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

    // Values noted with no tab whose time is up go now. A tab's values are
    // never forgotten by time or by what the page shows.
    function prune() {
      const values = tabs.get(NO_TAB);
      if (!values) return;
      const at = now();
      let dropped = false;
      values.forEach((entry, value) => {
        if (entry.until <= at) {
          values.delete(value);
          dropped = true;
        }
      });
      if (values.size === 0) tabs.delete(NO_TAB);
      if (dropped) schedule();
    }

    function schedule() {
      if (expiryTimer !== null) clearTimer(expiryTimer);
      expiryTimer = null;
      let next = Infinity;
      const loose = tabs.get(NO_TAB);
      if (loose) loose.forEach((entry) => { if (entry.until < next) next = entry.until; });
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

    function tabKey(tabId) {
      return Number.isInteger(tabId) ? tabId : NO_TAB;
    }

    function addEntry(values, value, origins, anyOrigin, until) {
      const entry = values.get(value) || { origins: new Set(), anyOrigin: false, until: 0 };
      origins.forEach((site) => entry.origins.add(site));
      if (anyOrigin) entry.anyOrigin = true;
      if (until > entry.until) entry.until = until;
      values.set(value, entry);
    }

    /**
     * Keeps the secret values a fill typed into tabId, on a page of origin
     * (the fill's expectedOrigin), until the tab closes or the vault is
     * reset (TTL_MS from now with no tab). Values that are not strings, or
     * shorter than MIN_LENGTH, are left out; a number written with spaces
     * or hyphens is kept as its digits too. A note that names no origin (no
     * caller in FSB) lets its own tab's page calls carry the values into a
     * page of any origin.
     * @param {number} tabId
     * @param {Array<string>|string} values
     * @param {string} [origin]
     */
    function note(tabId, values, origin) {
      const list = Array.isArray(values) ? values : [values];
      const key = tabKey(tabId);
      const site = originOf(origin);
      const until = key === NO_TAB ? now() + ttlMs : Infinity;
      let added = false;
      list.forEach((raw) => {
        if (typeof raw !== 'string' && typeof raw !== 'number') return;
        const value = String(raw);
        const forms = [value];
        if (/^[\d\s-]+$/.test(value)) forms.push(value.replace(/[\s-]/g, ''));
        forms.forEach((form) => {
          if (form.length < MIN_LENGTH) return;
          if (!tabs.has(key)) tabs.set(key, new Map());
          addEntry(tabs.get(key), form, site ? [site] : [], !site, until);
          added = true;
        });
      });
      if (added) schedule();
    }

    /**
     * Notes the secrets of a fill message on its way to tabId's content
     * script ({ action: 'executeAction', tool: 'fillCredentialFields' or
     * 'fillPaymentFields', params }), on the origin it fills
     * (params.expectedOrigin); any other message is left alone.
     */
    function noteFillMessage(tabId, message) {
      if (!message || typeof message !== 'object' || message.action !== 'executeAction') return;
      const names = Object.prototype.hasOwnProperty.call(FILL_SECRET_PARAMS, message.tool) ? FILL_SECRET_PARAMS[message.tool] : null;
      const params = message.params;
      if (!names || !params || typeof params !== 'object') return;
      note(tabId, names.map((name) => params[name]), params.expectedOrigin);
    }

    function forgetTab(tabId) {
      if (tabs.delete(tabKey(tabId))) schedule();
    }

    // Chrome put the tab addedTabId in the place of removedTabId: the
    // values go with it.
    function replaceTab(addedTabId, removedTabId) {
      const values = Number.isInteger(removedTabId) ? tabs.get(removedTabId) : null;
      if (!values || !Number.isInteger(addedTabId)) {
        forgetTab(removedTabId);
        return;
      }
      tabs.delete(removedTabId);
      if (!tabs.has(addedTabId)) tabs.set(addedTabId, new Map());
      const into = tabs.get(addedTabId);
      values.forEach((entry, value) => addEntry(into, value, entry.origins, entry.anyOrigin, entry.until));
      schedule();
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
      tabs.forEach((values) => values.forEach((_entry, value) => {
        all.add(value);
        if (value.length >= MIN_INNER_LENGTH) inner.add(value);
      }));
      if (!Number.isInteger(tabId)) return [Array.from(all), Array.from(inner)];
      const exact = new Set(inner);
      [tabs.get(tabId), tabs.get(NO_TAB)].forEach((values) => {
        if (values) values.forEach((_entry, value) => exact.add(value));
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

    /**
     * A select_text_range result from tabId (content/actions.js
     * selectTextRange) as the worker takes it from the page: the text of
     * the element it selected in (containerText, sent for this check
     * alone) is taken out, and the selected text reads as HIDDEN when that
     * text, or the selection itself, holds a value scrub would hide there.
     * Offsets can pick any piece of a value, down to one character, so no
     * rule about pieces could find them: a selection in an element whose
     * text shows a filled value is hidden whole, as get_text on that
     * element is. Any other result is returned as it is.
     */
    function scrubSelection(tabId, response) {
      if (!response || typeof response !== 'object' || Array.isArray(response)
          || !Object.prototype.hasOwnProperty.call(response, 'containerText')) return response;
      const copy = Object.assign({}, response);
      const texts = [].concat(copy.containerText, copy.selectedText).filter((text) => typeof text === 'string');
      delete copy.containerText;
      if (typeof copy.selectedText === 'string' && copy.selectedText !== '' && scrub(tabId, texts) !== texts) {
        copy.selectedText = HIDDEN;
      }
      return copy;
    }

    /**
     * A page recording's chunks or markers from tabId on their way to the
     * store (utils/page-recorder-host.js), scrubbed as scrub does, string
     * by string: an HTML snapshot, a text node, an attribute or a field's
     * value. The recording's own identity fields (RECORDING_PROTOCOL: node
     * ids, which are strings, and snapshot and stream ids) and its numbers
     * (times, sizes, scroll offsets) are left as they are, so one equal to
     * a short PIN or security code neither gives the value away by its
     * place among the ids nor breaks playback. Scrubbing changes nothing
     * in the record: a value counts until its tab closes, as with scrub.
     */
    function scrubRecording(tabId, value) {
      const matcher = matcherFor(tabId);
      if (!matcher) return value;
      matcher.keepNumbers = true;
      return scrubDeep(value, matcher, new Map(), 0, '', null, RECORDING_PROTOCOL);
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
      return scrubFields(frame, (key) => !FRAME_ENVELOPE.has(key), matcher, null);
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

    // Whether any value could count on a page of tabId: its own, or a long
    // one filled into another tab.
    function mayHoldFor(tabId) {
      prune();
      let any = false;
      tabs.forEach((values, key) => {
        if (any) return;
        if (key === tabId || key === NO_TAB) any = values.size > 0;
        else values.forEach((_entry, value) => { if (value.length >= MIN_INNER_LENGTH) any = true; });
      });
      return any;
    }

    // The values a page call may carry into tabId's top frame while it
    // shows a page of origin: those filled into this tab on that origin (or
    // noted with none), and those of MIN_INNER_LENGTH or more filled into
    // another tab on that origin.
    function pageValues(tabId, origin) {
      prune();
      const out = [];
      tabs.forEach((values, key) => values.forEach((entry, value) => {
        const onOrigin = origin !== null && entry.origins.has(origin);
        const counts = key === tabId
          ? onOrigin || entry.anyOrigin
          : onOrigin && (key === NO_TAB || value.length >= MIN_INNER_LENGTH);
        if (counts && out.indexOf(value) < 0) out.push(value);
      }));
      return out;
    }

    // The page tabId's top frame shows now: its origin (null for one that
    // is neither http(s) nor an http(s) page's blob:) and Chrome's id for
    // that document (null where Chrome gives none); null when no API can
    // tell. Rejects as Chrome does for a tab that is gone.
    async function topDocument(tabId) {
      const api = chromeApi();
      const nav = api && api.webNavigation;
      if (nav && typeof nav.getFrame === 'function') {
        const frame = await nav.getFrame({ tabId, frameId: 0 });
        if (frame && typeof frame.url === 'string') {
          return { origin: originOf(frame.url), documentId: typeof frame.documentId === 'string' && frame.documentId ? frame.documentId : null };
        }
      }
      const tabsApi = api && api.tabs;
      if (tabsApi && typeof tabsApi.get === 'function') {
        const tab = await tabsApi.get(tabId);
        if (tab && typeof tab.url === 'string') return { origin: originOf(tab.url), documentId: null };
      }
      return null;
    }

    // What a page call on tabId carries, and where to: { values, origin,
    // documentId }, or null when FSB filled nothing that counts on the
    // page the tab shows (a page of another origin, or a tab that is gone).
    // Rejects when the page cannot be told.
    async function pagePlan(tabId) {
      if (!Number.isInteger(tabId) || !mayHoldFor(tabId)) return null;
      let page = null;
      try {
        page = await topDocument(tabId);
      } catch (error) {
        if (isGoneTabError(error)) return null;
        throw error;
      }
      if (!page) throw new Error('FSB could not tell which page the tab shows');
      const values = pageValues(tabId, page.origin);
      return values.length > 0 ? { values, origin: page.origin, documentId: page.documentId } : null;
    }

    // Runs secretFieldsInPage in the tab's top frame: the document
    // documentId names when given, so values meant for one page never
    // reach the next one the tab loads.
    function inTopFrame(scriptingApi, tabId, args, documentId) {
      const target = documentId ? { tabId, documentIds: [documentId] } : { tabId, frameIds: [0] };
      return scriptingApi.executeScript({
        target,
        world: 'ISOLATED',
        func: secretFieldsInPage,
        args,
      }).then((results) => (Array.isArray(results) && results[0] ? results[0].result : null));
    }

    /**
     * Before a screenshot of tabId: draws every field holding a value that
     * counts on the page it shows as dots, and keeps dotting the fields the
     * page puts in until unmaskAfterCapture. Resolves a token for it (token,
     * when given, from an earlier pass of the same capture), or null when
     * there is nothing to hide there. Rejects when the page could not be
     * reached or told for any reason but being one Chrome keeps scripts
     * off, so the capture can be refused instead of showing a value.
     */
    async function maskForCapture(tabId, scriptingApi, token) {
      if (!Number.isInteger(tabId) || tabs.size === 0) return token || null;
      const plan = await pagePlan(tabId);
      if (!plan) return token || null;
      const api = scripting(scriptingApi);
      if (!api) throw new Error('FSB could not reach the page to hide the values it filled');
      if (!token) {
        maskCount += 1;
        token = 'fsb-secret-mask-' + now().toString(36) + '-' + maskCount;
      }
      try {
        await inTopFrame(api, tabId, ['mask', token, plan.values, null, plan.origin], plan.documentId);
      } catch (error) {
        if (isRestrictedPageError(error)) return null;
        throw error;
      }
      return token;
    }

    /**
     * Right after a screenshot of tabId taken under token: how many fields
     * hold a value that counts on the page it shows without the dots (so
     * the picture may show it and is to be taken again), dotting them too.
     * Rejects when the page could not be asked, so the picture can be
     * withheld.
     */
    async function recheckAfterCapture(tabId, token, scriptingApi) {
      if (!token || !Number.isInteger(tabId) || tabs.size === 0) return 0;
      const plan = await pagePlan(tabId);
      if (!plan) return 0;
      const api = scripting(scriptingApi);
      if (!api) throw new Error('FSB could not reach the page to check the values it filled');
      try {
        return Number(await inTopFrame(api, tabId, ['verify', token, plan.values, null, plan.origin], plan.documentId)) || 0;
      } catch (error) {
        if (isRestrictedPageError(error)) return 0;
        throw error;
      }
    }

    /** Puts back what maskForCapture changed (it carries no value); never rejects. */
    async function unmaskAfterCapture(tabId, token, scriptingApi) {
      const api = scripting(scriptingApi);
      if (!token || !api || !Number.isInteger(tabId)) return 0;
      try {
        return Number(await inTopFrame(api, tabId, ['unmask', token, null, null, null], null)) || 0;
      } catch (_error) {
        return 0;
      }
    }

    /**
     * Why set_attribute may not set `attribute` on the field `selector`
     * names in tabId, or null when it may: the type, style and value
     * attributes of a field holding a value FSB filled stay as they are
     * while it holds it (vault_field_protected). For a visible name, onBound
     * receives the checked ref to use for this write.
     */
    async function attributeWriteRefusal(tabId, selector, attribute, scriptingApi, onBound) {
      const name = String(attribute || '').trim().toLowerCase();
      if (!GUARDED_ATTRIBUTES.test(name) || !Number.isInteger(tabId) || tabs.size === 0) return null;
      const byName = typeof selector === 'string' && /^\s*text\s*=/i.test(selector);
      const unverified = () => byName ? {
        success: false, errorCode: 'BIND_NOT_FOUND', hadEffect: false,
        error: 'Could not check this named field. Take a fresh get_page_snapshot and retry with its ref.',
      } : null;
      const api = scripting(scriptingApi);
      if (!api) return unverified();
      let checked;
      try {
        const plan = await pagePlan(tabId);
        if (!plan) return null;
        checked = await inTopFrame(api, tabId, ['protects', null, plan.values, String(selector || ''), plan.origin], plan.documentId);
      } catch (_error) {
        return unverified();
      }
      if (checked !== true) {
        if (!byName) return null;
        if (checked && checked.success === false) return checked;
        if (typeof checked?.bound?.ref !== 'string' || typeof onBound !== 'function') return unverified();
        // Dispatch by the checked ref so a re-render cannot redirect the write.
        onBound(checked.bound);
        return null;
      }
      return {
        success: false,
        errorCode: 'vault_field_protected',
        hadEffect: false,
        error: 'This field holds a value FSB filled from the vault, so its ' + name
          + ' attribute stays as it is while it holds that value; nothing was changed',
      };
    }

    /**
     * The values the scrub counts on tabId, for this file's tests; nothing
     * else reads them.
     */
    function valuesForPage(tabId) {
      return liveValues(tabId)[0];
    }

    return Object.freeze({
      note,
      noteFillMessage,
      forgetTab,
      replaceTab,
      clear,
      hasAny,
      scrub,
      scrubFrame,
      scrubRequest,
      scrubRecording,
      scrubSelection,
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
    MIN_SPACED_DIGITS,
    FILL_SECRET_PARAMS,
    createSecretRegistry,
    secretFieldsInPage,
  });

  root.FsbSecretRegistry = api;
  root.fsbSecretRegistry = createSecretRegistry();

  // A closed tab's values go with it, and a tab Chrome replaces hands them
  // on. Registered as this file loads, at the worker's top level, so the
  // events wake the worker.
  try {
    const tabEvents = root.chrome && root.chrome.tabs;
    if (tabEvents && tabEvents.onRemoved && typeof tabEvents.onRemoved.addListener === 'function') {
      tabEvents.onRemoved.addListener((tabId) => root.fsbSecretRegistry.forgetTab(tabId));
    }
    if (tabEvents && tabEvents.onReplaced && typeof tabEvents.onReplaced.addListener === 'function') {
      tabEvents.onReplaced.addListener((addedTabId, removedTabId) => root.fsbSecretRegistry.replaceTab(addedTabId, removedTabId));
    }
  } catch (_error) { /* no tabs API here */ }

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : self);
