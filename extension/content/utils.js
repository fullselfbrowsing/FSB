// content/utils.js -- FSB Utility Functions
// Basic utility functions used across all content modules.
// Depends on: content/init.js (window.FSB namespace, __FSB_SKIP_INIT__ guard)

(function() {
  if (window.__FSB_SKIP_INIT__) return;

  const FSB = window.FSB;
  const logger = FSB.logger;

  // currentSessionId is now FSB.sessionId (initialized in init.js)

  /**
   * Safely extract className as a string from any element.
   * SVG elements have className as SVGAnimatedString (object), not a string.
   * Calling string methods on it throws TypeError and crashes the content script.
   * @param {Element} element - DOM element
   * @returns {string} The className as a plain string
   */
  function getClassName(element) {
    if (!element) return '';
    const cn = element.className;
    if (typeof cn === 'string') return cn;
    if (cn && typeof cn.baseVal === 'string') return cn.baseVal;
    return '';
  }

  /**
   * Strip invisible Unicode control/bidirectional characters from a string.
   * Gmail and other apps embed chars like U+202A (LRE), U+202C (PDF) in aria-labels
   * (e.g., "Send \u202a(Cmd+Enter)\u202c") which break CSS selector matching.
   * @param {string} str - Input string
   * @returns {string} Cleaned string with control chars removed
   */
  function stripUnicodeControl(str) {
    if (!str) return str;
    // U+200B-200F: zero-width/directional marks
    // U+202A-202E: bidirectional embedding/override/pop
    // U+2060-2069: word joiner, invisible separators, bidi isolates
    // U+FEFF: byte order mark / zero-width no-break space
    // U+00AD: soft hyphen
    return str.replace(/[\u200B-\u200F\u202A-\u202E\u2060-\u2069\uFEFF\u00AD]/g, '');
  }

  /**
   * Find an element by matching its aria-label after stripping Unicode control chars.
   * Fallback for when document.querySelector() fails because the selector contains
   * clean text but the actual DOM attribute has invisible Unicode chars (or vice versa).
   * @param {string} selectorStr - The full CSS selector string containing aria-label
   * @returns {Element|null} Matching element or null
   */
  function findElementByNormalizedAriaLabel(selectorStr) {
    // Extract the aria-label value and operator from the selector
    // Supports: [aria-label="..."], [aria-label*="..."], [aria-label^="..."], [aria-label$="..."]
    const match = selectorStr.match(/\[aria-label([*^$]?)=["'](.+?)["']\]/);
    if (!match) return null;

    const operator = match[1];
    const searchValue = stripUnicodeControl(match[2]).trim().toLowerCase();
    if (!searchValue) return null;

    // Also extract any tag name prefix (e.g., "button" from "button[aria-label...]")
    const tagMatch = selectorStr.match(/^([a-zA-Z]+)\[aria-label/);
    const tagFilter = tagMatch ? tagMatch[1].toUpperCase() : null;

    const candidates = document.querySelectorAll('[aria-label]');
    for (const el of candidates) {
      if (tagFilter && el.tagName !== tagFilter) continue;
      const raw = el.getAttribute('aria-label');
      const cleaned = stripUnicodeControl(raw).trim().toLowerCase();
      let matches = false;
      switch (operator) {
        case '*': matches = cleaned.includes(searchValue); break;
        case '^': matches = cleaned.startsWith(searchValue); break;
        case '$': matches = cleaned.endsWith(searchValue); break;
        default:  matches = cleaned === searchValue; break;
      }
      if (matches) return el;
    }
    return null;
  }

  /**
   * Check if an element belongs to the FSB overlay (crossing shadow DOM boundaries).
   * element.closest() does NOT cross shadow DOM boundaries, so we also check getRootNode().
   * @param {Element} el - DOM element to check
   * @returns {boolean} True if element is part of the FSB overlay
   */
  const FSB_HOST_IDS = new Set([
    'fsb-progress-host',
    'fsb-viewport-glow-host',
    'fsb-action-glow-host',
    'fsb-inspector-overlay',
    'fsb-inspector-panel',
    'fsb-inspector-indicator'
  ]);

  function isFsbElement(el) {
    if (!el) return false;
    if (FSB_HOST_IDS.has(el.id)) return true;
    if (el.hasAttribute?.('data-fsb-id')) return true;
    // Walk up to check if any ancestor is an FSB host
    if (el.closest) {
      for (const id of FSB_HOST_IDS) {
        if (el.closest(`#${id}`)) return true;
      }
    }
    // Check shadow DOM boundary - element may be inside a shadow root whose host is FSB
    const root = el.getRootNode?.();
    if (root && root !== document && root.host && FSB_HOST_IDS.has(root.host.id)) return true;
    return false;
  }

  /**
   * Return an element's shadow root, closed ones included. chrome.dom gives
   * extension content scripts access to closed roots; without it only open
   * roots are visible.
   * @param {Element} element
   * @returns {ShadowRoot|null}
   */
  function openOrClosedShadowRoot(element) {
    if (!element) return null;
    try {
      const root = globalThis.chrome?.dom?.openOrClosedShadowRoot?.(element);
      if (root) return root;
    } catch (_error) {
      // chrome.dom accepts HTML elements only.
    }
    return element.shadowRoot || null;
  }

  /**
   * document.elementFromPoint stops at the outermost shadow host. Follow the
   * point into each shadow root to the element that is actually under it.
   * @param {number} x - Viewport x
   * @param {number} y - Viewport y
   * @returns {Element|null}
   */
  function deepElementFromPoint(x, y) {
    let hit = document.elementFromPoint(x, y);
    let root = openOrClosedShadowRoot(hit);
    while (root) {
      const inner = root.elementFromPoint(x, y);
      if (!inner || inner === hit) break;
      hit = inner;
      root = openOrClosedShadowRoot(hit);
    }
    return hit;
  }

  /**
   * Node.contains() stops at shadow boundaries. Walk up the composed tree
   * instead, treating slotted content as inside the slot that shows it.
   * @param {Node} ancestor
   * @param {Node} node
   * @returns {boolean}
   */
  function composedContains(ancestor, node) {
    for (let current = node; current; current = current.assignedSlot || current.parentNode || current.host) {
      if (current === ancestor) return true;
    }
    return false;
  }

  /**
   * PERF: Lightweight shallow object equality check.
   * Replaces JSON.stringify(a) !== JSON.stringify(b) for small flat objects
   * like interactionState and attributes. Avoids full serialization overhead.
   */
  function shallowEqual(a, b) {
    if (a === b) return true;
    if (!a || !b) return false;
    if (typeof a !== 'object' || typeof b !== 'object') return a === b;
    const keysA = Object.keys(a);
    const keysB = Object.keys(b);
    if (keysA.length !== keysB.length) return false;
    for (let i = 0; i < keysA.length; i++) {
      const key = keysA[i];
      if (a[key] !== b[key]) return false;
    }
    return true;
  }

  // ---- Values FSB's own page reads hide -------------------------------------
  // Fields FSB filled from the vault with a secret (a password, a one-time
  // code, a card number, a security code), and every password box, read as
  // HIDDEN_VALUE in what FSB reads off the page: its snapshots (values,
  // attributes and the HTML they copy), get_text, get_attribute, the text
  // type_text reports back, the states action results carry, MCP's change
  // report, triggers and the forms in the page context. This record, not
  // how the field looks, is what marks a filled field, so it stays hidden
  // after the page turns a password box into a text field.
  // Some Show password buttons put a new field in the old one's place
  // instead (Vue's v-if, a Svelte {#if} block, a clone of the field), and
  // the page copies the value into it. So the values FSB filled on this
  // page are kept here too, with the value each filled field holds now
  // (an edit, the user's or FSB's own typing, replaces the field's earlier
  // one), and a field the page gives one counts as filled from the
  // moment FSB meets it (holdsKey). A field that holds one only because it
  // was typed into (the user's typing, FSB's, a fill of the username) reads
  // as hidden while it holds it, and what it holds afterwards is not
  // followed, so other fields do not turn hidden through it (typedHere).
  // The page holds those values anyway; they go with this document.
  // A password box FSB has seen stays secret after the page makes it a text
  // field, so a password the user typed is not read back either, and the
  // value it holds now is followed the same way, into a field that only
  // reads as hidden, as the box does.
  // Every filled secret field is also drawn as dots (-webkit-text-security),
  // password boxes included, and so is a field that takes over a filled
  // value, as soon as it appears (watchFilledValues); before a screenshot
  // FSB draws the dots again on all of them (maskFilledSecrets), so a
  // screenshot shows none of them, even after a page's own Show password
  // button. FSB will not change the type, style or value attribute of a
  // filled field while it holds a value (attributeWriteRefusal). The page's
  // own scripts can still read the values and undo the dots, and a value
  // the page copies into anything but a field is not hidden there.
  const HIDDEN_VALUE = '[hidden]';
  const filledSecrets = new WeakSet();
  // Shared with MCP's change report, which runs in this world as well and
  // may meet a password box before this script is loaded.
  const seenPasswordBoxes = window.__fsbSeenPasswordBoxes instanceof WeakSet
    ? window.__fsbSeenPasswordBoxes
    : (window.__fsbSeenPasswordBoxes = new WeakSet());
  // The values followed into other fields, by followKey: those of filled
  // fields, and those of password boxes FSB has seen (shared with the
  // change report, as the boxes are). Each counts the fields whose latest
  // value it is; a value FSB filled is kept for the life of the document
  // (Infinity).
  const filledKeys = new Map();
  const seenKeys = window.__fsbSeenPasswordValues instanceof Map
    ? window.__fsbSeenPasswordValues
    : (window.__fsbSeenPasswordValues = new Map());
  // Each followed field's latest value: { keys, key }.
  const latestKeyOf = new WeakMap();
  // Values shorter than this are not followed into other fields: one box
  // of a split one-time code holds a single digit.
  const MIN_FOLLOWED_LENGTH = 3;
  // A number needs this many digits to be followed into any field. A
  // security code, a short PIN or a quantity would too often match an
  // unrelated field on the page, so a shorter number is followed only into
  // a field that takes the place of the field holding it (takesPlaceOf).
  const MIN_FOLLOWED_DIGITS = 6;
  // The fields that hold a shorter number, newest last: { field, parent,
  // id, name, key, keys }, field and parent held weakly. A swap-type Show
  // password button takes the old field out of the page as it puts the
  // new one in, under the same id or name, or in the same parent.
  const shortHolders = [];
  const shortHolderOf = new WeakMap();
  const MAX_SHORT_HOLDERS = 32;
  // The value each ordinary field last got through its own input event
  // (typedHere), and the ones FSB draws as dots only while they hold a
  // filled value they were typed into.
  const typedValues = new WeakMap();
  const chanceMasked = new WeakSet();
  // The masked fields, held weakly, so the dots can be drawn again.
  const maskedFields = [];
  const maskedSet = new WeakSet();

  function isValueField(element) {
    const tag = String(element.tagName || '').toUpperCase();
    return tag === 'INPUT' || tag === 'TEXTAREA';
  }

  // A value made of digits, spaces and dashes (a card number a page spaces
  // out, a code) as its digits alone; null for any other value.
  function digitsOf(value) {
    return /^[\d\s-]+$/.test(value) ? value.replace(/[\s-]/g, '') : null;
  }

  function isPasswordBox(element) {
    return String(element.tagName || '').toUpperCase() === 'INPUT'
      && String(element.type || '').toLowerCase() === 'password';
  }

  // The key a value is followed by, or null for one too short to follow. A
  // number goes by its digits alone, so a card number the page spaces out
  // still matches.
  function followKey(value) {
    if (typeof value !== 'string' || value.length < MIN_FOLLOWED_LENGTH) return null;
    const digits = digitsOf(value);
    if (digits === null) return '=' + value;
    return digits.length >= MIN_FOLLOWED_DIGITS ? '#' + digits : null;
  }

  // The key of a number too short for followKey, or null.
  function shortNumberKey(value) {
    if (typeof value !== 'string' || value.length < MIN_FOLLOWED_LENGTH) return null;
    const digits = digitsOf(value);
    return digits !== null && digits.length >= MIN_FOLLOWED_LENGTH && digits.length < MIN_FOLLOWED_DIGITS
      ? '#' + digits : null;
  }

  function forgetShortHolder(record) {
    const at = shortHolders.indexOf(record);
    if (at >= 0) shortHolders.splice(at, 1);
    const field = record.field.deref();
    if (field && shortHolderOf.get(field) === record) shortHolderOf.delete(field);
  }

  // Keeps where a followed field holding a short number sits.
  function followShortNumber(element, keys) {
    const key = shortNumberKey(element.value);
    const record = shortHolderOf.get(element);
    if (key === null) {
      if (record) forgetShortHolder(record);
      return;
    }
    if (record) {
      record.key = key;
      record.keys = keys;
    } else {
      if (typeof WeakRef !== 'function') return;
      const parent = element.parentNode || null;
      const next = {
        field: new WeakRef(element),
        parent: parent && typeof parent === 'object' ? new WeakRef(parent) : null,
        id: String(element.id || ''),
        name: String(element.name || ''),
        key,
        keys
      };
      shortHolderOf.set(element, next);
      shortHolders.push(next);
      if (shortHolders.length > MAX_SHORT_HOLDERS) forgetShortHolder(shortHolders[0]);
    }
    if (keys === filledKeys) watchFilledValues();
  }

  // Whether FSB has filled a value on this page that it still follows.
  function followsFilledValues() {
    return filledKeys.size > 0 || shortHolders.some((record) => record.keys === filledKeys);
  }

  function dropKey(keys, key) {
    const count = keys.get(key);
    if (count === undefined || count === Infinity) return;
    if (count <= 1) keys.delete(key);
    else keys.set(key, count - 1);
  }

  // Follows the value a field holds now in place of the one followed for it
  // before, so a field that takes over an edited value is still followed,
  // and the values typed on the way to it are not kept.
  function followLatest(element, keys) {
    followShortNumber(element, keys);
    const key = followKey(element.value);
    const previous = latestKeyOf.get(element);
    if (previous && previous.keys === keys && previous.key === key) return;
    if (previous) dropKey(previous.keys, previous.key);
    if (key === null) {
      latestKeyOf.delete(element);
      return;
    }
    latestKeyOf.set(element, { keys, key });
    const count = keys.get(key) || 0;
    if (count !== Infinity) keys.set(key, count + 1);
    if (keys === filledKeys) watchFilledValues();
  }

  /** Whether a field holds one of the values in keys. */
  function holdsKey(element, keys) {
    if (keys.size === 0 || !isValueField(element)) return false;
    const key = followKey(element.value);
    return key !== null && keys.has(key);
  }

  // Whether the field holds the value its own last input event left in it.
  function typedHere(element) {
    return typedValues.has(element) && typedValues.get(element) === element.value;
  }

  // Whether a field the page gave a short number takes the place of a
  // field in keys that held it and has left the page: it has that field's
  // id, its name or its parent.
  function takesPlaceOf(element, keys) {
    if (shortHolders.length === 0) return false;
    const key = shortNumberKey(element.value);
    if (key === null || typedHere(element)) return false;
    const id = String(element.id || '');
    const name = String(element.name || '');
    const parent = element.parentNode || null;
    for (let i = shortHolders.length - 1; i >= 0; i -= 1) {
      const record = shortHolders[i];
      if (record.keys !== keys || record.key !== key) continue;
      const holder = record.field.deref();
      if (holder === element || (holder && holder.isConnected !== false)) continue;
      if ((id && id === record.id) || (name && name === record.name)
          || (parent && record.parent && record.parent.deref() === parent)) return true;
    }
    return false;
  }

  function hasFocus(element) {
    try {
      const root = typeof element.getRootNode === 'function' ? element.getRootNode() : document;
      return !!root && root.activeElement === element;
    } catch (_error) {
      return false;
    }
  }

  // From the moment this script loads, every edit to a filled field or a
  // password box (the user's typing, FSB's own, a paste) moves the value
  // followed for that field, so a password typed after FSB last read the
  // page is followed too. Input events cross shadow roots; composedPath()
  // names the field itself in an open one.
  let followingEdits = false;
  function followEdits() {
    if (followingEdits || typeof document === 'undefined' || !document
        || typeof document.addEventListener !== 'function') return;
    followingEdits = true;
    document.addEventListener('input', (event) => {
      let field = event.target;
      if (field && !isValueField(field) && typeof event.composedPath === 'function') field = event.composedPath()[0];
      if (!field || typeof field !== 'object' || !isValueField(field)) return;
      if (filledSecrets.has(field)) {
        followLatest(field, filledKeys);
      } else if (seenPasswordBoxes.has(field) || isPasswordBox(field)) {
        seenPasswordBoxes.add(field);
        followLatest(field, seenKeys);
      } else if (event.isTrusted === true || hasFocus(field)) {
        // Typed into, not given its value by a page script: a value it
        // shares with a secret field it holds by chance.
        typedValues.set(field, field.value);
        if (chanceMasked.has(field)) isFilledSecret(field);
      }
    }, true);
  }

  // FSB's own dots: -webkit-text-security: disc !important, inline.
  function wearsFsbDots(element) {
    try {
      const style = element.style;
      return !!style && typeof style.getPropertyValue === 'function'
        && style.getPropertyValue('-webkit-text-security') === 'disc'
        && typeof style.getPropertyPriority === 'function'
        && style.getPropertyPriority('-webkit-text-security') === 'important';
    } catch (_error) {
      return false;
    }
  }

  // Dots set inline in any form, the page's own included.
  function hasInlineDots(element) {
    try {
      const style = element.style;
      if (!style || typeof style.getPropertyValue !== 'function') return false;
      const dots = String(style.getPropertyValue('-webkit-text-security') || '').trim().toLowerCase();
      return dots !== '' && dots !== 'none';
    } catch (_error) {
      return false;
    }
  }

  function drawDots(element) {
    if (!element.style || typeof element.style.setProperty !== 'function') return;
    try {
      element.style.setProperty('-webkit-text-security', 'disc', 'important');
    } catch (_error) {
      // The page froze the element's style; its value stays hidden from reads.
    }
  }

  function keepMasked(element) {
    drawDots(element);
    if (maskedSet.has(element) || typeof WeakRef !== 'function') return;
    maskedSet.add(element);
    maskedFields.push(new WeakRef(element));
  }

  /**
   * Remembers a field FSB filled with a secret, and the value it holds.
   * options.mask also draws it as dots.
   * @param {Element} element
   * @param {{ mask?: boolean }} [options]
   */
  function markFilledSecret(element, options) {
    if (!element || typeof element !== 'object') return;
    filledSecrets.add(element);
    if (options && options.mask) keepMasked(element);
    const key = followKey(element.value);
    if (key !== null) filledKeys.set(key, Infinity);
    followLatest(element, filledKeys);
  }

  // A field that holds a filled value, or wears FSB's dots (a clone of a
  // filled field), joins the record and is drawn as dots.
  function adoptFilledField(element) {
    filledSecrets.add(element);
    chanceMasked.delete(element);
    keepMasked(element);
    followLatest(element, filledKeys);
  }

  // A field typed into that holds a filled value by chance is drawn as
  // dots only while it holds one.
  function maskByChance(element) {
    chanceMasked.add(element);
    if (element.value) drawDots(element);
  }

  function unmaskByChance(element) {
    chanceMasked.delete(element);
    if (!wearsFsbDots(element)) return;
    try {
      element.style.removeProperty('-webkit-text-security');
    } catch (_error) {
      // The page froze the element's style.
    }
  }

  /** Whether a field holds a secret FSB filled from the vault. */
  function isFilledSecret(element) {
    if (!element || typeof element !== 'object') return false;
    if (filledSecrets.has(element)) {
      // A page script may have set its value without an input event.
      if (isValueField(element)) followLatest(element, filledKeys);
      return true;
    }
    if (!isValueField(element)) return false;
    if (holdsKey(element, filledKeys)) {
      if (typedHere(element)) maskByChance(element);
      else adoptFilledField(element);
      return true;
    }
    if (takesPlaceOf(element, filledKeys)) {
      adoptFilledField(element);
      return true;
    }
    // Its dots were drawn only while it held a filled value by chance.
    if (chanceMasked.has(element)) {
      unmaskByChance(element);
      return false;
    }
    if (element.value && wearsFsbDots(element)) {
      adoptFilledField(element);
      return true;
    }
    return false;
  }

  /**
   * Whether FSB's reads hide the field's value: a filled field, a password
   * box (or one that was a password box when FSB saw it, or that took over
   * the value of one), or a field the page draws as dots inline, as MCP's
   * change report counts them too.
   */
  function isSecretField(element) {
    if (!element || typeof element !== 'object') return false;
    if (isFilledSecret(element)) return true;
    if (!isValueField(element)) return false;
    let seen = isPasswordBox(element) || seenPasswordBoxes.has(element);
    if (!seen && holdsKey(element, seenKeys)) {
      // Typed into, it holds a password box's value by chance.
      if (typedHere(element)) return true;
      seen = true;
    }
    if (seen || takesPlaceOf(element, seenKeys)) {
      seenPasswordBoxes.add(element);
      followLatest(element, seenKeys);
      return true;
    }
    return hasInlineDots(element);
  }

  // The fields of a subtree, the root included.
  function fieldsOf(root) {
    const found = [];
    if (isValueField(root)) found.push(root);
    if (typeof root.querySelectorAll === 'function') {
      const inner = root.querySelectorAll('input, textarea');
      for (let i = 0; i < inner.length; i += 1) found.push(inner[i]);
    }
    return found;
  }

  // Once FSB has filled a secret on this page, fields the page adds (or
  // whose value attribute it sets) are checked for a filled value as they
  // appear, and again shortly after, for pages that set the value of a
  // new field a moment later.
  let filledValueObserver = null;
  const RECHECK_MS = 150;
  function watchFilledValues() {
    if (filledValueObserver || !followsFilledValues() || typeof MutationObserver !== 'function'
        || typeof document === 'undefined' || !document || !document.documentElement) return;
    filledValueObserver = new MutationObserver((records) => {
      const fresh = [];
      for (let i = 0; i < records.length; i += 1) {
        const record = records[i];
        if (record.type === 'attributes') {
          if (record.target && isValueField(record.target)) fresh.push(record.target);
          continue;
        }
        const added = record.addedNodes || [];
        for (let j = 0; j < added.length; j += 1) {
          if (added[j] && added[j].nodeType === 1) fresh.push(...fieldsOf(added[j]));
        }
      }
      const pending = fresh.filter((field) => !isFilledSecret(field));
      if (pending.length > 0) setTimeout(() => pending.forEach(isFilledSecret), RECHECK_MS);
    });
    try {
      filledValueObserver.observe(document.documentElement, {
        childList: true, subtree: true, attributes: true, attributeFilter: ['value']
      });
    } catch (_error) {
      filledValueObserver = null;
    }
  }

  // Every field in root and the shadow roots under it, closed ones included.
  function eachField(root, visit, depth) {
    if (!root || typeof root.querySelectorAll !== 'function') return;
    const fields = root.querySelectorAll('input, textarea');
    for (let i = 0; i < fields.length; i += 1) visit(fields[i]);
    if (depth >= 8) return;
    const all = root.querySelectorAll('*');
    for (let i = 0; i < all.length; i += 1) {
      const shadow = openOrClosedShadowRoot(all[i]);
      if (shadow) eachField(shadow, visit, depth + 1);
    }
  }

  /**
   * Before a screenshot: draws the dots again on every masked field that
   * still holds a value (a page script may have taken them off), and finds
   * any field holding a filled value that has not been met yet (one in a
   * shadow root, say). Returns how many fields wear FSB's dots.
   * @returns {number}
   */
  function maskFilledSecrets() {
    let masked = 0;
    for (let i = maskedFields.length - 1; i >= 0; i -= 1) {
      const field = maskedFields[i].deref();
      if (!field) {
        maskedFields.splice(i, 1);
        continue;
      }
      followLatest(field, filledKeys);
      if (field.value) {
        drawDots(field);
        masked += 1;
      }
    }
    if (followsFilledValues() && typeof document !== 'undefined' && document) {
      eachField(document, (field) => {
        if (!filledSecrets.has(field) && isFilledSecret(field)) masked += 1;
      }, 0);
    }
    return masked;
  }

  // What decides whether a field shows its value: the type (a password box
  // turned into a text field), the style (the dots) and the value attribute
  // (a form reset puts it back into the field).
  const GUARDED_ATTRIBUTES = /^(type|style|value)$/;

  /**
   * Why FSB will not set the attribute `name` on element, or null if it may.
   * A field FSB filled from the vault, or one that took over a filled value,
   * keeps its type, style and value attribute while it holds a value, so no
   * tool an agent or autopilot calls can make it show the secret (in a
   * screenshot, say). The refusal lifts once the field is empty, and a new
   * page has no filled fields. Typing FSB does arrives as trusted input just
   * as the user's does, so an edit that leaves part of the value in the
   * field keeps the refusal.
   * @param {Element} element
   * @param {string} name
   * @returns {{ success: false, errorCode: string, hadEffect: false, error: string }|null}
   */
  function attributeWriteRefusal(element, name) {
    if (!isFilledSecret(element)) return null;
    const attribute = String(name || '').trim().toLowerCase();
    if (!GUARDED_ATTRIBUTES.test(attribute)) return null;
    const value = element.value;
    if (typeof value !== 'string' || value === '') return null;
    return {
      success: false,
      errorCode: 'vault_field_protected',
      hadEffect: false,
      error: 'FSB filled this field from the vault, so its ' + attribute
        + ' attribute stays as it is while the field holds that value; nothing was changed'
    };
  }

  /** A field's value as FSB's reads may show it: HIDDEN_VALUE for a secret. */
  function readableValue(element) {
    if (!element) return '';
    const value = element.value;
    if (value === undefined || value === null || value === '') return value;
    return isSecretField(element) ? HIDDEN_VALUE : value;
  }

  /**
   * An attribute of element as FSB's reads may show it. Pages mirror what
   * was typed into attributes (React keeps a controlled input's value
   * attribute in step with what is typed, password boxes included), so on a
   * secret field the value attribute, and any attribute that holds the
   * field's current value, read as HIDDEN_VALUE.
   * @param {Element} element
   * @param {string} name
   * @param {string|null} value  the attribute's value as read
   */
  function readableAttribute(element, name, value) {
    if (value === undefined || value === null || value === '') return value;
    if (!isSecretField(element)) return value;
    if (String(name).toLowerCase() === 'value') return HIDDEN_VALUE;
    const current = element.value;
    return typeof current === 'string' && current !== '' && String(value) === current ? HIDDEN_VALUE : value;
  }

  // The <input> elements of a subtree, the root included, in document order.
  function inputsOf(root) {
    const found = [];
    if (String(root.tagName || '').toUpperCase() === 'INPUT') found.push(root);
    if (typeof root.querySelectorAll === 'function') {
      const inner = root.querySelectorAll('input');
      for (let i = 0; i < inner.length; i += 1) found.push(inner[i]);
    }
    return found;
  }

  // Whether a secret field shows anything in its attributes.
  function attributesShowSecret(element) {
    const attributes = element.attributes;
    if (!attributes) return false;
    for (let i = 0; i < attributes.length; i += 1) {
      const attribute = attributes[i];
      if (readableAttribute(element, attribute.name, attribute.value) !== attribute.value) return true;
    }
    return false;
  }

  /**
   * element.outerHTML as FSB's reads may show it: every secret field in it
   * (the element itself included) has its mirrored attributes replaced by
   * HIDDEN_VALUE (readableAttribute). The copy that is changed is made in a
   * document of its own, which runs no page script and loads nothing. If
   * the copy cannot be made, every value attribute is hidden instead.
   * @param {Element} element
   * @returns {string}
   */
  function secretSafeOuterHTML(element) {
    if (!element) return '';
    const html = element.outerHTML;
    if (typeof html !== 'string' || html === '') return '';
    const fields = inputsOf(element);
    const exposed = [];
    for (let i = 0; i < fields.length; i += 1) {
      if (isSecretField(fields[i]) && attributesShowSecret(fields[i])) exposed.push(i);
    }
    if (exposed.length === 0) return html;
    try {
      const inert = document.implementation.createHTMLDocument('');
      const copy = inert.importNode(element, true);
      const copies = inputsOf(copy);
      if (copies.length !== fields.length) throw new Error('the copy differs');
      exposed.forEach((index) => {
        const original = fields[index];
        const target = copies[index];
        for (let i = 0; i < original.attributes.length; i += 1) {
          const attribute = original.attributes[i];
          const shown = readableAttribute(original, attribute.name, attribute.value);
          if (shown !== attribute.value) target.setAttribute(attribute.name, shown);
        }
      });
      return copy.outerHTML;
    } catch (_error) {
      return hideInHtml(html, fields, exposed);
    }
  }

  // An attribute value as outerHTML writes it; newer Chrome escapes < and >
  // too, so both forms are tried.
  function serializedAttribute(value, angles) {
    let out = String(value).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/\u00a0/g, '&nbsp;');
    if (angles) out = out.replace(/</g, '&lt;').replace(/>/g, '&gt;');
    return out;
  }

  // Without a copy: every value attribute, and every attribute value a
  // secret field mirrored, is hidden in the text itself.
  function hideInHtml(html, fields, exposed) {
    let out = html.replace(/(\svalue=)("[^"]*"|'[^']*'|[^\s>]+)/gi, '$1"' + HIDDEN_VALUE + '"');
    exposed.forEach((index) => {
      const field = fields[index];
      for (let i = 0; i < field.attributes.length; i += 1) {
        const attribute = field.attributes[i];
        if (readableAttribute(field, attribute.name, attribute.value) === attribute.value) continue;
        [false, true].forEach((angles) => {
          out = out.split('="' + serializedAttribute(attribute.value, angles) + '"').join('="' + HIDDEN_VALUE + '"');
        });
      }
    });
    return out;
  }

  followEdits();

  // Attach all exports to FSB namespace
  FSB.getClassName = getClassName;
  FSB.stripUnicodeControl = stripUnicodeControl;
  FSB.findElementByNormalizedAriaLabel = findElementByNormalizedAriaLabel;
  FSB.FSB_HOST_IDS = FSB_HOST_IDS;
  FSB.isFsbElement = isFsbElement;
  FSB.openOrClosedShadowRoot = openOrClosedShadowRoot;
  FSB.deepElementFromPoint = deepElementFromPoint;
  FSB.composedContains = composedContains;
  FSB.shallowEqual = shallowEqual;
  FSB.HIDDEN_VALUE = HIDDEN_VALUE;
  FSB.markFilledSecret = markFilledSecret;
  FSB.maskFilledSecrets = maskFilledSecrets;
  FSB.isSecretField = isSecretField;
  FSB.attributeWriteRefusal = attributeWriteRefusal;
  FSB.readableValue = readableValue;
  FSB.readableAttribute = readableAttribute;
  FSB.secretSafeOuterHTML = secretSafeOuterHTML;

  window.FSB._modules['utils'] = { loaded: true, timestamp: Date.now() };
})();
