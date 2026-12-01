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
  // Every filled secret field is also drawn as dots (-webkit-text-security),
  // password boxes included, so a screenshot shows none of them, even after
  // a page's own Show password button. FSB will not change the type, style
  // or value attribute of a filled field while it holds a value
  // (attributeWriteRefusal). The page's own scripts can still read the
  // values and undo the dots.
  const HIDDEN_VALUE = '[hidden]';
  const filledSecrets = new WeakSet();

  /**
   * Remembers a field FSB filled with a secret. options.mask also draws it
   * as dots.
   * @param {Element} element
   * @param {{ mask?: boolean }} [options]
   */
  function markFilledSecret(element, options) {
    if (!element || typeof element !== 'object') return;
    filledSecrets.add(element);
    if (options && options.mask && element.style && typeof element.style.setProperty === 'function') {
      try {
        element.style.setProperty('-webkit-text-security', 'disc', 'important');
      } catch (_error) {
        // The page froze the element's style; its value stays hidden from reads.
      }
    }
  }

  /** Whether FSB's reads hide the field's value. */
  function isSecretField(element) {
    if (!element || typeof element !== 'object') return false;
    if (filledSecrets.has(element)) return true;
    return String(element.tagName || '').toUpperCase() === 'INPUT' && String(element.type || '').toLowerCase() === 'password';
  }

  /** Whether FSB itself filled the field with a secret from the vault. */
  function isFilledSecret(element) {
    return !!element && typeof element === 'object' && filledSecrets.has(element);
  }

  // What decides whether a field shows its value: the type (a password box
  // turned into a text field), the style (the dots) and the value attribute
  // (a form reset puts it back into the field).
  const GUARDED_ATTRIBUTES = /^(type|style|value)$/;

  /**
   * Why FSB will not set the attribute `name` on element, or null if it may.
   * A field FSB filled from the vault keeps its type, style and value
   * attribute while it holds a value, so no tool an agent or autopilot
   * calls can make it show the secret (in a screenshot, say). The refusal
   * lifts once the field is empty, and a new page has no filled fields.
   * Typing FSB does arrives as trusted input just as the user's does, so an
   * edit that leaves part of the value in the field keeps the refusal.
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
  FSB.isSecretField = isSecretField;
  FSB.attributeWriteRefusal = attributeWriteRefusal;
  FSB.readableValue = readableValue;
  FSB.readableAttribute = readableAttribute;
  FSB.secretSafeOuterHTML = secretSafeOuterHTML;

  window.FSB._modules['utils'] = { loaded: true, timestamp: Date.now() };
})();
