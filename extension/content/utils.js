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
    // data-fsb-id is not a marker for FSB's own UI: get_dom_snapshot stamps it
    // on the page elements it reports. Treating it as one hid every reported
    // element from later page snapshots and read_page, and let a stamped page
    // overlay pass the obstruction checks.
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

  // The nodes FSB puts on a page: every overlay host carries data-fsb-overlay,
  // the element inspector's have an id of their own. An action compares the
  // page before and after itself, and an overlay that comes or goes between
  // the two (all of them go as the page unloads) is no change of the page's.
  const FSB_OWN_ROOTS = ['[data-fsb-overlay]', ...Array.from(FSB_HOST_IDS, (id) => `#${id}`)];
  const FSB_OWN_ROOT_SELECTOR = FSB_OWN_ROOTS.join(', ');
  const FSB_OWN_NODE_SELECTOR = FSB_OWN_ROOTS.map((root) => `${root}, ${root} *`).join(', ');

  /** How many of the document's elements are FSB's own. */
  function countFsbNodes() {
    return document.querySelectorAll(FSB_OWN_NODE_SELECTOR).length;
  }

  /** Whether a node is one of them, or sat in one that has left the page. */
  function isFsbNode(node) {
    const element = node && node.nodeType !== 1 ? node.parentElement : node;
    return !!(element && typeof element.closest === 'function' && element.closest(FSB_OWN_ROOT_SELECTOR));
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

  // The status pill accepts human drags. Agent hit tests use the page element
  // beneath it, just as the native pointer dispatcher does.
  function pageElementFromPoint(x, y) {
    const hit = document.elementFromPoint(x, y);
    if (hit && hit === FSB.progressOverlay?.host) {
      return document.elementsFromPoint(x, y).find(element => element !== hit) || null;
    }
    return hit;
  }

  /**
   * document.elementFromPoint stops at the outermost shadow host. Follow the
   * point into each shadow root to the element that is actually under it.
   * @param {number} x - Viewport x
   * @param {number} y - Viewport y
   * @returns {Element|null}
   */
  function deepElementFromPoint(x, y) {
    let hit = pageElementFromPoint(x, y);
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
  // A field that looks secret right now, a password box or a field the page
  // draws as dots (-webkit-text-security), reads as HIDDEN_VALUE in what FSB
  // reads off the page: its snapshots (values, attributes and the HTML they
  // copy), get_text, get_attribute, the text type_text reports back, the
  // states action results carry, MCP's change report, triggers and the forms
  // in the page context. Nothing here is remembered: once the page shows a
  // field's value, FSB's reads show it too. What keeps the values FSB filled
  // from the vault out of every tool result, whichever field holds them by
  // then, and out of screenshots, is the service worker's check of the value
  // itself (vault/secret-registry.js).
  const HIDDEN_VALUE = '[hidden]';

  function isValueField(element) {
    const tag = String(element.tagName || '').toUpperCase();
    return tag === 'INPUT' || tag === 'TEXTAREA';
  }

  function isPasswordBox(element) {
    return String(element.tagName || '').toUpperCase() === 'INPUT'
      && String(element.type || '').toLowerCase() === 'password';
  }

  // Whether the page draws the field as dots, inline or from its style sheets.
  function drawnAsDots(element) {
    try {
      const inline = element.style && typeof element.style.getPropertyValue === 'function'
        ? String(element.style.getPropertyValue('-webkit-text-security') || '').trim().toLowerCase()
        : '';
      if (inline !== '' && inline !== 'none') return true;
      if (typeof window === 'undefined' || typeof window.getComputedStyle !== 'function') return false;
      const computed = String(window.getComputedStyle(element).getPropertyValue('-webkit-text-security') || '')
        .trim().toLowerCase();
      return computed !== '' && computed !== 'none';
    } catch (_error) {
      return false;
    }
  }

  /**
   * Whether FSB's reads hide the field's value: a password box, or a field
   * the page draws as dots, as it is now.
   */
  function isSecretField(element) {
    if (!element || typeof element !== 'object' || !isValueField(element)) return false;
    return isPasswordBox(element) || drawnAsDots(element);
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
  FSB.countFsbNodes = countFsbNodes;
  FSB.isFsbNode = isFsbNode;
  FSB.openOrClosedShadowRoot = openOrClosedShadowRoot;
  FSB.pageElementFromPoint = pageElementFromPoint;
  FSB.deepElementFromPoint = deepElementFromPoint;
  FSB.composedContains = composedContains;
  FSB.shallowEqual = shallowEqual;
  FSB.HIDDEN_VALUE = HIDDEN_VALUE;
  FSB.isSecretField = isSecretField;
  FSB.readableValue = readableValue;
  FSB.readableAttribute = readableAttribute;
  FSB.secretSafeOuterHTML = secretSafeOuterHTML;

  window.FSB._modules['utils'] = { loaded: true, timestamp: Date.now() };
})();
