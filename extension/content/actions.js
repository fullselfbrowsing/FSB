// =============================================================================
// FSB Content Script Module: actions.js
// Extracted from content.js lines 4578-9252
// Contains: tools object (all 25+ browser action functions), coordinate utilities,
//           action verification, diagnostics, and ActionRecorder
// =============================================================================
(function() {
  if (window.__FSB_SKIP_INIT__) return;

  const FSB = window.FSB;
  const logger = FSB.logger;

  function normalizeEditorText(value) {
    return String(value ?? '').replace(/\r\n?/g, '\n').replace(/\u00a0/g, ' ');
  }

  function resolveTextReplacement(params, insertAtCursorByDefault = false) {
    if (params.clear_first === false || params.clearFirst === false) return false;
    return params.clear_first === true || params.clearFirst === true || !insertAtCursorByDefault;
  }

  function readInitialEditorText(element) {
    const text = readEditorText(element);
    // An empty rich-text field often renders its one placeholder BR as a
    // newline. Preserve whitespace in text nodes and multiple blank lines.
    if (element.isContentEditable && text === '\n' && element.textContent === '' &&
        element.querySelectorAll('br').length === 1 &&
        !element.querySelector('img, video, audio, iframe, [contenteditable="false"]')) return '';
    return text;
  }

  function resolveTextEntryTarget(element) {
    if (!element) return null;
    if (element.tagName === 'INPUT' || element.tagName === 'TEXTAREA') return element;
    if (element.isContentEditable) {
      return element.closest('[contenteditable="true"], [contenteditable=""]') || element;
    }
    const editable = 'input:not([type="hidden"]), textarea, [contenteditable="true"], [contenteditable=""]';
    const descendants = element.querySelectorAll(editable);
    if (descendants.length > 0) return descendants.length === 1 ? descendants[0] : null;
    // A web component keeps its field in its shadow root. A field that already
    // has focus there wins; otherwise the root must hold exactly one.
    const root = FSB.openOrClosedShadowRoot(element);
    if (!root) return null;
    const focused = root.activeElement && resolveTextEntryTarget(root.activeElement);
    if (focused) return focused;
    const inner = root.querySelectorAll(editable);
    return inner.length === 1 ? inner[0] : null;
  }

  function readEditorText(element) {
    return normalizeEditorText(element.tagName === 'INPUT' || element.tagName === 'TEXTAREA'
      ? element.value : element.innerText);
  }

  // Whether a field type_text filled can answer on its text: a plain input
  // or textarea that holds exactly the text, with no Enter after it and no
  // suggestion list it may open (waitForPageStability, settle 'confirmed').
  function typedTextHolds(element, params, text, expected) {
    if (!element || params.pressEnter || text !== expected) return false;
    if (element.tagName !== 'INPUT' && element.tagName !== 'TEXTAREA') return false;
    const opensList = element.getAttribute('role') === 'combobox' || element.type === 'search'
      || element.getAttribute('list') !== null
      || !['', 'none'].includes(element.getAttribute('aria-autocomplete') || '')
      || !['', 'false'].includes(element.getAttribute('aria-haspopup') || '');
    return !opensList;
  }

  function selectEditableInsertion(element, replace) {
    const selection = window.getSelection();
    const range = document.createRange();
    range.selectNodeContents(element);
    if (!replace) range.collapse(false);
    selection.removeAllRanges();
    selection.addRange(range);
  }

// =============================================================================
// COORDINATE FALLBACK UTILITIES
// Used when all selectors fail and stored coordinates are available
// =============================================================================

/**
 * Validates that coordinates point to a clickable element.
 * Uses elementFromPoint to check what's actually at the viewport coordinates.
 * @param {number} x - Viewport X coordinate
 * @param {number} y - Viewport Y coordinate
 * @returns {{valid: boolean, element?: Element, reason?: string}}
 */
function validateCoordinates(x, y) {
  // Check coordinates are within viewport bounds
  if (x < 0 || y < 0 || x > window.innerWidth || y > window.innerHeight) {
    return { valid: false, reason: 'coordinates_outside_viewport' };
  }

  const element = FSB.pageElementFromPoint(x, y);
  if (!element) {
    return { valid: false, reason: 'no_element_at_coordinates' };
  }

  // Check element is interactable (not hidden, not pointer-events:none)
  const style = window.getComputedStyle(element);
  if (style.pointerEvents === 'none') {
    return { valid: false, reason: 'element_has_pointer_events_none', element };
  }
  if (style.visibility === 'hidden') {
    return { valid: false, reason: 'element_is_hidden', element };
  }

  return { valid: true, element };
}

/**
 * Scrolls to make document coordinates visible in viewport.
 * Converts stored document coordinates to current viewport coordinates.
 * @param {number} docX - Document X coordinate (stored from getBoundingClientRect + scroll)
 * @param {number} docY - Document Y coordinate (stored from getBoundingClientRect + scroll)
 * @param {number} width - Element width
 * @param {number} height - Element height
 * @returns {Promise<{x: number, y: number, scrolled: boolean}>}
 */
async function ensureCoordinatesVisible(docX, docY, width, height) {
  // Convert stored document coordinates to current viewport coordinates
  const viewportX = docX - window.scrollX;
  const viewportY = docY - window.scrollY;

  // Check if already visible (with padding for element size)
  const padding = 50;
  const isVisible = viewportX >= padding &&
                    viewportY >= padding &&
                    viewportX + width <= window.innerWidth - padding &&
                    viewportY + height <= window.innerHeight - padding;

  if (!isVisible) {
    // Scroll to center the target area
    window.scrollTo({
      left: Math.max(0, docX - window.innerWidth / 2 + width / 2),
      top: Math.max(0, docY - window.innerHeight / 2 + height / 2),
      behavior: typeof FSB.scrollBehavior === 'function' ? FSB.scrollBehavior() : 'smooth'
    });

    // Wait for scroll animation to complete
    await waitForStability('scroll');
  }

  // Return current viewport coordinates after potential scroll
  return {
    x: docX - window.scrollX,
    y: docY - window.scrollY,
    scrolled: !isVisible
  };
}

/**
 * Clicks at stored coordinates as a fallback when selectors fail.
 * This is a last-resort mechanism for when DOM changes make selectors unreliable.
 * @param {{x: number, y: number, width: number, height: number, originalSelector?: string, reason?: string}} params
 * @returns {Promise<{success: boolean, fallbackUsed: true, ...}>}
 */
async function clickAtCoordinates(params) {
  const { x, y, width = 0, height = 0, originalSelector, reason } = params;

  // Log that we're using coordinate fallback
  logger.warn('Using coordinate fallback', {
    sessionId: FSB.sessionId,
    reason: reason || 'all_selectors_failed',
    originalSelector,
    targetCoordinates: { x, y, width, height }
  });

  // Calculate center point of the element
  const centerX = x + width / 2;
  const centerY = y + height / 2;

  // Ensure coordinates are visible (scroll if needed)
  const scrollResult = await ensureCoordinatesVisible(x, y, width, height);

  // Convert center to current viewport coordinates
  const viewportCenterX = centerX - window.scrollX;
  const viewportCenterY = centerY - window.scrollY;

  // Validate there's a clickable element at these coordinates
  const validation = validateCoordinates(viewportCenterX, viewportCenterY);
  if (!validation.valid) {
    logger.warn('Coordinate fallback validation failed', {
      sessionId: FSB.sessionId,
      reason: validation.reason,
      coordinates: { x: viewportCenterX, y: viewportCenterY }
    });
    return {
      success: false,
      error: `Coordinate fallback failed: ${validation.reason}`,
      coordinates: { x: viewportCenterX, y: viewportCenterY },
      fallbackUsed: true
    };
  }

  const element = validation.element;

  // Dispatch full mouse event sequence (proven pattern from existing click tool).
  // The synthetic click is the only DOM activation.
  const mouseEventInit = {
    bubbles: true,
    cancelable: true,
    composed: true,
    view: window,
    clientX: viewportCenterX,
    clientY: viewportCenterY,
    screenX: viewportCenterX + window.screenX,
    screenY: viewportCenterY + window.screenY,
    button: 0,
    buttons: 1
  };

  element.dispatchEvent(new MouseEvent('mousedown', mouseEventInit));
  element.dispatchEvent(new MouseEvent('mouseup', mouseEventInit));
  element.dispatchEvent(new MouseEvent('click', mouseEventInit));

  // Wait for potential effects
  await waitForStability('click');

  // The event may have triggered a network action without a visible DOM change.
  // Never dispatch a second click on an uncertain outcome.
  const clickMethod = 'dom_coordinate';

  logger.log('info', 'Coordinate fallback click executed', {
    sessionId: FSB.sessionId,
    clickedElement: {
      tag: element.tagName,
      id: element.id || null,
      class: FSB.getClassName(element).substring(0, 50) || null
    },
    coordinates: { x: viewportCenterX, y: viewportCenterY },
    scrolled: scrollResult.scrolled,
    method: clickMethod
  });

  return {
    success: false,
    outcome: 'unknown',
    mayHaveExecuted: true,
    fallbackUsed: true,
    clickedElement: {
      tag: element.tagName,
      id: element.id || null,
      class: FSB.getClassName(element).substring(0, 50) || null
    },
    coordinates: { x: viewportCenterX, y: viewportCenterY },
    scrolled: scrollResult.scrolled,
    method: clickMethod,
    message: 'Click dispatched at coordinates; inspect the page before retrying because its effect is unknown'
  };
}

// =============================================================================
// END COORDINATE FALLBACK UTILITIES
// =============================================================================

/**
 * The background marks every cdpInsertText outcome that may have reached the
 * page with mayHaveExecuted. Any other refusal (a busy debugger, an
 * unresponsive page, an unmatched target) happened before text was sent.
 * @param {Object|undefined} response - The background's cdpInsertText reply
 * @returns {Object|null} A retryable failure, or null when the outcome is unknown
 */
function cdpRefusedBeforeInput(response) {
  if (!response || response.success !== false || response.outcome === 'unknown' || response.mayHaveExecuted) return null;
  return {
    success: false,
    outcome: 'failed',
    mayHaveExecuted: false,
    error: response.error || 'Text insertion was refused before any text was sent.',
    code: response.code,
    retryable: Boolean(response.retryable)
  };
}

// =============================================================================
// ACTION VERIFICATION UTILITIES
// =============================================================================

// ARIA attributes whose value a click on a toggle-like control is expected to flip.
const TOGGLE_STATE_ATTRIBUTES = ['aria-checked', 'aria-pressed', 'aria-selected', 'aria-expanded'];

/**
 * Finds the element whose state a click is expected to change when that state
 * does not live on the clicked element itself: the control of a clicked label,
 * the details element of a clicked summary, or the nearest toggle-like ancestor
 * of a clicked child (for example the text span inside a role="switch" row).
 * A label with no control holds no state, so the search goes on past it.
 * @param {Element} element - The clicked element
 * @returns {Element|null} The associated state element, or null when there is none
 */
function getAssociatedStateElement(element) {
  try {
    let node = element;
    for (let depth = 0; node && depth <= 5; depth++, node = node.parentElement) {
      if (node.tagName === 'LABEL') {
        const control = node.control;
        if (control) return control !== element ? control : null;
      }
      if (node.tagName === 'SUMMARY' && node.parentElement && node.parentElement.tagName === 'DETAILS') {
        return node.parentElement;
      }
      if (node !== element && typeof node.hasAttribute === 'function' &&
          (TOGGLE_STATE_ATTRIBUTES.some(attr => node.hasAttribute(attr)) || node.hasAttribute('data-state'))) {
        return node;
      }
    }
  } catch (e) {
    // A failed state lookup must never break the action itself
  }
  return null;
}

/**
 * Summarizes the toggle state of an element as a comparable string.
 * @param {Element|null} el - Element to describe
 * @returns {string|null} State summary, or null when there is no element
 */
function describeToggleState(el) {
  if (!el) return null;
  try {
    return [
      el.checked !== undefined ? String(el.checked) : '',
      el.open !== undefined ? String(el.open) : '',
      ...TOGGLE_STATE_ATTRIBUTES.map(attr => el.getAttribute(attr) ?? ''),
      el.getAttribute('data-state') ?? ''
    ].join('|');
  } catch (e) {
    return null;
  }
}

// Action results carry these states back (a click's verification.preState
// and postState), so a field whose value FSB's reads hide (content/utils.js
// isSecretField: a password box, a field the page draws as dots) shows
// its value as [hidden] in them. detectChanges compares the real values,
// which stay here and never leave the content script.
const secretStateValues = new WeakMap();

function stateValue(elementState) {
  return secretStateValues.has(elementState) ? secretStateValues.get(elementState) : elementState.value;
}

// What carries a label: its text names what it does, not what the page holds.
const LABELLED_CONTROLS = 'button, a, label, summary, [role="button"], [role="tab"], [role="option"], [role="menuitem"]';

// What pages commonly mark a part that is still loading with: a state, a
// class, or a short text that says so. In any language such a text often
// trails off ("Chargement…"), as the label of a menu item does ("Open…").
const LOADING_SIGNS = ['[aria-busy="true"]', '[role="progressbar"]',
  ...['loading', 'loader', 'spin', 'skeleton', 'shimmer'].map((word) => `[class*="${word}" i]`)].join(', ');
const LOADING_WORDS = /\b(?:loading|please wait|processing|fetching|updating)\b/i;
const TRAILS_OFF = /^.{0,30}\p{L}\s?(?:…|\.{3})$/u;

/** How many loading signs of the page show. */
function countLoadingSigns() {
  let count = 0;
  const shows = (el) => !(typeof FSB.isFsbNode === 'function' && FSB.isFsbNode(el))
    && (typeof el.checkVisibility === 'function'
      ? el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })
      : el.getClientRects().length > 0);
  try {
    for (const el of document.querySelectorAll(LOADING_SIGNS)) if (shows(el)) count++;
    // The texts of a very long page are not all read: that takes too long.
    const texts = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let i = 0; i < 20000 && texts.nextNode(); i++) {
      if (texts.currentNode.length > 100) continue;
      const text = texts.currentNode.data.trim();
      const holder = texts.currentNode.parentElement;
      if ((LOADING_WORDS.test(text) || (TRAILS_OFF.test(text) && !holder.closest(LABELLED_CONTROLS))) && shows(holder)) count++;
    }
  } catch (e) {
    // A failed lookup must never break the action itself
  }
  return count;
}

// For fsbEffectReached, by action state: the page's words and elements less
// those of the control that was acted on, and its loading signs. Kept apart
// from the state itself, which action results carry back.
const pageBesideControl = new WeakMap();

function notePageBesideControl(state, element, actionType) {
  // The inside of a button is its label, and that of a rich text field what
  // was typed there; the inside of anything else is content.
  let control = element && element.isConnected && typeof element.closest === 'function'
    ? element.closest(LABELLED_CONTROLS) : null;
  if (!control && element && element.isContentEditable && (actionType === 'type' || actionType === 'pressEnter')) {
    control = element;
    while (control.parentElement && control.parentElement.isContentEditable) control = control.parentElement;
  }
  // What starts to move from here on, the action set in motion (fsbPageMoves).
  // Kept past the window for the change report's stop (ws/mcp-tool-dispatcher.js).
  const settleWindow = FSB._mcpSettleWindow;
  if (!settleWindow.before) FSB._mcpBefore = settleWindow.before = { control, clock: document.timeline.currentTime };
  pageBesideControl.set(state, {
    words: state.bodyTextLength - (control ? (control.innerText || '').length : 0),
    elements: state.elementCount - (control && typeof control.querySelectorAll === 'function' ? control.querySelectorAll('*').length : 0),
    loading: countLoadingSigns()
  });
}

/**
 * Captures comprehensive state before/after an action for verification
 * @param {Element|null} element - The element being acted upon (null for page-level actions)
 * @param {string} actionType - Type of action being performed (click, type, etc.)
 * @returns {Object} State snapshot for comparison
 */
function captureActionState(element, actionType) {
  // Global state - always captured
  const state = {
    timestamp: Date.now(),
    url: window.location.href,
    bodyTextLength: document.body?.innerText?.length || 0,
    // Less FSB's own nodes, which come and go around an action.
    elementCount: document.querySelectorAll('*').length
      - (typeof FSB.countFsbNodes === 'function' ? FSB.countFsbNodes() : 0),
    activeElement: document.activeElement?.tagName || null,
    element: { exists: false },
    relatedElements: [],
    // When the page began to leave, once it has (content/lifecycle.js).
    ...(FSB._unloadStartedAt ? { unloadStartedAt: FSB._unloadStartedAt } : {}),
    ...(FSB._unloadStartedAt && typeof FSB.askedToLeave === 'function' && FSB.askedToLeave() ? { askedToLeave: true } : {})
  };

  // The page's text and element counts leave shadow roots out, so a click
  // that changes only a web component's content would look like it did
  // nothing. The root the element sits in counts too.
  if (element && element.isConnected && typeof element.getRootNode === 'function') {
    const root = element.getRootNode();
    if (root && root !== document && root.host) {
      state.bodyTextLength += (root.textContent || '').length;
      state.elementCount += root.querySelectorAll('*').length;
    }
  }

  // Element-specific state (if element provided)
  if (element && element.isConnected) {
    const value = element.value !== undefined ? element.value : null;
    const secret = typeof FSB.isSecretField === 'function' && FSB.isSecretField(element);
    state.element = {
      exists: true,
      tagName: element.tagName,
      className: FSB.getClassName(element),
      value: secret && value ? (FSB.HIDDEN_VALUE || '[hidden]') : value,
      textContent: element.isContentEditable ? (element.textContent || '').substring(0, 500) : null,
      checked: element.checked !== undefined ? element.checked : null,
      selectedIndex: element.selectedIndex !== undefined ? element.selectedIndex : null,
      innerText: (element.innerText || '').substring(0, 100),
      // ARIA state
      ariaExpanded: element.getAttribute('aria-expanded'),
      ariaSelected: element.getAttribute('aria-selected'),
      ariaChecked: element.getAttribute('aria-checked'),
      ariaPressed: element.getAttribute('aria-pressed'),
      ariaHidden: element.getAttribute('aria-hidden'),
      dataState: element.getAttribute('data-state'),
      // Additional element state
      open: element.open !== undefined ? element.open : null,
      disabled: element.disabled !== undefined ? element.disabled : null,
      // State of an associated control (label target, details, toggle-like ancestor)
      controlState: describeToggleState(getAssociatedStateElement(element))
    };
    if (secret) secretStateValues.set(state.element, value);

    // For click actions, capture related elements that might change
    if (actionType === 'click' || actionType === 'hover') {
      let relatedSelectors = [];
      try {
        const escapedId = element.id ? CSS.escape(element.id) : null;
        relatedSelectors = [
          element.nextElementSibling,
          element.querySelector('[role="menu"], [role="listbox"], .dropdown-menu, .submenu'),
          element.id ? document.querySelector(`[aria-labelledby="${element.id}"]`) : null,
          element.id ? document.querySelector(`[aria-controls="${element.id}"]`) : null,
          escapedId ? document.querySelector(`#${escapedId}-content, #${escapedId}-panel, #${escapedId}-menu`) : null
        ].filter(Boolean);
      } catch (e) {
        // Don't let related element lookup crash the action
      }

      state.relatedElements = relatedSelectors.map(el => {
        try {
          const style = getComputedStyle(el);
          return {
            tagName: el.tagName,
            display: style.display,
            visibility: style.visibility,
            opacity: style.opacity,
            height: el.getBoundingClientRect().height,
            ariaHidden: el.getAttribute('aria-hidden')
          };
        } catch (e) {
          return null;
        }
      }).filter(Boolean);
    }
  }

  // Only adaptive waits ask for it (fsbEffectReached).
  if (FSB._mcpSettleWindow && Number.isFinite(FSB._mcpSettleWindow.fullMs)) notePageBesideControl(state, element, actionType);
  return state;
}

/**
 * Expected effects for each action type
 * - required: All must occur for verification to pass
 * - anyOf: At least one must occur (unless optional is true)
 * - optional: Action may not have visible effect (e.g., hover)
 * - timeout: Suggested wait time for effects to manifest
 */
const EXPECTED_EFFECTS = {
  click: {
    anyOf: ['urlChanged', 'contentChanged', 'elementCountChanged', 'ariaExpandedChanged',
            'focusChanged', 'classChanged', 'relatedVisibilityChanged', 'loadingDetected',
            'checkedChanged', 'controlStateChanged', 'ariaCheckedChanged', 'ariaPressedChanged',
            'ariaSelectedChanged', 'dataStateChanged', 'openChanged', 'innerTextChanged',
            'navigationStarted'],
    timeout: 300
  },
  type: {
    anyOf: ['valueChanged', 'textContentChanged'],
    timeout: 200
  },
  selectOption: {
    required: ['selectedIndexChanged'],
    anyOf: ['valueChanged', 'navigationStarted'],
    timeout: 200
  },
  toggleCheckbox: {
    required: ['checkedChanged'],
    timeout: 200
  },
  pressEnter: {
    anyOf: ['urlChanged', 'elementCountChanged', 'contentChanged', 'focusChanged', 'navigationStarted'],
    timeout: 1000
  },
  navigate: {
    required: ['urlChanged'],
    timeout: 5000
  },
  hover: {
    anyOf: ['classChanged', 'ariaExpandedChanged', 'relatedVisibilityChanged'],
    optional: true  // Hover may not have visible effect
  },
  focus: {
    required: ['focusChanged'],
    timeout: 100
  }
};

/**
 * Detects changes between pre and post action states
 * @param {Object} preState - State before action
 * @param {Object} postState - State after action
 * @returns {Object} Object with boolean flags for each type of change
 */
function detectChanges(preState, postState) {
  // The page began to leave between the two captures.
  const leaving = !!postState.unloadStartedAt && postState.unloadStartedAt !== preState.unloadStartedAt;
  const changes = {
    // Global changes
    urlChanged: preState.url !== postState.url,
    contentChanged: Math.abs(postState.bodyTextLength - preState.bodyTextLength) > 10,
    elementCountChanged: Math.abs(postState.elementCount - preState.elementCount) > 2,
    focusChanged: preState.activeElement !== postState.activeElement,
    // The new page is not there yet, so nothing else here says so.
    navigationStarted: leaving && postState.askedToLeave !== true,
    // It asked "Leave site?" first, and may have been told to stay. That
    // proves nothing: the new page does, once it comes (the service worker
    // waits for it, ws/mcp-tool-dispatcher.js runActionAcrossNavigation).
    ...(leaving && postState.askedToLeave === true ? { askedToLeave: true } : {}),
    loadingDetected: !!document.querySelector('.loading, .spinner, [class*="load"], [aria-busy="true"]')
  };

  // Element-specific changes (only if element exists in both states)
  if (preState.element.exists && postState.element.exists) {
    changes.classChanged = preState.element.className !== postState.element.className;
    changes.valueChanged = stateValue(preState.element) !== stateValue(postState.element);
    changes.textContentChanged = preState.element.textContent !== postState.element.textContent;
    changes.checkedChanged = preState.element.checked !== postState.element.checked;
    changes.selectedIndexChanged = preState.element.selectedIndex !== postState.element.selectedIndex;
    changes.ariaExpandedChanged = preState.element.ariaExpanded !== postState.element.ariaExpanded;
    changes.ariaSelectedChanged = preState.element.ariaSelected !== postState.element.ariaSelected;
    changes.ariaCheckedChanged = preState.element.ariaChecked !== postState.element.ariaChecked;
    changes.ariaPressedChanged = preState.element.ariaPressed !== postState.element.ariaPressed;
    changes.dataStateChanged = preState.element.dataState !== postState.element.dataState;
    changes.openChanged = preState.element.open !== postState.element.open;
    changes.innerTextChanged = preState.element.innerText !== postState.element.innerText;
    changes.controlStateChanged = preState.element.controlState !== postState.element.controlState;
  } else {
    // Element became unavailable - treat as a change
    changes.elementLost = preState.element.exists && !postState.element.exists;
    changes.classChanged = false;
    changes.valueChanged = false;
    changes.checkedChanged = false;
    changes.selectedIndexChanged = false;
    changes.ariaExpandedChanged = false;
    changes.ariaSelectedChanged = false;
    changes.ariaCheckedChanged = false;
    changes.ariaPressedChanged = false;
    changes.dataStateChanged = false;
    changes.openChanged = false;
    changes.innerTextChanged = false;
    changes.controlStateChanged = false;
  }

  // Related element visibility changes (for click/hover actions)
  changes.relatedVisibilityChanged = false;
  if (preState.relatedElements.length > 0 && postState.relatedElements.length > 0) {
    changes.relatedVisibilityChanged = preState.relatedElements.some((pre, i) => {
      const post = postState.relatedElements[i];
      if (!post) return false;
      return pre.display !== post.display ||
             pre.visibility !== post.visibility ||
             pre.opacity !== post.opacity ||
             Math.abs(pre.height - post.height) > 5 ||
             pre.ariaHidden !== post.ariaHidden;
    });
  }

  return changes;
}

/**
 * Verifies that an action had its expected effect
 * @param {Object} preState - State captured before action
 * @param {Object} postState - State captured after action
 * @param {string} actionType - Type of action performed
 * @returns {Object} Verification result { verified, reason, changes, details }
 */
function verifyActionEffect(preState, postState, actionType) {
  const changes = detectChanges(preState, postState);
  const expectations = EXPECTED_EFFECTS[actionType];

  // --- Localized change detection ---
  // Track changes near the target element and global state changes
  const localChanges = [];
  let whatChanged = 'No observable changes';

  // Check sibling changes (next/previous element visibility or content)
  if (postState.element?.exists && preState.element?.exists) {
    if (preState.element.innerText !== postState.element.innerText) {
      localChanges.push({ type: 'text_changed', detail: 'Target element text content updated' });
    }
    if (preState.element.ariaExpanded !== postState.element.ariaExpanded) {
      localChanges.push({ type: 'aria_expanded_changed', detail: `aria-expanded: ${preState.element.ariaExpanded} -> ${postState.element.ariaExpanded}` });
    }
    if (preState.element.ariaChecked !== postState.element.ariaChecked) {
      localChanges.push({ type: 'aria_checked_changed', detail: `aria-checked: ${preState.element.ariaChecked} -> ${postState.element.ariaChecked}` });
    }
    if (preState.element.ariaPressed !== postState.element.ariaPressed) {
      localChanges.push({ type: 'aria_pressed_changed', detail: `aria-pressed: ${preState.element.ariaPressed} -> ${postState.element.ariaPressed}` });
    }
    if (preState.element.ariaSelected !== postState.element.ariaSelected) {
      localChanges.push({ type: 'aria_selected_changed', detail: `aria-selected: ${preState.element.ariaSelected} -> ${postState.element.ariaSelected}` });
    }
    if (preState.element.checked !== postState.element.checked) {
      localChanges.push({ type: 'checked_changed', detail: `checked: ${preState.element.checked} -> ${postState.element.checked}` });
    }
    if (preState.element.controlState !== postState.element.controlState) {
      localChanges.push({ type: 'control_state_changed', detail: 'Associated control state changed' });
    }
    if (preState.element.dataState !== postState.element.dataState) {
      localChanges.push({ type: 'data_state_changed', detail: `data-state: ${preState.element.dataState} -> ${postState.element.dataState}` });
    }
  }

  // Check related element visibility changes (parent containers, siblings)
  if (preState.relatedElements && postState.relatedElements) {
    for (let i = 0; i < Math.max(preState.relatedElements.length, postState.relatedElements.length); i++) {
      const pre = preState.relatedElements[i];
      const post = postState.relatedElements[i];
      if (!pre && post) {
        localChanges.push({ type: 'related_appeared', detail: `New related element appeared: ${post.tagName}` });
      } else if (pre && post) {
        if (pre.display !== post.display || pre.visibility !== post.visibility) {
          localChanges.push({ type: 'related_visibility_changed', detail: `Related element visibility changed` });
        }
        if (Math.abs(pre.height - post.height) > 5) {
          localChanges.push({ type: 'related_size_changed', detail: `Related element height changed: ${pre.height} -> ${post.height}` });
        }
      }
    }
  }

  // Check for new global UI elements (menus, dialogs, listboxes)
  if (changes.elementCountChanged) {
    try {
      const newMenus = document.querySelectorAll('[role="menu"], [role="listbox"], [role="dialog"]');
      if (newMenus.length > 0) {
        localChanges.push({ type: 'global_ui_element', detail: `Found ${newMenus.length} menu/dialog/listbox elements in DOM` });
      }
    } catch (e) {
      // Ignore DOM query errors during verification
    }
  }

  // URL change is a global change
  if (changes.urlChanged) {
    localChanges.push({ type: 'url_changed', detail: `URL changed: ${preState.url} -> ${postState.url}` });
  }
  if (changes.navigationStarted) {
    localChanges.push({ type: 'navigation_started', detail: 'The page began to leave for another one' });
  }
  if (changes.askedToLeave) {
    localChanges.push({ type: 'asked_to_leave', detail: 'The page asked "Leave site?" before leaving' });
  }

  // Build whatChanged summary
  if (localChanges.length > 0) {
    const types = localChanges.map(c => c.type);
    if (types.includes('navigation_started')) whatChanged = 'Navigation started';
    else if (types.includes('url_changed')) whatChanged = 'Navigation occurred';
    else if (types.includes('aria_expanded_changed')) whatChanged = 'Dropdown/section expanded or collapsed';
    else if (types.includes('global_ui_element')) whatChanged = 'Menu or dialog opened';
    else if (types.includes('related_appeared') || types.includes('related_visibility_changed')) whatChanged = 'Related element appeared or changed visibility';
    else if (types.includes('text_changed')) whatChanged = 'Text content updated';
    else if (types.includes('data_state_changed')) whatChanged = 'Element state changed';
    else whatChanged = localChanges.map(c => c.detail).join('; ');
  }

  // --- End localized change detection ---

  // Determine confidence level based on expectations and local changes
  function computeConfidence(requiredMet, anyOfMet) {
    const hasLocal = localChanges.length > 0;
    if (requiredMet !== false && anyOfMet && hasLocal) return 'high';
    if (anyOfMet && !hasLocal) return 'medium';
    if (!anyOfMet && hasLocal) return 'medium';
    return 'low';
  }

  // If no expectations defined for this action type, assume verified
  if (!expectations) {
    const confidence = localChanges.length > 0 ? 'medium' : 'low';
    return {
      verified: true,
      reason: 'No expectations defined for action type',
      changes,
      localChanges,
      confidence,
      whatChanged,
      details: { actionType, expectationsDefined: false }
    };
  }

  const result = {
    verified: false,
    reason: '',
    changes,
    localChanges,
    confidence: 'low',
    whatChanged,
    details: {
      actionType,
      expectations,
      requiredMet: null,
      anyOfMet: null
    }
  };

  // Check required changes (all must occur)
  if (expectations.required) {
    const requiredMet = expectations.required.every(change => changes[change] === true);
    result.details.requiredMet = requiredMet;

    if (!requiredMet) {
      const missingRequired = expectations.required.filter(change => !changes[change]);
      result.reason = `Required changes not detected: ${missingRequired.join(', ')}`;
      result.confidence = computeConfidence(false, false);
      return result;
    }
  }

  // Check anyOf changes (at least one must occur)
  if (expectations.anyOf) {
    const anyOfMet = expectations.anyOf.some(change => changes[change] === true);
    result.details.anyOfMet = anyOfMet;

    if (!anyOfMet) {
      // If action is optional, still verify but with note
      if (expectations.optional) {
        result.verified = true;
        result.reason = 'Optional action - no detectable effect (may be normal)';
        result.confidence = computeConfidence(result.details.requiredMet, false);
        return result;
      }

      result.reason = `No expected effects detected. Expected one of: ${expectations.anyOf.join(', ')}`;
      result.confidence = computeConfidence(result.details.requiredMet, false);
      return result;
    }
  }

  // All checks passed
  result.verified = true;
  const detectedChanges = Object.entries(changes)
    .filter(([key, value]) => value === true)
    .map(([key]) => key);
  result.reason = `Action verified: ${detectedChanges.join(', ')}`;
  result.confidence = computeConfidence(result.details.requiredMet, true);

  return result;
}

/**
 * 8-point diagnostic check for element failures.
 * When a click/type/select action fails, this runs a comprehensive check
 * to determine WHY and provide actionable suggestions to the AI.
 * @param {string} selector - The selector that was used
 * @param {Element|null} element - The element (if found but action failed), or null if not found
 * @returns {Object} Diagnostic result with checks array, summary, and suggestions
 */
function diagnoseElementFailure(selector, element = null) {
  const diagnostic = {
    selector,
    checks: [],
    summary: '',
    suggestions: []
  };

  // If element was found but action failed, diagnose the element
  if (element) {
    const rect = element.getBoundingClientRect();
    const style = getComputedStyle(element);

    // 1. Visible?
    const isVisible = rect.width > 0 && rect.height > 0 &&
      style.display !== 'none' && style.visibility !== 'hidden' && style.opacity !== '0';
    diagnostic.checks.push({ check: 'visible', passed: isVisible, detail: isVisible ? 'Element visible' : `Hidden: display=${style.display}, visibility=${style.visibility}, opacity=${style.opacity}, size=${rect.width}x${rect.height}` });

    // 2. Disabled?
    const isDisabled = element.disabled || element.getAttribute('aria-disabled') === 'true';
    diagnostic.checks.push({ check: 'enabled', passed: !isDisabled, detail: isDisabled ? 'Element is disabled' : 'Element enabled' });

    // 3. Covered by overlay/modal?
    const centerX = rect.left + rect.width / 2;
    const centerY = rect.top + rect.height / 2;
    const topEl = FSB.deepElementFromPoint(centerX, centerY);
    const isCovered = topEl && topEl !== element && !FSB.composedContains(element, topEl) && !FSB.composedContains(topEl, element);
    diagnostic.checks.push({ check: 'not_covered', passed: !isCovered, detail: isCovered ? `Covered by ${topEl.tagName}.${topEl.className?.split?.(' ')?.[0] || ''}` : 'Not covered' });

    // 4. Needs scroll into view?
    const inViewport = rect.top >= 0 && rect.bottom <= window.innerHeight && rect.left >= 0 && rect.right <= window.innerWidth;
    diagnostic.checks.push({ check: 'in_viewport', passed: inViewport, detail: inViewport ? 'In viewport' : `Out of viewport: top=${Math.round(rect.top)}, bottom=${Math.round(rect.bottom)}` });

    // 5. pointer-events: none?
    const pointerNone = style.pointerEvents === 'none';
    diagnostic.checks.push({ check: 'pointer_events', passed: !pointerNone, detail: pointerNone ? 'pointer-events: none' : 'Pointer events enabled' });

    // 6. Inside collapsed details/accordion?
    let collapsed = false;
    let parent = element.parentElement;
    while (parent) {
      if (parent.tagName === 'DETAILS' && !parent.open) { collapsed = true; break; }
      if (parent.getAttribute('aria-expanded') === 'false' && parent.getAttribute('aria-hidden') === 'true') { collapsed = true; break; }
      parent = parent.parentElement;
    }
    diagnostic.checks.push({ check: 'not_collapsed', passed: !collapsed, detail: collapsed ? 'Inside collapsed container' : 'Not collapsed' });

    // 7. Requires hover to become clickable?
    const needsHover = style.visibility === 'hidden' && element.closest('[class*="hover"]') !== null;
    diagnostic.checks.push({ check: 'no_hover_needed', passed: !needsHover, detail: needsHover ? 'May need hover to reveal' : 'No hover dependency detected' });

    // 8. Element still in DOM?
    const inDOM = element.isConnected;
    diagnostic.checks.push({ check: 'in_dom', passed: inDOM, detail: inDOM ? 'In DOM' : 'REMOVED from DOM since snapshot' });

    // Build summary and suggestions
    const failures = diagnostic.checks.filter(c => !c.passed);
    if (failures.length === 0) {
      diagnostic.summary = 'All checks passed -- element appears interactable';
    } else {
      diagnostic.summary = `Failed: ${failures.map(f => f.check).join(', ')}`;
      for (const f of failures) {
        if (f.check === 'not_covered') diagnostic.suggestions.push('Try dismissing the overlay or modal first, then retry');
        if (f.check === 'in_viewport') diagnostic.suggestions.push('Scroll the element into view first');
        if (f.check === 'enabled') diagnostic.suggestions.push('Element is disabled -- wait for it to become enabled or look for an alternative');
        if (f.check === 'visible') diagnostic.suggestions.push('Element is hidden -- it may appear after a user action like clicking a menu or hovering');
        if (f.check === 'pointer_events') diagnostic.suggestions.push('Element has pointer-events:none -- try clicking its parent or a nearby interactive element');
        if (f.check === 'not_collapsed') diagnostic.suggestions.push('Expand the collapsed section first, then retry');
        if (f.check === 'no_hover_needed') diagnostic.suggestions.push('Try hovering over the parent element first to reveal this element');
        if (f.check === 'in_dom') diagnostic.suggestions.push('Element was removed -- page may have updated. Re-read the page and find the new element');
      }
    }
  } else {
    // Element not found at all
    diagnostic.checks.push({ check: 'exists', passed: false, detail: `No element found for selector: ${selector}` });
    diagnostic.summary = 'Element not found in DOM';
    diagnostic.suggestions.push('The element may have been removed or the page changed. Re-read the page content and use updated refs');
  }

  return diagnostic;
}

/**
 * Build a structured failure report for action handlers.
 * Combines diagnostic info, element state snapshot, and natural language suggestions
 * so the AI gets everything it needs to reason about recovery.
 * @param {string} action - Action name (click, type, select, etc.)
 * @param {string} selector - Selector that was used
 * @param {Element|null} element - The element (if found), or null
 * @param {string} error - Error description
 * @param {Object|null} diagnostic - Pre-computed diagnostic from diagnoseElementFailure, or null to auto-compute
 * @returns {Object} Structured failure report
 */
function buildFailureReport(action, selector, element, error, diagnostic = null) {
  const report = {
    success: false,
    action,
    error,
    reason: error,
    diagnostic: diagnostic || (selector ? diagnoseElementFailure(selector, element) : null),
    suggestions: [],
    elementSnapshot: null
  };

  // Build element state snapshot if element exists and is still in DOM
  if (element && element.isConnected) {
    try {
      const rect = element.getBoundingClientRect();
      const style = getComputedStyle(element);
      report.elementSnapshot = {
        tag: element.tagName.toLowerCase(),
        visible: rect.width > 0 && rect.height > 0 && style.display !== 'none',
        disabled: element.disabled || element.getAttribute('aria-disabled') === 'true',
        ariaRole: element.getAttribute('role'),
        ariaExpanded: element.getAttribute('aria-expanded'),
        ariaChecked: element.getAttribute('aria-checked'),
        ariaSelected: element.getAttribute('aria-selected'),
        ariaHidden: element.getAttribute('aria-hidden'),
        parentTag: element.parentElement?.tagName?.toLowerCase(),
        parentRole: element.parentElement?.getAttribute('role'),
        nearbyText: (element.parentElement?.textContent?.trim() || '').substring(0, 100),
        rect: { top: Math.round(rect.top), left: Math.round(rect.left), width: Math.round(rect.width), height: Math.round(rect.height) }
      };
    } catch (e) {
      report.elementSnapshot = { error: 'Could not capture element state' };
    }
  }

  // Build natural language suggestions from diagnostic
  if (report.diagnostic?.suggestions?.length) {
    report.suggestions = report.diagnostic.suggestions;
  } else {
    // Generic suggestions based on error type
    if (error.includes('not found')) {
      report.suggestions.push('The element may have been removed or the page changed. Try re-reading the page to get updated element refs.');
    }
    if (error.includes('disabled')) {
      report.suggestions.push('Wait for the element to become enabled, or look for an alternative action.');
    }
    if (error.includes('timeout')) {
      report.suggestions.push('The page may be loading slowly. Try waiting and retrying, or scroll to ensure the element is visible.');
    }
  }

  return report;
}

/**
 * Heuristic fix engine: tries deterministic DOM-level fixes for common failure patterns.
 * Runs in content script (has DOM access). Called by background.js via HEURISTIC_FIX message.
 * @param {Object} failedAction - The action result that failed (with diagnostic)
 * @returns {Promise<Object>} { resolved: boolean, fix?: string }
 */
async function runHeuristicFix(failedAction) {
  const diagnostic = failedAction.diagnostic;
  if (!diagnostic) return { resolved: false };

  const failures = diagnostic.checks?.filter(c => !c.passed) || [];
  const selector = failedAction.selector || failedAction.selectorTried;

  for (const failure of failures) {
    // Pattern: Element covered by overlay/modal -> try dismissing with Escape
    if (failure.check === 'not_covered') {
      try {
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        await waitForStability('click');
        if (selector) {
          const el = document.querySelector(selector);
          if (el) {
            const retryDiag = diagnoseElementFailure(selector, el);
            const stillCovered = retryDiag.checks.find(c => c.check === 'not_covered' && !c.passed);
            if (!stillCovered) {
              return { resolved: true, fix: 'Dismissed overlay with Escape key' };
            }
          }
        }
      } catch (e) { /* continue to next pattern */ }
    }

    // Pattern: Element needs scroll into view
    if (failure.check === 'in_viewport' && selector) {
      try {
        const el = document.querySelector(selector);
        if (el) {
          el.scrollIntoView({ behavior: 'instant', block: 'center' });
          await waitForStability('scroll');
          return { resolved: true, fix: 'Scrolled element into view' };
        }
      } catch (e) { /* continue */ }
    }

    // Pattern: Element inside collapsed container -> try expanding parent
    if (failure.check === 'not_collapsed' && selector) {
      try {
        const el = document.querySelector(selector);
        if (el) {
          let parent = el.parentElement;
          while (parent) {
            if (parent.tagName === 'DETAILS' && !parent.open) {
              parent.open = true;
              return { resolved: true, fix: 'Expanded collapsed details element' };
            }
            if (parent.getAttribute('aria-expanded') === 'false') {
              parent.click();
              await waitForStability('click');
              return { resolved: true, fix: 'Expanded collapsed accordion' };
            }
            parent = parent.parentElement;
          }
        }
      } catch (e) { /* continue */ }
    }
  }

  return { resolved: false };
}

// =============================================================================
// DIAGNOSTIC MESSAGES AND ACTION RECORDING
// =============================================================================

/**
 * Diagnostic message templates for different failure types
 * Each provides: message, details, suggestions, and optional fields
 */
const DIAGNOSTIC_MESSAGES = {
  elementNotFound: {
    message: 'Element not found',
    getDetails: (context) => `Selector "${context.selector}" did not match any element on the page`,
    suggestions: [
      'Element may not exist yet - check if page is still loading',
      'Selector may be stale - page content may have changed',
      'Element may be inside an iframe or shadow DOM',
      'Try using a more specific or alternative selector'
    ]
  },
  elementNotVisible: {
    message: 'Element not visible',
    getDetails: (context) => {
      const style = context.style || {};
      return `Element exists but is not visible: display=${style.display || 'unknown'}, visibility=${style.visibility || 'unknown'}, opacity=${style.opacity || 'unknown'}`;
    },
    suggestions: [
      'Element may be hidden by CSS - check parent containers',
      'Element may require scroll into view',
      'Element may be covered by overlay or modal',
      'Wait for animation to complete'
    ]
  },
  elementDisabled: {
    message: 'Element disabled',
    getDetails: (context) => `Element has disabled=${context.disabled}, aria-disabled=${context.ariaDisabled || 'false'}`,
    suggestions: [
      'Wait for element to become enabled',
      'Check if prerequisite actions are needed (form validation, etc.)',
      'Fill required fields before interacting with this element'
    ]
  },
  clickIntercepted: {
    message: 'Click intercepted by overlay',
    getDetails: (context) => {
      const cover = context.coveringElement || {};
      return `Click would hit ${cover.tagName || 'unknown'}.${typeof cover.className === 'string' ? cover.className : ''} instead of target`;
    },
    suggestions: [
      'Close any modal or overlay first',
      'Scroll to bring element into view',
      'Wait for animation to complete',
      'Try clicking the covering element to dismiss it'
    ]
  },
  noEffect: {
    message: 'Action had no effect',
    getDetails: (context) => `${context.action || 'Action'} executed but no expected changes detected`,
    suggestions: [
      'Element may not be interactive (decoration only)',
      'JavaScript event handler may not be attached',
      'Try alternative selector or action method',
      'Element may require focus before interaction'
    ]
  },
  notReady: {
    message: 'Element not ready',
    getDetails: (context) => {
      const checks = context.checks || {};
      const failed = Object.entries(checks)
        .filter(([key, val]) => val && !val.passed)
        .map(([key]) => key);
      return `Element failed readiness checks: ${failed.join(', ') || 'unknown'}`;
    },
    suggestions: [
      'Wait for element to stabilize',
      'Element may be animating or transitioning',
      'Check if element is covered by another element',
      'Ensure element is within viewport'
    ]
  }
};

/**
 * Generates a diagnostic object for a specific failure type
 * @param {string} failureType - One of: elementNotFound, elementNotVisible, elementDisabled, clickIntercepted, noEffect, notReady
 * @param {Object} context - Context data for the failure (selector, style, checks, etc.)
 * @returns {Object} Diagnostic object with message, details, suggestions, and context-specific fields
 */
function generateDiagnostic(failureType, context = {}) {
  const template = DIAGNOSTIC_MESSAGES[failureType];

  if (!template) {
    return {
      message: failureType || 'Unknown failure',
      details: JSON.stringify(context),
      suggestions: ['Check the logs for more information']
    };
  }

  const diagnostic = {
    message: template.message,
    details: template.getDetails(context),
    suggestions: template.suggestions
  };

  // Add context-specific fields
  if (context.selector) {
    diagnostic.tried = Array.isArray(context.tried) ? context.tried : [context.selector];
  }

  if (context.coveringElement) {
    diagnostic.coveringElement = {
      tagName: context.coveringElement.tagName,
      className: FSB.getClassName(context.coveringElement),
      id: context.coveringElement.id
    };
  }

  if (context.checks) {
    diagnostic.checkResults = context.checks;
  }

  return diagnostic;
}

/**
 * Captures details about an element for action recording
 * @param {Element|null} element - The DOM element to capture details from
 * @returns {Object|null} Element details including visibility, position, interactability, or null if element is null
 */
function captureElementDetails(element) {
  if (!element) return null;

  try {
    const rect = element.getBoundingClientRect();
    const style = window.getComputedStyle(element);
    const viewportHeight = window.innerHeight;
    const viewportWidth = window.innerWidth;

    return {
      // Basic identity
      tagName: element.tagName,
      id: element.id || null,
      className: FSB.getClassName(element) || null,
      text: (element.innerText || element.textContent || '').substring(0, 50),

      // Visibility state
      isVisible: style.display !== 'none' &&
                 style.visibility !== 'hidden' &&
                 parseFloat(style.opacity) > 0,
      isEnabled: !element.disabled && element.getAttribute('aria-disabled') !== 'true',
      isInViewport: rect.top >= 0 && rect.left >= 0 &&
                    rect.bottom <= viewportHeight &&
                    rect.right <= viewportWidth,

      // Position
      boundingRect: {
        x: Math.round(rect.x),
        y: Math.round(rect.y),
        width: Math.round(rect.width),
        height: Math.round(rect.height)
      }
    };
  } catch (error) {
    // Return minimal info on error
    return {
      tagName: element.tagName || 'UNKNOWN',
      error: error.message
    };
  }
}

/**
 * ActionRecorder class for structured action logging
 * Records every action attempt with full context for debugging and replay
 */
class ActionRecorder {
  constructor() {
    this.records = [];
    this.currentSessionId = null;
  }

  /**
   * Sets the current session ID for all subsequent records
   * @param {string} sessionId - The session ID to associate with records
   */
  setSession(sessionId) {
    this.currentSessionId = sessionId;
  }

  /**
   * Records an action with full context
   * @param {string|null} actionId - Unique action ID (generated if not provided)
   * @param {string} tool - The tool/action name (e.g., 'click', 'type')
   * @param {Object} params - Original parameters passed to the tool
   * @param {Object} data - Additional data (selectorTried, elementFound, coordinates, success, etc.)
   * @returns {string} The action ID for reference
   */
  record(actionId, tool, params, data = {}) {
    const id = actionId || crypto.randomUUID();

    const record = {
      actionId: id,
      sessionId: this.currentSessionId,
      timestamp: Date.now(),
      tool,
      params,
      // Spread additional data fields
      selectorTried: data.selectorTried || null,
      selectorUsed: data.selectorUsed || null,
      elementFound: data.elementFound !== undefined ? data.elementFound : null,
      elementDetails: data.elementDetails || null,
      coordinatesUsed: data.coordinatesUsed || null,
      coordinateSource: data.coordinateSource || null,
      success: data.success !== undefined ? data.success : null,
      error: data.error || null,
      hadEffect: data.hadEffect !== undefined ? data.hadEffect : null,
      effectDetails: data.effectDetails || null,
      diagnostic: data.diagnostic || null,
      duration: data.duration || null
    };

    // Store in local records
    this.records.push(record);

    // Keep records bounded
    if (this.records.length > 1000) {
      this.records = this.records.slice(-500);
    }

    // Log via logger if available
    if (logger && logger.logActionRecord) {
      logger.logActionRecord(record);
    }

    return id;
  }

  /**
   * Returns all recorded actions
   * @returns {Array} All action records
   */
  getRecords() {
    return this.records;
  }

  /**
   * Clears all records
   */
  clear() {
    this.records = [];
  }
}

// Create singleton instance
const actionRecorder = new ActionRecorder();

/**
 * SPEED-01: Detects the outcome of an action to determine appropriate wait strategy
 * Classifies outcomes: navigation, network, majorDOMChange, minorDOMChange, elementStateChange, noChange
 * @param {Object} preState - State captured before action (from captureActionState)
 * @param {Object} postState - State captured after action (from captureActionState)
 * @param {Object} actionResult - Result from action handler (contains verification info)
 * @returns {Object} Outcome { type, confidence, details }
 */
function detectActionOutcome(preState, postState, actionResult = {}) {
  // Calculate deltas
  const elementDelta = Math.abs((postState?.elementCount || 0) - (preState?.elementCount || 0));
  const textDelta = Math.abs((postState?.bodyTextLength || 0) - (preState?.bodyTextLength || 0));

  // Priority 1: Navigation detected (URL changed)
  if (preState?.url && postState?.url && preState.url !== postState.url) {
    return {
      type: 'navigation',
      confidence: 'HIGH',
      details: {
        fromUrl: preState.url,
        toUrl: postState.url
      }
    };
  }

  // Priority 2: Network activity (actionResult indicates network or pending requests)
  if (actionResult?.triggeredNetwork || (postState?.pendingRequests && postState.pendingRequests > 0)) {
    return {
      type: 'network',
      confidence: 'HIGH',
      details: {
        triggeredNetwork: actionResult?.triggeredNetwork || false,
        pendingRequests: postState?.pendingRequests || 0
      }
    };
  }

  // Priority 3: Major DOM change (significant element or text changes)
  if (elementDelta > 10 || textDelta > 500) {
    return {
      type: 'majorDOMChange',
      confidence: 'HIGH',
      details: {
        elementDelta,
        textDelta
      }
    };
  }

  // Priority 4: Minor DOM change (any element or text change)
  if (elementDelta > 0 || textDelta > 0) {
    return {
      type: 'minorDOMChange',
      confidence: 'MEDIUM',
      details: {
        elementDelta,
        textDelta
      }
    };
  }

  // Priority 5: Element state change (class, aria-expanded, etc.)
  const changes = actionResult?.verification?.changes || {};
  if (changes.classChanged || changes.ariaExpandedChanged ||
      changes.ariaSelectedChanged || changes.ariaPressedChanged ||
      changes.dataStateChanged || changes.openChanged) {
    return {
      type: 'elementStateChange',
      confidence: 'HIGH',
      details: {
        classChanged: changes.classChanged,
        ariaExpandedChanged: changes.ariaExpandedChanged,
        ariaSelectedChanged: changes.ariaSelectedChanged,
        ariaPressedChanged: changes.ariaPressedChanged
      }
    };
  }

  // Default: No detectable change
  return {
    type: 'noChange',
    confidence: 'HIGH',
    details: {
      elementDelta,
      textDelta,
      reason: 'No detectable outcome from action'
    }
  };
}

/**
 * Waits for page stability - both DOM stable AND network quiet
 * Enhanced version of waitForDOMStable with proper network request tracking
 * @param {Object} options - Configuration options
 * @param {number} options.maxWait - Maximum wait time in ms (default: 5000)
 * @param {number} options.stableTime - DOM must be stable for this long in ms (default: 500)
 * @param {number} options.networkQuietTime - No network activity for this long in ms (default: 300)
 * @param {string} [options.settle] - 'action' or 'confirmed' on the last wait
 *   after an MCP action (see below); ignored when no settle window is open
 * @returns {Promise<Object>} Stability info { stable, timedOut, domStableFor, networkQuietFor, pendingRequests, waitTime }
 */
async function waitForPageStability(options = {}) {
  let {
    maxWait = 5000,
    stableTime = 500,
    networkQuietTime = 300,
    uiReadySelector = null  // CSS selector -- if this element is enabled/visible, proceed even with pending network
  } = options;

  // An MCP action's change report waits for the page to settle after the
  // action. When the service worker sent the action a settle window
  // (content/messaging.js keeps it on FSB._mcpSettleWindow), the action's
  // last wait, tagged with `settle`, stands for that wait, and the report is
  // taken as soon as the action answers (ws/mcp-tool-dispatcher.js
  // wrapWithChangeReport). 'action' lasts at least the window, so a change
  // that lands that long after the action is still seen. 'confirmed', for a
  // control whose new state already holds, needs only 100 ms of quiet.
  // Neither waits on the network clock: this script's world never sees the
  // page's own requests, so that clock only adds a fixed floor.
  // With adaptive waits (the window carries quietMs and fullMs) 'action' is
  // short, and 'late' is the rest of the window for an action whose effect
  // has not shown yet (fsbAwaitLateEffect): it ends early once the page has
  // changed and gone quiet again. A page that was quiet when the wait before
  // it ended has been quiet since then.
  let minWait = 0;
  let endOnChange = false;
  const settleWindow = options.settle && typeof FSB !== 'undefined' && FSB ? FSB._mcpSettleWindow : null;
  if (settleWindow && typeof settleWindow === 'object') {
    settleWindow.consumed = true;
    if (!Number.isFinite(settleWindow.startedAt)) settleWindow.startedAt = Date.now();
    networkQuietTime = 0;
    if (options.settle === 'confirmed') {
      stableTime = Math.min(stableTime, 100);
    } else if (options.settle === 'late') {
      minWait = Math.min(Math.max(0, Number(options.minWait) || 0), maxWait);
      endOnChange = true;
    } else {
      minWait = Math.min(Math.max(0, Number(settleWindow.minMs) || 0), maxWait);
      // With adaptive waits the service worker watches the page's requests
      // itself and asks only for a short quiet time here.
      if (Number.isFinite(settleWindow.quietMs)) stableTime = Math.min(stableTime, settleWindow.quietMs);
    }
  }

  // With adaptive waits the wait also lasts until what the action set in
  // motion has come to rest, to the end of its window at most: transitions
  // and animations (fsbPageMoves), a style that a script changes frame by
  // frame, and a page that glides.
  const restsBy = settleWindow && options.settle !== 'confirmed' && Number.isFinite(settleWindow.fullMs)
    ? settleWindow.startedAt + settleWindow.fullMs : 0;
  const restMs = 40;
  let lastMotion = 0;
  const noteScroll = () => { lastMotion = Date.now(); };

  // A hidden page in Safari runs a timer on time only while it is nested
  // fewer than five deep: a timer set during a timer's callback, or during
  // the promise jobs that callback starts, is one level deeper, and an
  // interval goes one level deeper on each tick. A timer nested deeper fires
  // on a grid that widens the longer the tab stays hidden, so the 50 ms
  // check below stalls after about 200 ms, and a click that waits 450 ms
  // used to answer only from the safety timer, after two seconds. So the
  // check also runs from one-shot timers: one armed for the earliest moment
  // the wait can end (re-armed when the page changes) and one at maxWait.
  // In a hidden page the wait also starts and ends on a fresh task
  // (fsbNextTask), so its timers and the caller's next ones start at the
  // first level again. A visible page checks every 50 ms as before.
  if (fsbDocumentHidden()) await fsbNextTask();

  const startTime = Date.now();
  let lastDOMChange = endOnChange && Number.isFinite(settleWindow.quietSince) ? settleWindow.quietSince : Date.now();
  let lastNetworkActivity = Date.now();
  let pendingRequestCount = 0;
  let domChangeCount = 0;
  let networkRequestCount = 0;

  let finished = false;
  let resolveWait = null;
  let checkInterval = null;
  let wakeTimer = null;
  let wakeAt = 0;
  let deadlineTimer = null;
  let safetyTimer = null;

  // Store original functions
  const originalFetch = window.fetch;
  const originalXHROpen = XMLHttpRequest.prototype.open;
  const originalXHRSend = XMLHttpRequest.prototype.send;

  const restore = () => {
    window.fetch = originalFetch;
    XMLHttpRequest.prototype.open = originalXHROpen;
    XMLHttpRequest.prototype.send = originalXHRSend;
  };

  // Ends the wait once, whichever timer sees it first.
  const finish = (result) => {
    if (finished) return;
    finished = true;
    if (settleWindow) settleWindow.quietSince = lastDOMChange;
    if (restsBy) document.removeEventListener('scroll', noteScroll, true);
    clearInterval(checkInterval);
    if (wakeTimer !== null) clearTimeout(wakeTimer);
    clearTimeout(deadlineTimer);
    clearTimeout(safetyTimer);
    observer.disconnect();
    restore();
    if (fsbDocumentHidden()) fsbNextTask().then(() => resolveWait(result));
    else resolveWait(result);
  };

  const check = (atDeadline) => {
    if (finished) return;
    const now = Date.now();
    const totalTime = now - startTime;
    const domStableFor = now - lastDOMChange;
    const networkQuietFor = now - lastNetworkActivity;

    // Check if both DOM and network are stable
    const isDOMStable = domStableFor >= stableTime;
    const isNetworkQuiet = networkQuietFor >= networkQuietTime && pendingRequestCount === 0;
    const windowOpen = totalTime < minWait && !(endOnChange && domChangeCount > 0);
    let isStable = isDOMStable && isNetworkQuiet && !windowOpen;
    if (isStable && now < restsBy) {
      if (fsbPageMoves(settleWindow.before)) lastMotion = now;
      isStable = now - lastMotion >= restMs;
    }
    const hasTimedOut = atDeadline || totalTime >= maxWait;

    // UI-ready override: if the target element is interactable, proceed even if network isn't quiet
    if (uiReadySelector && isDOMStable && !isStable && !windowOpen) {
      try {
        const readyEl = document.querySelector(uiReadySelector);
        if (readyEl) {
          const isReady = !readyEl.disabled &&
            readyEl.getAttribute('aria-disabled') !== 'true' &&
            getComputedStyle(readyEl).pointerEvents !== 'none' &&
            readyEl.getBoundingClientRect().width > 0;
          if (isReady) {
            finish({
              stable: true,
              timedOut: false,
              domStableFor,
              networkQuietFor,
              pendingRequests: pendingRequestCount,
              waitTime: totalTime,
              domChangeCount,
              networkRequestCount,
              reason: 'ui_ready'
            });
            return;
          }
        }
      } catch (e) { /* uiReadySelector check failed, fall through to normal logic */ }
    }

    if (isStable || hasTimedOut) {
      // Log for debugging
      if (logger && FSB.sessionId) {
        logger.logTiming(FSB.sessionId, 'WAIT', 'page_stability', totalTime, {
          domChanges: domChangeCount,
          networkRequests: networkRequestCount,
          pendingRequests: pendingRequestCount,
          stable: isStable
        });
      }

      finish({
        stable: isStable,
        timedOut: hasTimedOut && !isStable,
        domStableFor,
        networkQuietFor,
        pendingRequests: pendingRequestCount,
        waitTime: totalTime,
        domChangeCount,
        networkRequestCount,
        reason: isStable ? 'stable' : (hasTimedOut ? 'timeout' : 'pending')
      });
    }
  };

  // Arms the one-shot check for the earliest moment the wait can end: the
  // settle window has passed and both clocks have been quiet long enough.
  // A request in flight arms nothing; its end arms the check again.
  const armWake = () => {
    if (finished || pendingRequestCount > 0) return;
    const windowEndsAt = endOnChange && domChangeCount > 0 ? startTime : startTime + minWait;
    const at = Math.max(windowEndsAt, lastDOMChange + stableTime, lastNetworkActivity + networkQuietTime, lastMotion + restMs);
    if (wakeTimer !== null) {
      if (at === wakeAt) return;
      clearTimeout(wakeTimer);
    }
    wakeAt = at;
    wakeTimer = setTimeout(() => {
      wakeTimer = null;
      check(false);
      armWake();
    }, Math.max(1, at - Date.now()));
  };

  // Track fetch requests with proper completion tracking
  window.fetch = function(...args) {
    pendingRequestCount++;
    networkRequestCount++;
    lastNetworkActivity = Date.now();
    return originalFetch.apply(this, args).finally(() => {
      pendingRequestCount--;
      lastNetworkActivity = Date.now();
      armWake();
    });
  };

  // Track XHR requests with proper completion tracking
  XMLHttpRequest.prototype.open = function(...args) {
    networkRequestCount++;
    lastNetworkActivity = Date.now();
    armWake();
    return originalXHROpen.apply(this, args);
  };

  XMLHttpRequest.prototype.send = function(...args) {
    pendingRequestCount++;
    lastNetworkActivity = Date.now();

    // Track completion
    this.addEventListener('loadend', () => {
      pendingRequestCount--;
      lastNetworkActivity = Date.now();
      armWake();
    }, { once: true });

    return originalXHRSend.apply(this, args);
  };

  // Create mutation observer
  const observer = new MutationObserver((mutations) => {
    // Filter out trivial changes (loading indicators, etc.)
    const significantMutations = mutations.filter(mutation => {
      if (restsBy && mutation.attributeName === 'style') {
        if (besideControl(mutation.target, settleWindow.before || {})) lastMotion = Date.now();
        return false;
      }
      if (mutation.type === 'attributes' && mutation.attributeName === 'style') {
        const target = mutation.target;
        if (target.classList && (
          target.classList.contains('loading') ||
          target.classList.contains('spinner') ||
          target.classList.contains('progress')
        )) {
          return false;
        }
      }
      return true;
    });

    if (significantMutations.length > 0) {
      domChangeCount += significantMutations.length;
      lastDOMChange = Date.now();
      armWake();
    }
  });

  try {
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeOldValue: false,
      characterData: true,
      attributeFilter: ['class', 'id', 'data-state', 'aria-expanded', 'aria-hidden', 'aria-selected', ...(restsBy ? ['style'] : [])]
    });
    if (restsBy) document.addEventListener('scroll', noteScroll, { capture: true, passive: true });

    return await new Promise((resolve) => {
      resolveWait = resolve;
      checkInterval = setInterval(() => check(false), 50);
      armWake();
      deadlineTimer = setTimeout(() => check(true), maxWait);

      // Safety timeout
      safetyTimer = setTimeout(() => {
        finish({
          stable: false,
          timedOut: true,
          domStableFor: Date.now() - lastDOMChange,
          networkQuietFor: Date.now() - lastNetworkActivity,
          pendingRequests: pendingRequestCount,
          waitTime: maxWait + 1000,
          domChangeCount,
          networkRequestCount,
          reason: 'safety_timeout'
        });
      }, maxWait + 1000);
    });
  } catch (error) {
    // Ensure restoration on error
    finished = true;
    observer.disconnect();
    if (restsBy) document.removeEventListener('scroll', noteScroll, true);
    restore();

    return {
      stable: false,
      timedOut: false,
      error: error.message,
      waitTime: Date.now() - startTime,
      reason: 'error'
    };
  }
}

// Whether a node is the page's, beside the control an action is on.
function besideControl(node, before) {
  return !!node && !(before.control && before.control.contains(node))
    && !(typeof FSB.isFsbNode === 'function' && FSB.isFsbNode(node));
}

/**
 * Whether a transition or an animation that began with an action still runs:
 * a dialog that fades in, a drawer, a fold. Neither the DOM nor a request
 * says when it ends. Until then a page may ignore the next click (Bootstrap
 * does), and a picture shows it half way. `before` is what the action's
 * window noted, { clock, control }. What moves on the control itself (a
 * ripple, a chevron), what never ends, and a change of colour do not count.
 */
function fsbPageMoves(before) {
  if (!before || typeof document.getAnimations !== 'function') return false;
  try {
    return document.getAnimations().some((animation) => animation.playState === 'running'
      && (animation.startTime === null || animation.startTime > before.clock)
      && !/color|shadow|outline|fill|stroke|background/.test(animation.transitionProperty || '')
      && !!animation.effect && Number.isFinite(animation.effect.getComputedTiming().endTime)
      && besideControl(animation.effect.target, before));
  } catch (e) {
    return false;
  }
}

/** Whether this document is hidden (a background tab or a minimised window). */
function fsbDocumentHidden() {
  return typeof document !== 'undefined' && !!document && document.visibilityState === 'hidden';
}

/**
 * Resolves on a new task, posted through a MessageChannel. A hidden page
 * throttles deeply nested timers (see waitForPageStability), and a message
 * task is not a timer, so timers set after it start at the first nesting
 * level again. Without MessageChannel it resolves at once.
 */
function fsbNextTask() {
  if (typeof MessageChannel !== 'function') return Promise.resolve();
  return new Promise((resolve) => {
    const channel = new MessageChannel();
    channel.port1.onmessage = () => {
      channel.port1.close();
      resolve();
    };
    channel.port2.postMessage(0);
  });
}

/**
 * For an action that has waited out its last wait and does not see its effect.
 * With adaptive waits that wait is short, so the effect may still be on its
 * way (a request's answer, a timer). This waits for the page to change and go
 * quiet again, or for the end of the window an action waits without adaptive
 * waits (fullMs, counted from the first wait), and resolves true: judge again.
 * It resolves false at once when there is nothing left to wait for (no
 * adaptive window, or the window has passed), so a caller loops on it:
 *
 *   while (!seen && await fsbAwaitLateEffect()) seen = judge();
 *
 * An action whose effect shows answers early; one that reports no effect has
 * looked for as long as it did before. What counts as showing is up to
 * fsbEffectReached.
 */
async function fsbAwaitLateEffect() {
  const settleWindow = typeof FSB !== 'undefined' && FSB ? FSB._mcpSettleWindow : null;
  if (!settleWindow || typeof settleWindow !== 'object') return false;
  const fullMs = Number(settleWindow.fullMs);
  const startedAt = Number(settleWindow.startedAt);
  if (!Number.isFinite(fullMs) || !Number.isFinite(startedAt)) return false;
  const left = startedAt + fullMs - Date.now();
  if (left <= 0) return false;
  const quietMs = Number.isFinite(settleWindow.quietMs) ? settleWindow.quietMs : 200;
  await waitForPageStability({
    // A page that keeps changing ends the wait a second after the action,
    // as it ends an action's wait without adaptive waits.
    maxWait: Math.max(left, startedAt + 1000 - Date.now()),
    stableTime: quietMs,
    minWait: left,
    settle: 'late'
  });
  return true;
}

/**
 * Whether what an action did has reached the page, so that with adaptive
 * waits it may answer before its window ends. A sign on the control itself (a
 * class, focus, a pressed, selected or expanded state, "Save" that now says
 * "Saving") is often only the first half: the content follows from a timer, a
 * socket or the end of a transition, and no request announces it. A loading
 * sign that was not there before says the same. An action that has seen no
 * more than that looks on (fsbAwaitLateEffect).
 */
function fsbEffectReached(preState, postState, changes) {
  if (!changes) return false;
  if (changes.navigationStarted) return true;
  const before = pageBesideControl.get(preState);
  const after = pageBesideControl.get(postState);
  if (!before || !after) {
    return !!(changes.contentChanged || changes.elementCountChanged || changes.relatedVisibilityChanged);
  }
  if (after.loading > before.loading) return false;
  // As much as detectChanges asks for.
  if (Math.abs(after.words - before.words) > 10 || Math.abs(after.elements - before.elements) > 2) return true;
  // A part beside the control that shows now, or is gone. One whose height or
  // opacity has changed may still be opening, or fading out for another.
  return (postState.relatedElements || []).some((now, i) => {
    const then = (preState.relatedElements || [])[i];
    return !!then && then.tagName === now.tagName
      && (then.display !== now.display || then.visibility !== now.visibility || then.ariaHidden !== now.ariaHidden);
  });
}

/**
 * For an action that does not judge its effect itself: after its last wait,
 * looks on until the effect has reached the page or the window has passed.
 * preState is the state from before the action, or null without a window.
 */
async function fsbAwaitEffect(preState, element, actionType) {
  if (!preState) return;
  for (;;) {
    const postState = captureActionState(element, actionType);
    if (fsbEffectReached(preState, postState, detectChanges(preState, postState))) return;
    if (!(await fsbAwaitLateEffect())) return;
  }
}

// A browser glides over this many pixels within the 450 ms an action used to
// wait (Chrome: the root of the distance, in sixtieths of a second). Over a
// long page it glides for a second and a half.
const GLIDE_PIXELS = 700;

/**
 * Resolves once the element has come to rest after a scroll, after maxMs at
 * the latest. A glide changes nothing in the DOM, so waitForPageStability
 * takes a page in the middle of one for a quiet page.
 */
async function fsbAwaitScrollEnd(element, maxMs = 1000) {
  if (fsbDocumentHidden()) return;
  const position = () => {
    const rect = element.getBoundingClientRect();
    return [rect.top, rect.left];
  };
  const startedAt = Date.now();
  let last = position();
  let moved = false;
  let still = 0;
  // Two still samples, for a glide that has not begun; one once it has moved.
  while (still < (moved ? 1 : 2) && Date.now() - startedAt < maxMs) {
    await new Promise((resolve) => setTimeout(resolve, 50));
    const now = position();
    if (now.every((value, i) => Math.abs(value - last[i]) < 1)) still++;
    else { still = 0; moved = true; }
    last = now;
  }
}

// =============================================================================
// END ACTION VERIFICATION UTILITIES
// =============================================================================

/**
 * Generic ARIA binary state pre-check.
 * Checks whether an element is already in the target state (checked, expanded, etc.)
 * to prevent unnecessary toggles (double-toggling).
 * @param {Element} element - The DOM element to check
 * @param {string} intent - One of: check, uncheck, expand, collapse, select, deselect, press, unpress
 * @returns {Object} { shouldAct, reason, currentState?, targetState?, attribute? }
 */
function checkBinaryState(element, intent) {
  const stateMap = {
    check: { attr: 'aria-checked', target: 'true', current: element.getAttribute('aria-checked') },
    uncheck: { attr: 'aria-checked', target: 'false', current: element.getAttribute('aria-checked') },
    expand: { attr: 'aria-expanded', target: 'true', current: element.getAttribute('aria-expanded') },
    collapse: { attr: 'aria-expanded', target: 'false', current: element.getAttribute('aria-expanded') },
    select: { attr: 'aria-selected', target: 'true', current: element.getAttribute('aria-selected') },
    deselect: { attr: 'aria-selected', target: 'false', current: element.getAttribute('aria-selected') },
    press: { attr: 'aria-pressed', target: 'true', current: element.getAttribute('aria-pressed') },
    unpress: { attr: 'aria-pressed', target: 'false', current: element.getAttribute('aria-pressed') }
  };

  const mapping = stateMap[intent];

  // Check native checkbox/radio checked property first
  if (element.type === 'checkbox' || element.type === 'radio') {
    if (intent === 'check' && element.checked) {
      return { shouldAct: false, reason: 'already_in_state', currentState: 'true', targetState: 'true', attribute: 'checked (native)' };
    }
    if (intent === 'uncheck' && !element.checked) {
      return { shouldAct: false, reason: 'already_in_state', currentState: 'false', targetState: 'false', attribute: 'checked (native)' };
    }
  }

  if (!mapping) return { shouldAct: true, reason: 'unknown_intent' };

  // Try ARIA attribute first
  if (mapping.current !== null) {
    if (mapping.current === mapping.target) {
      return {
        shouldAct: false,
        reason: 'already_in_state',
        currentState: mapping.current,
        targetState: mapping.target,
        attribute: mapping.attr
      };
    }
    return { shouldAct: true, reason: 'state_change_needed', currentState: mapping.current, targetState: mapping.target };
  }

  // Fallback: check data-state attribute
  const dataState = element.getAttribute('data-state');
  if (dataState !== null) {
    const dataStateMap = {
      check: ['checked'],
      uncheck: ['unchecked', ''],
      expand: ['open', 'expanded'],
      collapse: ['closed', 'collapsed'],
      select: ['selected', 'active'],
      deselect: ['unselected', 'inactive']
    };
    const targetStates = dataStateMap[intent];
    if (targetStates && targetStates.includes(dataState)) {
      return {
        shouldAct: false,
        reason: 'already_in_state',
        currentState: dataState,
        targetState: targetStates[0],
        attribute: 'data-state'
      };
    }
    if (targetStates) {
      return { shouldAct: true, reason: 'state_change_needed', currentState: dataState, targetState: targetStates[0] };
    }
  }

  return { shouldAct: true, reason: 'no_aria_state' };
}

// ============================================================================
// STABILITY PROFILES -- observation-based waits replacing hardcoded setTimeout
// Each profile tunes maxWait, stableTime, and networkQuietTime for its use case.
// ============================================================================
const STABILITY_PROFILES = {
  scroll:         { maxWait: 2000, stableTime: 200, networkQuietTime: 150 },
  click:          { maxWait: 3000, stableTime: 300, networkQuietTime: 200 },
  type_keystroke: { maxWait:  500, stableTime:  50, networkQuietTime:  50 },
  type_complete:  { maxWait: 2000, stableTime: 200, networkQuietTime: 150 },
  select:         { maxWait: 2000, stableTime: 300, networkQuietTime: 200 },
  light:          { maxWait: 1000, stableTime: 150, networkQuietTime: 100 }
};

/**
 * Convenience wrapper for waitForPageStability using named profiles.
 * @param {string} profile - One of the STABILITY_PROFILES keys (default: 'click')
 * @param {Object} [overrides] - Optional overrides merged onto the profile options
 * @returns {Promise<Object>} Stability result from waitForPageStability
 */
async function waitForStability(profile = 'click', overrides = {}) {
  const base = STABILITY_PROFILES[profile] || STABILITY_PROFILES.click;
  return waitForPageStability({ ...base, ...overrides });
}

/**
 * Find the element whose rendered text contains `text`: the last match in page
 * order that has a size, which is the innermost one. The content of an open
 * shadow root counts where its host sits; closed roots stay private to their
 * page. (The click tool's old "first visible match" fallback could never find
 * one the last-match pass had missed, so it is gone.)
 * @param {string} text
 * @returns {{element: Element|null, candidateCount: number}}
 */
function findVisibleElementByText(text) {
  const searchText = String(text || '').toLowerCase();
  const candidates = [];
  if (!searchText || !document.body) return { element: null, candidateCount: 0 };

  const MAX_SHADOW_DEPTH = 8;
  const collect = (scope, depth) => {
    const descends = (node) => depth < MAX_SHADOW_DEPTH && !!node.shadowRoot
      && !(typeof FSB.isFsbElement === 'function' && FSB.isFsbElement(node));
    // TreeWalker visits elements in page order. A match is recorded as it is
    // visited; the walker returns only hosts, whose roots are searched before
    // the walk moves past them.
    const walker = document.createTreeWalker(scope, NodeFilter.SHOW_ELEMENT, {
      acceptNode: (node) => {
        // Skip invisible containers early
        const style = window.getComputedStyle(node);
        if (style.display === 'none' || style.visibility === 'hidden') {
          return NodeFilter.FILTER_REJECT; // Skip node and its children
        }
        // Use innerText (rendered text only) for accuracy
        const nodeText = (node.innerText || node.textContent || '').toLowerCase();
        if (nodeText.includes(searchText)) candidates.push(node);
        return descends(node) ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP;
      }
    });
    let host;
    while ((host = walker.nextNode())) {
      collect(host.shadowRoot, depth + 1);
    }
  };
  collect(document.body, 0);

  // Find the most specific match: prefer the deepest (most nested) element
  // whose text matches, as it is closest to the actual text content.
  // Filter for visibility: non-zero dimensions.
  for (let i = candidates.length - 1; i >= 0; i--) {
    const rect = candidates[i].getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) return { element: candidates[i], candidateCount: candidates.length };
  }
  return { element: null, candidateCount: candidates.length };
}

/**
 * The element to act on after readiness scrolled the page. Scrolling moves
 * nodes and does not replace them, so the node already found stays the target
 * while it is in the page. A snapshot ref names one node and is never
 * re-targeted. Anything else is looked up again with `reresolve`.
 * @param {Element|null} element
 * @param {Object} params
 * @param {function(): (Element|null)} reresolve
 * @returns {{element: Element|null, error?: string}}
 */
function refetchAfterScroll(element, params, reresolve) {
  if (element && element.isConnected) return { element };
  if (params && params.ref) {
    return {
      element: null,
      error: `Element became stale after scrolling: ref "${params.ref}" no longer names a node on the page. Take a new snapshot and use its refs.`
    };
  }
  let again = null;
  try {
    again = reresolve();
  } catch (_error) {
    again = null;
  }
  return again ? { element: again } : { element: null, error: 'Element became stale after scrolling' };
}

/**
 * Find the submit button within a form element using priority-ordered selectors.
 * Priority: button[type=submit] > input[type=submit] > last non-reset button > input[type=image]
 * @param {HTMLFormElement} formElement - The form to search within
 * @returns {HTMLElement|null} The submit button or null if not found
 */
function findSubmitButton(formElement) {
  if (!formElement) return null;
  // Priority 1: explicit submit buttons
  const explicitSubmit = formElement.querySelector('button[type="submit"], input[type="submit"]');
  if (explicitSubmit && !explicitSubmit.disabled) return explicitSubmit;
  // Priority 2: last non-reset, non-button-type button (common pattern)
  const buttons = formElement.querySelectorAll('button:not([type="reset"]):not([type="button"])');
  for (let i = buttons.length - 1; i >= 0; i--) {
    if (!buttons[i].disabled) return buttons[i];
  }
  // Priority 3: input[type=image] (rare submit variant)
  const imageSubmit = formElement.querySelector('input[type="image"]');
  if (imageSubmit && !imageSubmit.disabled) return imageSubmit;
  return null;
}

/**
 * Detect the current site's search input using a 5-tier DOM heuristic cascade.
 * No AI calls -- pure DOM queries with visibility filtering.
 *
 * Tier 1: input[type="search"]
 * Tier 2: [role="search"] input/textarea
 * Tier 3: input[name="q"], input[name="query"], etc.
 * Tier 4: input[placeholder*="Search" i], input[aria-label*="search" i], etc.
 * Tier 5: form[action*="search"] input[type="text"], form[action*="search"] input:not([type])
 *
 * @returns {Object|null} { element, tier, selector } or null if no visible match
 */
function detectSiteSearchInput() {
  const tiers = [
    { tier: 1, selector: 'input[type="search"]' },
    { tier: 2, selector: '[role="search"] input, [role="search"] textarea' },
    { tier: 3, selector: 'input[name="q"], input[name="query"], input[name="search_query"], input[name="search"], input[name="keyword"], input[name="keywords"]' },
    { tier: 4, selector: 'input[placeholder*="Search" i], input[aria-label*="search" i], textarea[placeholder*="Search" i]' },
    { tier: 5, selector: 'form[action*="search"] input[type="text"], form[action*="search"] input:not([type])' }
  ];

  for (const { tier, selector } of tiers) {
    const candidates = document.querySelectorAll(selector);
    if (candidates.length === 0) continue;

    // Filter by visibility: offsetParent !== null OR computed display !== 'none'
    const visible = Array.from(candidates).filter(el => {
      if (el.offsetParent === null) {
        const style = window.getComputedStyle(el);
        if (style.display === 'none' || style.visibility === 'hidden') return false;
        // offsetParent can be null for position:fixed elements -- check explicitly
        if (style.position !== 'fixed' && style.position !== 'sticky') return false;
      }
      return true;
    });

    if (visible.length === 0) continue;

    // Prefer elements in viewport
    const inViewport = visible.filter(el => {
      const rect = el.getBoundingClientRect();
      return rect.top >= 0 && rect.left >= 0 &&
             rect.bottom <= (window.innerHeight || document.documentElement.clientHeight) &&
             rect.right <= (window.innerWidth || document.documentElement.clientWidth) &&
             rect.width > 0 && rect.height > 0;
    });

    const bestMatch = inViewport.length > 0 ? inViewport[0] : visible[0];
    return { element: bestMatch, tier, selector };
  }

  return null;
}

const SIMULATED_ENTER_WARNING = 'Enter was sent as a simulated key event, which pages can ignore: a form does not submit on it.';

// The element holds the focus, looking through open shadow roots.
function holdsFocus(element) {
  let active = document.activeElement;
  while (active && active !== element && active.shadowRoot && active.shadowRoot.activeElement) {
    active = active.shadowRoot.activeElement;
  }
  return active === element;
}

/**
 * Press Enter on a focused element as a person would. Only a trusted Enter
 * submits a form implicitly or activates the focused control, so the key goes
 * through the debugger, as press_key sends it. Where that cannot happen (no
 * extension messaging, a subframe, an element that cannot take the focus, or
 * a background tab whose page FSB does not keep visible), one simulated Enter
 * is sent instead and the result carries a warning. The caller focuses the
 * element first.
 *
 * @returns {Promise<Object>} { trusted, warning? } once Enter was sent, or
 *   { unknown } holding a result to return as it is: the key may or may not
 *   have reached the page.
 */
async function sendEnterKey(element) {
  const simulate = (warning) => {
    element.dispatchEvent(new KeyboardEvent('keydown', {
      key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true, cancelable: true
    }));
    element.dispatchEvent(new KeyboardEvent('keyup', {
      key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true, cancelable: true
    }));
    return { trusted: false, warning };
  };
  let topFrame = false;
  try { topFrame = window.top === window; } catch (_) { topFrame = false; }
  const canSendTrusted = topFrame && holdsFocus(element)
    && typeof chrome !== 'undefined' && !!chrome.runtime && typeof chrome.runtime.sendMessage === 'function'
    && typeof tools !== 'undefined' && typeof tools.keyPress === 'function';
  if (!canSendTrusted) return simulate(SIMULATED_ENTER_WARNING);
  const result = await tools.keyPress({ key: 'Enter', useDebuggerAPI: true });
  if (result && result.success === true) {
    if (result.method === 'debuggerAPI') return { trusted: true };
    // When the debugger refused, keyPress already sent the simulated events.
    // Where the browser has no trusted keys (Safari), it also carried out
    // what Enter does: a form submitted, or a control clicked.
    if (result.defaultAction === 'submit' || result.defaultAction === 'click') {
      return { trusted: false, defaultAction: result.defaultAction };
    }
    return { trusted: false, warning: SIMULATED_ENTER_WARNING };
  }
  if (result && (result.outcome === 'unknown' || result.mayHaveExecuted === true)) return { unknown: result };
  if (result && result.code === 'TAB_NOT_FOREGROUND') {
    return simulate(`${SIMULATED_ENTER_WARNING} ${result.error || ''}`.trim());
  }
  return simulate(SIMULATED_ENTER_WARNING);
}

// Google Sheets signed-in-tab UI transport. Pure range/value shaping lives in
// FsbGoogleSheetsUi; these helpers own only the fixed, trusted page gestures.
const sheetsUi = globalThis.FsbGoogleSheetsUi || null;

function sheetsError(code, reason, mutationStarted = false) {
  return {
    success: false,
    code,
    errorCode: code,
    error: code,
    reason,
    mutationStarted: mutationStarted === true
  };
}

function isGoogleSheetsPage() {
  return window.location.hostname === 'docs.google.com' &&
    /^\/spreadsheets\/d\/[A-Za-z0-9_-]{10,200}(?:\/|$)/.test(window.location.pathname);
}

function sheetsSpreadsheetId() {
  const match = window.location.pathname.match(/^\/spreadsheets\/d\/([A-Za-z0-9_-]{10,200})(?:\/|$)/);
  return match ? match[1] : '';
}

function sheetsDelay(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

function sheetsNameBox() {
  return document.querySelector('#t-name-box');
}

let sheetsUiOperationChain = Promise.resolve();

function sheetsWithUiLock(operation) {
  const run = sheetsUiOperationChain.catch(() => undefined).then(operation);
  sheetsUiOperationChain = run.catch(() => undefined);
  return run;
}

function sheetsWorksheetFromReference(reference) {
  const parsed = sheetsUi?.parseA1Range(reference);
  if (!parsed?.sheetPrefix) return '';
  const raw = parsed.sheetPrefix.slice(0, -1);
  const unquoted = raw.startsWith("'") && raw.endsWith("'")
    ? raw.slice(1, -1).replace(/''/g, "'")
    : raw;
  return unquoted.normalize('NFC');
}

function sheetsActiveWorksheetName() {
  const selectors = [
    '.docs-sheet-tab.docs-sheet-active-tab .docs-sheet-tab-name',
    '.docs-sheet-tab[aria-selected="true"] .docs-sheet-tab-name',
    '[role="tab"][aria-selected="true"] .docs-sheet-tab-name',
    '.docs-sheet-tab.docs-sheet-active-tab',
    '.docs-sheet-tab[aria-selected="true"]',
    '[role="tab"][aria-selected="true"]'
  ];
  for (const selector of selectors) {
    const node = document.querySelector(selector);
    const title = String(node?.textContent || '').trim();
    if (title) return title.normalize('NFC');
  }
  return '';
}

function sheetsComparableReference(reference) {
  const text = String(reference || '').trim();
  const delimiter = text.lastIndexOf('!');
  return (delimiter === -1 ? text : text.slice(delimiter + 1)).replace(/\$/g, '').toUpperCase();
}

function sheetsTrustedKey(result, reason) {
  if (result && result.success === true && result.method === 'debuggerAPI') return { success: true };
  return sheetsError('GOOGLE_SHEETS_SESSION_UNAVAILABLE', reason || 'trusted-keyboard-unavailable');
}

function sheetsPrimaryModifier() {
  const platform = `${navigator.userAgentData?.platform || ''} ${navigator.platform || ''}`;
  return /mac|iphone|ipad|ipod/i.test(platform) ? { metaKey: true } : { ctrlKey: true };
}

function sheetsPrimaryShortcut(key, extra = {}) {
  return { key, ...sheetsPrimaryModifier(), ...extra };
}

async function sheetsNavigate(reference, settleMs = 80) {
  const nameBox = sheetsNameBox();
  if (!nameBox) return sheetsError('GOOGLE_SHEETS_SESSION_UNAVAILABLE', 'name-box-unavailable');
  try {
    nameBox.focus();
    nameBox.click();
    await sheetsDelay(25);
    const selected = sheetsTrustedKey(
      await tools.keyPress(sheetsPrimaryShortcut('a', { useDebuggerAPI: true })),
      'name-box-select-not-trusted'
    );
    if (!selected.success) return selected;
    const typed = await tools.typeWithKeys({ text: String(reference), clearFirst: false, delay: 5 });
    if (!typed || typed.success !== true || typed.method !== 'debuggerAPI') {
      return sheetsError('GOOGLE_SHEETS_SESSION_UNAVAILABLE', 'name-box-type-not-trusted');
    }
    const entered = sheetsTrustedKey(
      await tools.keyPress({ key: 'Enter', useDebuggerAPI: true }),
      'name-box-enter-not-trusted'
    );
    if (!entered.success) return entered;
    await sheetsDelay(settleMs);
    if (sheetsComparableReference(sheetsActiveAddress()) !== sheetsComparableReference(reference)) {
      return sheetsError('GOOGLE_SHEETS_SESSION_UNAVAILABLE', 'name-box-navigation-not-confirmed');
    }
    const requestedWorksheet = sheetsWorksheetFromReference(reference);
    if (requestedWorksheet && sheetsActiveWorksheetName() !== requestedWorksheet) {
      return sheetsError('GOOGLE_SHEETS_SESSION_UNAVAILABLE', 'worksheet-navigation-not-confirmed');
    }
    return { success: true, address: sheetsActiveAddress() };
  } catch (_error) {
    return sheetsError('GOOGLE_SHEETS_SESSION_UNAVAILABLE', 'name-box-navigation-failed');
  }
}

async function sheetsBoldHeaderRow(startCell, columnCount) {
  if (!sheetsUi) return sheetsError('GOOGLE_SHEETS_SESSION_UNAVAILABLE', 'sheets-ui-helper-unavailable');
  const parsed = sheetsUi.parseA1Range(startCell);
  const columns = Number(columnCount);
  if (!parsed || parsed.columnOnly || !Number.isInteger(columns) || columns < 1) {
    return sheetsError('RECIPE_DOM_FALLBACK_PENDING', 'ui-header-format-range-invalid');
  }

  const startColumn = sheetsUi.numberToColumn(parsed.startColumn);
  const endColumn = sheetsUi.numberToColumn(parsed.startColumn + columns - 1);
  if (!startColumn || !endColumn) {
    return sheetsError('RECIPE_DOM_FALLBACK_PENDING', 'ui-header-format-range-invalid');
  }

  const headerRange = `${parsed.sheetPrefix}${startColumn}${parsed.startRow}:${endColumn}${parsed.startRow}`;
  const selected = await sheetsNavigate(headerRange, 70);
  if (!selected.success) return selected;

  try {
    const bolded = sheetsTrustedKey(
      await tools.keyPress(sheetsPrimaryShortcut('b', { useDebuggerAPI: true })),
      'header-bold-not-trusted'
    );
    if (!bolded.success) return bolded;
    await sheetsDelay(60);
    const escaped = sheetsTrustedKey(
      await tools.keyPress({ key: 'Escape', useDebuggerAPI: true }),
      'header-deselect-not-trusted'
    );
    if (!escaped.success) return escaped;
    return { success: true, range: headerRange };
  } catch (_error) {
    return sheetsError('GOOGLE_SHEETS_SESSION_UNAVAILABLE', 'ui-header-format-failed');
  }
}

function sheetsFormulaBarState() {
  const selectors = ['#t-formula-bar-input', '.cell-input', '[aria-label="Formula bar"]'];
  for (const selector of selectors) {
    const element = document.querySelector(selector);
    if (!element) continue;
    const editable = element.querySelector?.('[contenteditable="true"]');
    const candidate = editable || element;
    const value = candidate.value !== undefined ? candidate.value : (candidate.innerText ?? candidate.textContent ?? '');
    if (value !== undefined && value !== null) {
      return { success: true, value: String(value).replace(/\u200B/g, '').replace(/\r/g, '').replace(/\n+$/g, '') };
    }
  }
  return sheetsError('GOOGLE_SHEETS_SESSION_UNAVAILABLE', 'formula-bar-unavailable');
}

function sheetsActiveAddress() {
  const box = sheetsNameBox();
  return box ? String(box.value || box.textContent || '').trim() : '';
}

function sheetsFormulaMatchesExpected(expected, actual) {
  const got = String(actual ?? '').replace(/\u200B/g, '').replace(/\r/g, '').replace(/\n+$/g, '');
  if (expected === null || expected === undefined || expected === '') return got === '';
  if (typeof expected === 'boolean') return got.toUpperCase() === (expected ? 'TRUE' : 'FALSE');
  const want = String(expected).replace(/\r/g, '').replace(/\n+$/g, '');
  return got === want || got === `'${want}` || (want.startsWith("'") && got === want.slice(1));
}

async function sheetsDismissBlockingUi() {
  for (let index = 0; index < 2; index++) {
    const escaped = await tools.keyPress({ key: 'Escape', useDebuggerAPI: true });
    if (!escaped || escaped.success !== true || escaped.method !== 'debuggerAPI') {
      return sheetsError('GOOGLE_SHEETS_SESSION_UNAVAILABLE', 'overlay-escape-not-trusted');
    }
    await sheetsDelay(60);
  }
  const labels = /^(got it|not now|no thanks|dismiss)$/i;
  const nodes = Array.from(document.querySelectorAll('button, [role="button"]'));
  for (const node of nodes) {
    const text = String(node.textContent || '').replace(/\s+/g, ' ').trim();
    const aria = String(node.getAttribute?.('aria-label') || '').trim();
    if (!labels.test(text) && !labels.test(aria)) continue;
    try { node.click(); } catch (_error) { /* ignore overlay click failures */ }
    await sheetsDelay(120);
  }
  return { success: true };
}

async function sheetsArmGrid() {
  const escaped = sheetsTrustedKey(
    await tools.keyPress({ key: 'Escape', useDebuggerAPI: true }),
    'grid-arm-escape-not-trusted'
  );
  if (!escaped.success) return escaped;
  const grid = document.querySelector('#sheets-viewport') ||
    document.querySelector('#waffle-grid-container') ||
    document.querySelector('.grid-container');
  try { sheetsNameBox()?.blur?.(); } catch (_error) { /* ignore */ }
  try { grid?.click(); } catch (_error) { /* grid click is best-effort */ }
  await sheetsDelay(40);
  return { success: true };
}

function sheetsTsvToHtml(text) {
  const rows = String(text || '').split('\n').map((row) => row.split('\t'));
  const body = rows.map((row) => `<tr>${row.map((cell) => {
    const safe = String(cell || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');
    return `<td>${safe}</td>`;
  }).join('')}</tr>`).join('');
  return `<table><tbody>${body}</tbody></table>`;
}

async function sheetsVerifyMatrix(parsed, values, startRow) {
  for (let rowOffset = 0; rowOffset < values.length; rowOffset++) {
    const row = values[rowOffset];
    for (let columnOffset = 0; columnOffset < row.length; columnOffset++) {
      const reference = sheetsUi.cellReference(
        parsed,
        parsed.startColumn + columnOffset,
        startRow + rowOffset
      );
      const navigation = await sheetsNavigate(reference, 50);
      if (!navigation.success) return navigation;
      const formula = sheetsFormulaBarState();
      if (!formula.success) return formula;
      if (!sheetsFormulaMatchesExpected(row[columnOffset], formula.value)) {
        return sheetsError('RECIPE_DOM_FALLBACK_PENDING', 'ui-write-verification-mismatch');
      }
    }
  }
  return { success: true };
}

async function sheetsReadValues(range, majorDimension) {
  if (!sheetsUi) return sheetsError('GOOGLE_SHEETS_SESSION_UNAVAILABLE', 'sheets-ui-helper-unavailable');
  const parsed = sheetsUi.parseA1Range(range);
  if (!parsed || parsed.columnOnly) return sheetsError('RECIPE_DOM_FALLBACK_PENDING', 'ui-read-requires-bounded-a1-range');
  if (parsed.rows > sheetsUi.limits.maxReadRows ||
      parsed.columns > sheetsUi.limits.maxReadColumns ||
      parsed.rows * parsed.columns > sheetsUi.limits.maxReadCells) {
    return sheetsError('RECIPE_DOM_FALLBACK_PENDING', 'ui-read-range-limit-exceeded');
  }
  try {
    const escaped = sheetsTrustedKey(
      await tools.keyPress({ key: 'Escape', useDebuggerAPI: true }),
      'grid-escape-not-trusted'
    );
    if (!escaped.success) return escaped;
    const values = [];
    for (let row = parsed.startRow; row <= parsed.endRow; row++) {
      const outputRow = [];
      for (let column = parsed.startColumn; column <= parsed.endColumn; column++) {
        const navigation = await sheetsNavigate(sheetsUi.cellReference(parsed, column, row), 55);
        if (!navigation.success) return navigation;
        const formula = sheetsFormulaBarState();
        if (!formula.success) return formula;
        outputRow.push(formula.value);
      }
      values.push(outputRow);
    }
    const dimension = majorDimension === 'COLUMNS' ? 'COLUMNS' : 'ROWS';
    return {
      success: true,
      status: 200,
      transport: 'ui',
      renderSemantics: 'formula-bar',
      data: {
        range,
        majorDimension: dimension,
        values: dimension === 'COLUMNS' ? sheetsUi.transpose(values) : values
      }
    };
  } catch (_error) {
    return sheetsError('GOOGLE_SHEETS_SESSION_UNAVAILABLE', 'ui-read-failed');
  }
}

async function sheetsWriteClipboard(text) {
  try {
    if (typeof ClipboardItem === 'function' && navigator.clipboard && typeof navigator.clipboard.write === 'function') {
      try {
        await navigator.clipboard.write([
          new ClipboardItem({
            'text/plain': new Blob([text], { type: 'text/plain' }),
            'text/html': new Blob([sheetsTsvToHtml(text)], { type: 'text/html' })
          })
        ]);
        return { success: true, format: 'html+plain' };
      } catch (_htmlError) { /* fall through to text/plain */ }
    }
    if (!navigator.clipboard || typeof navigator.clipboard.writeText !== 'function') {
      return sheetsError('RECIPE_DOM_FALLBACK_PENDING', 'clipboard-write-unavailable');
    }
    await navigator.clipboard.writeText(text);
    return { success: true, format: 'plain' };
  } catch (_error) {
    return sheetsError('RECIPE_DOM_FALLBACK_PENDING', 'clipboard-write-failed');
  }
}

async function sheetsTypeEncoded(parsed, encoded, startRow) {
  for (const chunk of encoded.chunks) {
    const rows = String(chunk.text || '').split('\n').map((row) => row.split('\t'));
    const typed = await sheetsTypeMatrix(parsed, rows, startRow + chunk.rowOffset);
    if (!typed.success) return typed;
  }
  return { success: true };
}

async function sheetsTypeMatrix(parsed, values, startRow) {
  for (let rowOffset = 0; rowOffset < values.length; rowOffset++) {
    const row = values[rowOffset];
    for (let columnOffset = 0; columnOffset < row.length; columnOffset++) {
      const value = row[columnOffset];
      if (value === '' || value === null || value === undefined) continue;
      const reference = sheetsUi.cellReference(
        parsed,
        parsed.startColumn + columnOffset,
        startRow + rowOffset
      );
      const navigation = await sheetsNavigate(reference, 50);
      if (!navigation.success) return navigation;
      const armed = await sheetsArmGrid();
      if (!armed.success) return armed;
      const typed = await tools.typeWithKeys({ text: String(value), clearFirst: false, delay: 5 });
      if (!typed || typed.success !== true || typed.method !== 'debuggerAPI') {
        return sheetsError('GOOGLE_SHEETS_SESSION_UNAVAILABLE', 'cell-type-not-trusted');
      }
      const entered = sheetsTrustedKey(
        await tools.keyPress({ key: 'Enter', useDebuggerAPI: true }),
        'cell-enter-not-trusted'
      );
      if (!entered.success) return entered;
      await sheetsDelay(80);
    }
  }
  return { success: true };
}

async function sheetsPasteEncoded(parsed, encoded, startRow, originalValues) {
  let completedChunks = 0;
  let mutationStarted = false;
  for (const chunk of encoded.chunks) {
    const clipboard = await sheetsWriteClipboard(chunk.text);
    if (!clipboard.success) {
      return completedChunks > 0
        ? sheetsError('RECOVERY_AMBIGUOUS', 'ui-paste-partially-completed', true)
        : clipboard;
    }
    const target = sheetsUi.cellReference(parsed, parsed.startColumn, startRow + chunk.rowOffset);
    const navigation = await sheetsNavigate(target, 60);
    if (!navigation.success) {
      return completedChunks > 0
        ? sheetsError('RECOVERY_AMBIGUOUS', 'ui-paste-target-lost', true)
        : navigation;
    }
    const armed = await sheetsArmGrid();
    if (!armed.success) return armed;
    mutationStarted = true;
    try {
      const pasted = await tools.keyPress(sheetsPrimaryShortcut('v', { useDebuggerAPI: true }));
      if (!pasted || pasted.success !== true || pasted.method !== 'debuggerAPI') {
        return sheetsError('RECOVERY_AMBIGUOUS', 'ui-paste-outcome-unknown', mutationStarted);
      }
      await sheetsDelay(180);
      completedChunks++;
    } catch (_error) {
      return sheetsError('RECOVERY_AMBIGUOUS', 'ui-paste-outcome-unknown', mutationStarted);
    }
  }
  const chunkValues = Array.isArray(originalValues) ? originalValues : [];
  const verified = await sheetsVerifyMatrix(parsed, chunkValues, startRow);
  if (verified.success === true) {
    return {
      success: true,
      status: 200,
      transport: 'ui',
      updatedRows: encoded.rows,
      updatedColumns: encoded.columns,
      updatedCells: encoded.cells,
      chunks: completedChunks,
      mutationStarted,
      verified: true
    };
  }
  const typed = await sheetsTypeEncoded(parsed, encoded, startRow);
  if (!typed.success) {
    return mutationStarted
      ? sheetsError('RECOVERY_AMBIGUOUS', typed.reason || 'ui-type-fallback-failed', true)
      : typed;
  }
  const typedVerified = await sheetsVerifyMatrix(parsed, chunkValues, startRow);
  if (typedVerified.success !== true) {
    return sheetsError('RECOVERY_AMBIGUOUS', 'ui-write-verification-mismatch', true);
  }
  return {
    success: true,
    status: 200,
    transport: 'ui-type',
    updatedRows: encoded.rows,
    updatedColumns: encoded.columns,
    updatedCells: encoded.cells,
    chunks: completedChunks,
    mutationStarted,
    verified: true
  };
}

async function sheetsUpdateValues(range, values, valueInputOption) {
  if (!sheetsUi) return sheetsError('GOOGLE_SHEETS_SESSION_UNAVAILABLE', 'sheets-ui-helper-unavailable');
  const parsed = sheetsUi.parseA1Range(range);
  if (!parsed || parsed.columnOnly) return sheetsError('RECIPE_DOM_FALLBACK_PENDING', 'ui-update-requires-a1-start-cell');
  const inputOption = valueInputOption || 'RAW';
  if (inputOption !== 'RAW' && inputOption !== 'USER_ENTERED') {
    return sheetsError('RECIPE_DOM_FALLBACK_PENDING', 'unsupported-value-input-option');
  }
  const encoded = sheetsUi.encodeValues(values, inputOption);
  if (!encoded.success) return sheetsError('RECIPE_DOM_FALLBACK_PENDING', encoded.reason);
  const dismissed = await sheetsDismissBlockingUi();
  if (!dismissed.success) return dismissed;
  return sheetsPasteEncoded(parsed, encoded, parsed.startRow, values);
}

async function sheetsFindAppendRow(parsed, rowsNeeded, insertDataOption) {
  if (parsed.columns > sheetsUi.limits.maxAppendColumns) {
    return sheetsError('RECIPE_DOM_FALLBACK_PENDING', 'ui-append-column-limit-exceeded');
  }
  const mode = insertDataOption || 'OVERWRITE';
  const scanRows = sheetsUi.limits.maxAppendTableRows + (mode === 'OVERWRITE' ? rowsNeeded : 1);
  const startRow = parsed.startRow || 1;
  const candidateEnd = startRow + scanRows - 1;
  const endRow = parsed.endRow === null ? candidateEnd : Math.min(parsed.endRow, candidateEnd);
  const scanRange = `${parsed.sheetPrefix}${sheetsUi.numberToColumn(parsed.startColumn)}${startRow}:` +
    `${sheetsUi.numberToColumn(parsed.endColumn)}${endRow}`;
  const scan = await sheetsReadValues(scanRange, 'ROWS');
  if (!scan.success) return scan;
  const boundary = sheetsUi.appendRowFromTable(
    parsed,
    scan.data.values,
    rowsNeeded,
    mode
  );
  return boundary.success
    ? boundary
    : sheetsError('RECIPE_DOM_FALLBACK_PENDING', boundary.reason);
}

async function sheetsAppendValues(range, values, valueInputOption, insertDataOption) {
  if (!sheetsUi) return sheetsError('GOOGLE_SHEETS_SESSION_UNAVAILABLE', 'sheets-ui-helper-unavailable');
  const parsed = sheetsUi.parseA1Range(range);
  if (!parsed) return sheetsError('RECIPE_DOM_FALLBACK_PENDING', 'ui-append-requires-a1-range');
  const inputOption = valueInputOption || 'RAW';
  const dataOption = insertDataOption || 'OVERWRITE';
  if (inputOption !== 'RAW' && inputOption !== 'USER_ENTERED') {
    return sheetsError('RECIPE_DOM_FALLBACK_PENDING', 'unsupported-value-input-option');
  }
  if (dataOption !== 'OVERWRITE' && dataOption !== 'INSERT_ROWS') {
    return sheetsError('RECIPE_DOM_FALLBACK_PENDING', 'unsupported-insert-data-option');
  }
  if (dataOption === 'INSERT_ROWS') {
    return sheetsError('RECIPE_DOM_FALLBACK_PENDING', 'ui-insert-rows-unverified');
  }
  const encoded = sheetsUi.encodeValues(values, inputOption);
  if (!encoded.success) return sheetsError('RECIPE_DOM_FALLBACK_PENDING', encoded.reason);
  if (encoded.rows > sheetsUi.limits.maxAppendRows || encoded.columns > parsed.columns) {
    return sheetsError('RECIPE_DOM_FALLBACK_PENDING', 'ui-append-shape-limit-exceeded');
  }
  const boundary = await sheetsFindAppendRow(parsed, encoded.rows, dataOption);
  if (!boundary.success) return boundary;
  const pasted = await sheetsPasteEncoded(parsed, encoded, boundary.row, values);
  if (pasted.success) pasted.appendedRows = encoded.rows;
  return pasted;
}

async function sheetsClearValues(range) {
  if (!sheetsUi) return sheetsError('GOOGLE_SHEETS_SESSION_UNAVAILABLE', 'sheets-ui-helper-unavailable');
  const parsed = sheetsUi.parseA1Range(range);
  if (!parsed || parsed.columnOnly) return sheetsError('RECIPE_DOM_FALLBACK_PENDING', 'ui-clear-requires-bounded-a1-range');
  const cells = parsed.rows * parsed.columns;
  if (cells > sheetsUi.limits.maxClearCells) return sheetsError('RECIPE_DOM_FALLBACK_PENDING', 'ui-clear-verification-limit-exceeded');
  const selected = await sheetsNavigate(range, 70);
  if (!selected.success) return selected;
  try {
    const deleted = await tools.keyPress({ key: 'Delete', useDebuggerAPI: true });
    if (!deleted || deleted.success !== true || deleted.method !== 'debuggerAPI') {
      return sheetsError('RECOVERY_AMBIGUOUS', 'ui-clear-outcome-unknown', true);
    }
    await sheetsDelay(160);
  } catch (_error) {
    return sheetsError('RECOVERY_AMBIGUOUS', 'ui-clear-outcome-unknown', true);
  }
  const verification = await sheetsReadValues(range, 'ROWS');
  if (!verification.success) return sheetsError('RECOVERY_AMBIGUOUS', 'ui-clear-verification-failed', true);
  if (!sheetsUi.valuesAreEmpty(verification.data.values)) {
    return sheetsError('RECOVERY_AMBIGUOUS', 'ui-clear-verification-mismatch', true);
  }
  return {
    success: true,
    status: 200,
    transport: 'ui',
    clearedCells: cells,
    mutationStarted: true,
    verified: true
  };
}

function sheetsSpreadsheetMetadata() {
  if (!sheetsNameBox()) return sheetsError('GOOGLE_SHEETS_SESSION_UNAVAILABLE', 'name-box-unavailable');
  const formula = sheetsFormulaBarState();
  if (!formula.success) return formula;
  const titleInput = document.querySelector('.docs-title-input, #docs-title-input, .docs-title-widget input');
  const title = String(titleInput?.value || document.title || '').replace(/\s+-\s+Google Sheets\s*$/i, '');
  const tabNodes = Array.from(document.querySelectorAll('.docs-sheet-tab-name, .docs-sheet-tab [role="tab"], [role="tab"][aria-label]'));
  const seen = new Set();
  const sheets = [];
  for (const node of tabNodes) {
    const sheetTitle = String(node.textContent || node.getAttribute?.('aria-label') || '').trim();
    if (!sheetTitle || seen.has(sheetTitle)) continue;
    seen.add(sheetTitle);
    sheets.push({ properties: { title: sheetTitle, index: sheets.length } });
  }
  return {
    success: true,
    status: 200,
    transport: 'ui',
    data: {
      spreadsheetId: sheetsSpreadsheetId(),
      properties: { title },
      sheets
    }
  };
}

async function sheetsRenameSpreadsheet(title) {
  if (!title) return;
  const titleInput = document.querySelector('.docs-title-input, #docs-title-input, input[aria-label*="Rename" i], .docs-title-widget input');
  if (!titleInput) return;
  try {
    titleInput.focus();
    titleInput.click();
    await sheetsDelay(80);
    if (typeof titleInput.select === 'function') titleInput.select();
    else await tools.keyPress(sheetsPrimaryShortcut('a', { useDebuggerAPI: true }));
    await tools.typeWithKeys({ text: String(title), clearFirst: false, delay: 8 });
    await tools.keyPress({ key: 'Enter', useDebuggerAPI: true });
    await sheetsDelay(180);
  } catch (_error) { /* legacy rename remains best-effort */ }
}

const SELECT_OPTIONS_LISTED = 20;

/**
 * The option of a select that select_option means. `value` may be the
 * option's value or the text a person sees, `text` the text alone; the exact
 * match wins, and outer spaces and case are ignored only when there is none.
 * @param {HTMLSelectElement} select
 * @param {Object} params - value, index or text, the first of them given
 * @returns {{ option: HTMLOptionElement|null, index: number, asked: string }}
 */
function findSelectOption(select, params) {
  const options = Array.from(select.options);
  const found = (option, asked) => ({ option: option || null, index: option ? options.indexOf(option) : -1, asked });
  if (params.value === undefined && params.index !== undefined) {
    return found(options[Number(params.index)], `index ${params.index}`);
  }
  const raw = String(params.value !== undefined ? params.value : params.text);
  const readings = [(option) => option.text, (option) => option.label];
  if (params.value !== undefined) readings.unshift((option) => option.value);
  const trimmed = (text) => String(text ?? '').trim();
  const folded = (text) => trimmed(text).toLowerCase();
  for (const same of [
    (text) => text === raw,
    (text) => trimmed(text) === trimmed(raw),
    (text) => folded(text) === folded(raw)
  ]) {
    for (const read of readings) {
      const option = options.find((candidate) => same(read(candidate)));
      if (option) return found(option, `"${raw}"`);
    }
  }
  return found(null, `"${raw}"`);
}

/** The options of a select as an agent can ask for them, the first 20. */
function listSelectOptions(select) {
  const options = Array.from(select.options);
  const listed = options.slice(0, SELECT_OPTIONS_LISTED).map((option) => {
    const text = String(option.text ?? '').trim().substring(0, 80);
    const value = String(option.value ?? '').substring(0, 80);
    return value === text ? `"${text}"` : `"${text}" (value "${value}")`;
  });
  if (listed.length === 0) return 'The dropdown has no options.';
  const more = options.length - listed.length;
  return `Options: ${listed.join(', ')}${more > 0 ? `, and ${more} more` : ''}.`;
}

// Tool functions for browser automation
const tools = {
  // Scroll the page - supports direction ("up"/"down") or raw amount
  scroll: async (params) => {
    let amount;
    if (params.direction) {
      const viewportScroll = window.innerHeight - 100;
      amount = params.direction === 'up' ? -viewportScroll : viewportScroll;
    } else {
      amount = params.amount || 300;
    }
    // Instant also where the page's CSS asks for smooth scrolling: the answer
    // says where the page is, and a glide would still be on its way there.
    window.scrollBy({ top: amount, behavior: 'instant' });
    await waitForStability('scroll');
    const pageHeight = Math.max(document.body.scrollHeight, document.documentElement.scrollHeight);
    const maxScroll = pageHeight - window.innerHeight;
    const atBottom = window.scrollY >= maxScroll - 10;
    return {
      success: true,
      scrollY: window.scrollY,
      pageHeight,
      atTop: window.scrollY === 0,
      atBottom,
      hasMoreBelow: !atBottom
    };
  },

  // Scroll to top of page
  scrollToTop: async () => {
    window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
    await waitForStability('scroll', { settle: 'action' });
    return { success: true, scrollY: window.scrollY, atTop: window.scrollY <= 0 };
  },

  // Scroll to bottom of page
  scrollToBottom: async () => {
    window.scrollTo({ top: document.body.scrollHeight, left: 0, behavior: 'instant' });
    await waitForStability('scroll', { settle: 'action' });
    return { success: true, scrollY: window.scrollY, atBottom: true };
  },

  // Scroll a specific element into view
  scrollToElement: async (params) => {
    const selector = params.selector;
    if (!selector) return { success: false, error: 'No selector provided' };
    const element = document.querySelector(selector);
    if (!element) return { success: false, error: `Element not found: ${selector}` };
    const position = params.position || 'center';
    const from = element.getBoundingClientRect();
    const distance = position === 'center' ? from.top + from.height / 2 - window.innerHeight / 2 : from.top;
    element.scrollIntoView({
      // A glide the answer can wait out; further away, a jump.
      behavior: Math.abs(distance) > GLIDE_PIXELS ? 'instant'
        : typeof FSB.scrollBehavior === 'function' ? FSB.scrollBehavior() : 'smooth',
      block: position === 'center' ? 'center' : 'start'
    });
    await Promise.all([fsbAwaitScrollEnd(element), waitForStability('scroll', { settle: 'action' })]);
    const rect = element.getBoundingClientRect();
    const inViewport = rect.top >= 0 && rect.bottom <= window.innerHeight;
    return { success: true, scrollY: window.scrollY, elementInViewport: inViewport };
  },

  // Click an element
  click: async (params) => {
    const startTime = Date.now();
    let clickDispatched = false;
    try {

    // Explicit error when called with neither selector nor text (TE-04)
    if (!params.selector && !params.selectors && !params.text && !params.coordinates && !params.ref) {
      return {
        success: false,
        hadEffect: false,
        error: 'click requires either a "selector", "text", "ref", or "coordinates" parameter. Provide a CSS selector from get_dom_snapshot or text content to find and click.',
        tool: 'click'
      };
    }

    const selectorTried = params.selector;
    let coordinatesUsed = null;
    let coordinateSource = null;
    let element = null;
    let selectorUsed = null;

    // TEXT-BASED TARGETING (D-03, D-04, D-05)
    // When params.text is provided, find element by visible text content.
    // This handles dynamic apps (LinkedIn/Ember, Facebook/React) where IDs
    // regenerate and CSS classes are shared across list items.
    if (params.text && typeof params.text === 'string') {
      const textSearch = findVisibleElementByText(params.text);
      const textMatchElement = textSearch.element;

      if (textMatchElement) {
        // Found element by text -- skip the selector cascade and proceed
        // directly to the readiness/click logic below. The marker below only
        // reports how the element was found; it is never queried.
        element = textMatchElement;
        selectorUsed = `[text-match: "${params.text}"]`;
      } else {
        // No visible element matches the text
        actionRecorder.record(null, 'click', params, {
          selectorTried: `text:"${params.text}"`,
          selectorUsed: null,
          elementFound: false,
          elementDetails: null,
          coordinatesUsed: null,
          coordinateSource: null,
          success: false,
          error: `No visible element found containing text "${params.text}"`,
          duration: Date.now() - startTime
        });
        return {
          success: false,
          error: `No visible element found containing text "${params.text}". ${textSearch.candidateCount} hidden/zero-dimension elements matched. Try scrolling the page or using a CSS selector instead.`,
          tool: 'click',
          textSearched: params.text,
          hiddenMatches: textSearch.candidateCount
        };
      }
    }

    // Support selector cascade -- try multiple selectors before falling back to coordinates
    // Skip if element was already found by text matching above
    if (!element) {
      const selectors = params.selectors || [params.selector];

      for (const sel of selectors) {
        if (!sel) continue; // skip undefined/null selectors when text param was used without selector
        element = FSB.querySelectorWithShadow(sel);
        if (element) {
          selectorUsed = sel;
          break;
        }
      }
    }

    if (!element) {
      // Try coordinate fallback if coordinates provided
      if (params.coordinates && typeof params.coordinates.x === 'number' && typeof params.coordinates.y === 'number') {
        coordinatesUsed = { x: params.coordinates.x, y: params.coordinates.y };
        coordinateSource = 'fallback';
        clickDispatched = true;
        const result = await clickAtCoordinates({
          x: params.coordinates.x,
          y: params.coordinates.y,
          width: params.coordinates.width || 0,
          height: params.coordinates.height || 0,
          originalSelector: params.selector,
          reason: 'selector_not_found'
        });
        // Record the action
        actionRecorder.record(null, 'click', params, {
          selectorTried,
          selectorUsed: null,
          elementFound: false,
          elementDetails: null,
          coordinatesUsed,
          coordinateSource,
          success: result.success,
          error: result.error || null,
          hadEffect: result.hadEffect,
          duration: Date.now() - startTime
        });
        return result;
      }

      // Record failure - element not found, no fallback
      const clickNotFoundDiagnostic = diagnoseElementFailure(params.selector);
      actionRecorder.record(null, 'click', params, {
        selectorTried,
        selectorUsed: null,
        elementFound: false,
        elementDetails: null,
        coordinatesUsed: null,
        coordinateSource: null,
        success: false,
        error: 'Element not found and no coordinates available for fallback',
        diagnostic: clickNotFoundDiagnostic,
        duration: Date.now() - startTime
      });
      return buildFailureReport('click', params.selector, null, 'Element not found and no coordinates available for fallback', clickNotFoundDiagnostic);
    }

    // Canvas-based editors (Google Sheets/Docs/Slides): skip readiness checks entirely.
    // Their layered canvas UI causes elementFromPoint, stability checks, and visibility
    // checks to hang or return false positives. DOM toolbar elements (Name Box, formula bar)
    // are always interactive despite what readiness checks report.
    const isCanvasEditor = FSB.isCanvasBasedEditor && FSB.isCanvasBasedEditor();
    let readiness = { ready: true, scrolled: false };
    if (!isCanvasEditor) {
      // SPEED-05: Use smart readiness check with fast-path for ready elements
      readiness = await FSB.smartEnsureReady(element, 'click');
      if (!readiness.ready) {
        // If element is obscured (e.g., toolbar button behind canvas overlay),
        // try programmatic element.click() as fallback before giving up.
        // Canvas-heavy apps (TradingView, Figma, Miro) have DOM toolbar buttons
        // behind their canvas layers -- these ARE clickable via .click().
        const isObscured = readiness.failureReason && readiness.failureReason.includes('obscured');
        if (isObscured && element && typeof element.click === 'function') {
          try {
            if (!element.isConnected) {
              return buildFailureReport('click', selectorUsed, null, 'Element no longer in DOM');
            }
            if (selectorUsed && !selectorUsed.startsWith('[text-match:') && !params.ref &&
                FSB.querySelectorWithShadow(selectorUsed) !== element) {
              return buildFailureReport('click', selectorUsed, null, 'Selector changed before click');
            }
            const preState = FSB._mcpSettleWindow ? captureActionState(element, 'click') : null;
            clickDispatched = true;
            element.click();
            await waitForPageStability({ maxWait: 1000, stableTime: 200, settle: 'action' });
            await fsbAwaitEffect(preState, element, 'click');
            return {
              success: true,
              clicked: params.selector,
              hadEffect: true,
              scrolled: false,
              method: 'programmatic_click_obscured_fallback',
              verification: { verified: false, reason: 'obscured_fallback_no_verification' },
              elementInfo: { tag: element.tagName, text: (element.innerText || '').substring(0, 50), wasScrolledIntoView: false },
              duration: Date.now() - startTime
            };
          } catch (fallbackErr) {
            if (clickDispatched) throw fallbackErr;
          }
        }
        // Record failure - element not ready
        actionRecorder.record(null, 'click', params, {
          selectorTried,
          selectorUsed: selectorUsed,
          elementFound: true,
          elementDetails: captureElementDetails(element),
          coordinatesUsed: null,
          coordinateSource: null,
          success: false,
          error: `Element not ready: ${readiness.failureReason}`,
          diagnostic: generateDiagnostic('notReady', { selector: selectorUsed, checks: readiness.checks }),
          duration: Date.now() - startTime
        });
        return buildFailureReport('click', params.selector, element, `Element not ready: ${readiness.failureReason}`);
      }
    }

    // Re-fetch element after scroll (may have become stale)
    if (readiness.scrolled) {
      const foundByText = !!selectorUsed && selectorUsed.startsWith('[text-match:');
      const refetched = refetchAfterScroll(element, params, () => (foundByText
        ? findVisibleElementByText(params.text).element
        : FSB.querySelectorWithShadow(selectorUsed)));
      element = refetched.element;
      if (!element) {
        return buildFailureReport('click', params.selector, null, refetched.error);
      }
    }

    // Track if element was scrolled for response
    const wasScrolled = readiness.scrolled;

    if (element) {
      // Verify element is still interactive
      if (!element.isConnected) {
        return buildFailureReport('click', params.selector, null, 'Element no longer in DOM');
      }
      // A ref names one node, so a different first match for its generated
      // selector says nothing about it.
      if (selectorUsed && !selectorUsed.startsWith('[text-match:') && !params.ref &&
          FSB.querySelectorWithShadow(selectorUsed) !== element) {
        return buildFailureReport('click', selectorUsed, null, 'Selector changed before click');
      }
      if (params.text && !(element.innerText || element.textContent || '').toLowerCase().includes(params.text.toLowerCase())) {
        return buildFailureReport('click', params.text, null, 'Text target changed before click');
      }

      // FIX: Handle target="_blank" links that would open in a new tab
      // Instead, navigate in the current tab for automation continuity
      const anchor = element.tagName === 'A' ? element : element.closest('a');
      if (anchor) {
        const opensNewTab = anchor.target === '_blank' ||
                            anchor.target === '_new' ||
                            anchor.rel?.includes('noopener');

        if (opensNewTab && anchor.href) {
          logger.logActionExecution(FSB.sessionId, 'click', 'redirect_navigation', { originalTarget: anchor.target, href: anchor.href });

          // Navigate directly using window.location for same-tab navigation
          const targetUrl = anchor.href;
          clickDispatched = true;
          window.location.href = targetUrl;

          return {
            success: true,
            clicked: params.selector,
            hadEffect: true,
            navigationTriggered: true,
            method: 'direct-navigation',
            message: 'Navigated directly instead of opening in new tab',
            targetUrl: targetUrl,
            originalTarget: anchor.target
          };
        }
      }

      // VERIFY-04: Capture pre-state using SHARED verification utility
      const preState = captureActionState(element, 'click');

      // Perform the click using proper mouse events for better compatibility
      // Many modern sites (Amazon, etc.) need full event sequence
      const clickRect = element.getBoundingClientRect();
      const centerX = clickRect.left + clickRect.width / 2;
      const centerY = clickRect.top + clickRect.height / 2;

      const mouseEventInit = {
        bubbles: true,
        cancelable: true,
        composed: true,
        view: window,
        clientX: centerX,
        clientY: centerY,
        screenX: centerX + window.screenX,
        screenY: centerY + window.screenY,
        button: 0,
        buttons: 1
      };

      // Dispatch full mouse event sequence for proper JS handler triggering.
      // The synthetic click is the only activation: a second one would flip
      // toggles back and submit forms twice.
      clickDispatched = true;
      element.dispatchEvent(new MouseEvent('mousedown', mouseEventInit));
      element.dispatchEvent(new MouseEvent('mouseup', mouseEventInit));
      element.dispatchEvent(new MouseEvent('click', mouseEventInit));

      // VERIFY-04: Wait for page stability (REPLACE fixed 300ms with dynamic stability detection)
      await waitForPageStability({ maxWait: 1000, stableTime: 200, settle: 'action' });

      // VERIFY-04: Capture post-state and verify using SHARED utilities
      let postState;
      let verification;
      let hadEffect;
      // Judged again while the effect, or its second half, may still be on its
      // way (adaptive waits, fsbEffectReached); once, as before, without them.
      do {
      postState = captureActionState(element, 'click');
      verification = verifyActionEffect(preState, postState, 'click');

      // Check for loading indicators (not captured by standard verification)
      const loadingDetected = !!document.querySelector('.loading, .spinner, [class*="load"], [aria-busy="true"]');

      // Toggle-like controls report their effect through state, not navigation
      const toggledState = !!(verification.changes && (
        verification.changes.checkedChanged || verification.changes.controlStateChanged ||
        verification.changes.ariaCheckedChanged || verification.changes.ariaPressedChanged ||
        verification.changes.ariaSelectedChanged || verification.changes.dataStateChanged ||
        verification.changes.openChanged));

      // Determine if click had an effect
      // For anchor tags, require URL change or significant DOM change (not just focus)
      // For radio/checkbox elements, treat checkedChanged as a valid effect
      const isAnchorElement = element.tagName === 'A' || element.closest('a');
      const isCheckableElement = element.type === 'radio' || element.type === 'checkbox' ||
        element.getAttribute('role') === 'radio' || element.getAttribute('role') === 'checkbox' ||
        element.getAttribute('role') === 'switch';
      // Canvas-based editors (Google Docs, Sheets, Slides) handle clicks internally;
      // DOM verification is not possible so treat clicks as successful
      const isCanvasTarget = FSB.isCanvasBasedEditor() || element.tagName === 'CANVAS';
      // Angular Material comboboxes (mat-select, autocomplete triggers) report
      // hadEffect via aria-expanded change, class change (mat-select-open), or
      // overlay element count change -- not via standard verification.verified.
      const isAngularCombobox = element.tagName === 'MAT-SELECT' ||
        element.classList.contains('mat-mdc-select') ||
        element.classList.contains('mat-mdc-autocomplete-trigger') ||
        (element.getAttribute('role') === 'combobox' && element.tagName.startsWith('MAT-'));
      hadEffect = isCanvasTarget
        ? true
        : isAngularCombobox
          ? (verification.changes?.ariaExpandedChanged || verification.changes?.classChanged ||
             verification.changes?.elementCountChanged || verification.changes?.contentChanged || loadingDetected)
          : isCheckableElement
            ? (verification.changes?.checkedChanged || verification.changes?.ariaExpandedChanged || verification.verified)
            : isAnchorElement
              ? (verification.changes?.urlChanged || verification.changes?.navigationStarted ||
                 verification.changes?.contentChanged ||
                 verification.changes?.elementCountChanged || verification.changes?.ariaExpandedChanged ||
                 verification.changes?.relatedVisibilityChanged || loadingDetected || toggledState || false)
              : (verification.verified || loadingDetected);
      } while (!(hadEffect && fsbEffectReached(preState, postState, verification.changes)) && await fsbAwaitLateEffect());

      // CRITICAL FIX: Return success=false when click has no effect
      // This prevents AI from continuing after failed clicks
      if (!hadEffect) {
        const clickNoEffectDiagnostic = diagnoseElementFailure(selectorTried, element);
        actionRecorder.record(null, 'click', params, {
          selectorTried,
          selectorUsed,
          elementFound: true,
          elementDetails: captureElementDetails(element),
          success: false,
          outcome: 'unknown',
          mayHaveExecuted: true,
          hadEffect: false,
          diagnostic: clickNoEffectDiagnostic,
          duration: Date.now() - startTime
        });
        return {
          success: false,
          outcome: 'unknown',
          mayHaveExecuted: true,
          clicked: params.selector,
          hadEffect: false,
          error: 'Click was dispatched but its effect could not be confirmed. Inspect the page before retrying.',
          verification
        };
      }

      // Record successful action
      actionRecorder.record(null, 'click', params, {
        selectorTried,
        selectorUsed: selectorTried,
        elementFound: true,
        elementDetails: captureElementDetails(element),
        coordinatesUsed: { x: Math.round(centerX), y: Math.round(centerY) },
        coordinateSource: 'selector',
        success: true,
        hadEffect: true,
        effectDetails: verification.changes,
        verification: {
          verified: verification.verified,
          changes: verification.changes,
          reason: verification.reason
        },
        duration: Date.now() - startTime
      });
      return {
        success: true,
        clicked: params.selector,
        hadEffect: true,
        scrolled: wasScrolled,
        verification: {
          localChanges: verification.localChanges,
          confidence: verification.confidence,
          whatChanged: verification.whatChanged,
          preState,
          postState,
          verified: verification.verified,
          changes: verification.changes,
          reason: verification.reason
        },
        elementInfo: {
          tag: element.tagName,
          text: element.textContent?.trim().substring(0, 50),
          wasScrolledIntoView: wasScrolled
        }
      };
    }
    } catch (error) {
      return {
        success: false,
        outcome: clickDispatched ? 'unknown' : 'failed',
        mayHaveExecuted: clickDispatched,
        error: clickDispatched
          ? 'Click may have executed before verification failed. Inspect the page before retrying.'
          : error.message || 'Click failed before dispatch.'
      };
    }
  },

  // Click on search result links (Google, Bing, DuckDuckGo, etc.)
  clickSearchResult: async (params) => {
    logger.logActionExecution(FSB.sessionId, 'clickSearchResult', 'start', params);

    // Detect "no results" pages before attempting to click
    const noResultsDetected = FSB.detectSearchNoResults();
    if (noResultsDetected) {
      logger.logActionExecution(FSB.sessionId, 'clickSearchResult', 'no_results_page', { message: noResultsDetected });
      return {
        success: false,
        error: `Search returned no results: ${noResultsDetected}`,
        noResults: true,
        suggestion: 'Try a different search query with fewer or different keywords'
      };
    }

    // Common selectors for search result links across different search engines
    // NOTE: Modern Google uses "a > h3" structure (link contains heading), not "h3 > a"
    const searchResultSelectors = [
      // Google search results - MODERN STRUCTURE (link contains heading)
      'a[href] h3',                     // Link contains H3 heading (current Google structure)
      'a[href] h2',                     // Link contains H2 heading
      '.yuRUbf a',                      // Current Google result container
      '.g a[href]:not([href*="google"])', // Result links (not Google's own links)
      '#search a[jsname]',              // Google's JS-rendered results (only within search container)

      // Google search results - LEGACY STRUCTURE (heading contains link)
      'h3 a',                           // Older Google: H3 contains link
      '.rc .r a',                       // Older Google format

      // Bing search results
      '.b_algo h2 a',                   // Bing main results
      '.b_title a',                     // Bing title links

      // DuckDuckGo results
      '.result__a',                     // DuckDuckGo results
      '.result__title a',               // DuckDuckGo title links

      // Generic patterns - handles various search engines
      '[role="listitem"] a[href]',     // Accessible list-based results
      '[data-testid*="result"] a',     // Test ID patterns
      '.search-result a',               // Generic search result class
      '.result a',                      // Generic result class
      'article a[href]',                // Article-based results

      // If specific text is provided, try to match it
      params.text ? `a:contains("${params.text}")` : null,
      params.domain ? `a[href*="${params.domain}"]` : null
    ].filter(Boolean);

    // Try primary selector if provided
    if (params.selector) {
      const element = FSB.querySelectorWithShadow(params.selector);
      if (element && element.tagName === 'A') {
        element.click();
        return {
          success: true,
          clicked: params.selector,
          href: element.href,
          text: element.textContent?.trim().substring(0, 100)
        };
      }
    }

    // Try to find the nth result if index is specified
    if (params.index !== undefined) {
      // Include both modern (a > h3) and legacy (h3 > a) patterns for maximum compatibility
      const allResults = document.querySelectorAll('a[href] h3, h3 a, .yuRUbf a, .b_algo h2 a, .result__a');
      if (allResults[params.index]) {
        const result = allResults[params.index];
        result.click();
        return {
          success: true,
          clicked: `Result #${params.index + 1}`,
          href: result.href,
          text: result.textContent?.trim().substring(0, 100)
        };
      }
    }

    // CRITICAL FIX: Improved search result click logic
    // Try each selector to find a clickable result
    for (const selector of searchResultSelectors) {
      try {
        const elements = document.querySelectorAll(selector);

        // FIXED: Better filtering logic - don't filter out legitimate nested Google links
        const visibleLinks = Array.from(elements).filter(el => {
          if (el.tagName !== 'A') return false;
          const rect = el.getBoundingClientRect();
          const isVisible = rect.width > 0 && rect.height > 0;
          const hasHref = el.href && !el.href.includes('javascript:');

          // FIXED: Only filter out actual Google search page links, not legitimate result links
          // Allow links that are search results even if they contain google.com
          const isSearchPageLink = el.href.includes('google.com/search?') ||
                                   el.href.includes('google.com/url?');
          const notSearchLink = !isSearchPageLink;

          return isVisible && hasHref && notSearchLink;
        });

        if (visibleLinks.length > 0) {
          // Click the first visible result or one matching the domain/text
          let targetLink = visibleLinks[0];

          // IMPROVED: Better domain matching with priority
          if (params.domain) {
            const domainMatch = visibleLinks.find(link => {
              const linkDomain = new URL(link.href).hostname.toLowerCase();
              const searchDomain = params.domain.toLowerCase();
              return linkDomain.includes(searchDomain) || searchDomain.includes(linkDomain);
            });
            if (domainMatch) {
              targetLink = domainMatch;
              logger.logActionExecution(FSB.sessionId, 'clickSearchResult', 'domain_match', { domain: params.domain, href: targetLink.href });
            }
          }

          // IMPROVED: Better text matching - check both link text and parent heading
          if (params.text) {
            const textMatch = visibleLinks.find(link => {
              const linkText = link.textContent?.toLowerCase() || '';
              const parentText = link.closest('h3, h2, h1')?.textContent?.toLowerCase() || '';
              const searchText = params.text.toLowerCase();
              return linkText.includes(searchText) || parentText.includes(searchText);
            });
            if (textMatch) {
              targetLink = textMatch;
              logger.logActionExecution(FSB.sessionId, 'clickSearchResult', 'text_match', { text: params.text, href: targetLink.href });
            }
          }

          // FIXED: Use actual click instead of navigation
          targetLink.click();
          logger.logActionExecution(FSB.sessionId, 'clickSearchResult', 'clicked', { href: targetLink.href });

          return {
            success: true,
            clicked: selector,
            href: targetLink.href,
            text: targetLink.textContent?.trim().substring(0, 100),
            totalResults: visibleLinks.length,
            matchMethod: params.domain ? 'domain' : params.text ? 'text' : 'first'
          };
        }
      } catch (e) {
        logger.debug('Selector failed for search result', { sessionId: FSB.sessionId, selector, error: e.message });
      }
    }

    // REMOVED: Navigation fallback - force proper clicking instead
    // If we get here, no results were found - return proper error

    return {
      success: false,
      error: 'No search results found to click',
      suggestion: 'Make sure search results are loaded or try a different search query'
    };
  },
  // Type text into an input
  type: async (params) => {
    const startTime = Date.now();
    const clearFirst = resolveTextReplacement(params);
    const isGoogleDocsPage = window.location.hostname === 'docs.google.com' &&
      window.location.pathname.startsWith('/document/');
    const clearCanvasFirst = resolveTextReplacement(params, isGoogleDocsPage);
    logger.logActionExecution(FSB.sessionId, 'type', 'start', params);

    // Build selectors array for alternative selector support
    const selectors = params.selectors || [params.selector];
    let lastAttemptError = null;
    let lastVerification = null;
    let selectorUsed = null;
    let lastElement = null;

    // Try each selector until one succeeds with verified effect
    for (let selectorIndex = 0; selectorIndex < selectors.length; selectorIndex++) {
      const currentSelector = selectors[selectorIndex];
      let mutationAttempted = false;
      logger.debug('Trying selector for type', { sessionId: FSB.sessionId, selectorIndex, selector: currentSelector });

    try {
      // Find element using shadow DOM aware query
      let element = FSB.querySelectorWithShadow(currentSelector);
      if (!element) {
        lastAttemptError = `Element not found with selector: ${currentSelector}`;
        continue; // Try next selector
      }

      // SPEED-05: Use smart readiness check with fast-path for ready elements
      const readiness = await FSB.smartEnsureReady(element, 'type');
      if (!readiness.ready) {
        lastAttemptError = `Element not ready for typing: ${readiness.failureReason}`;
        continue; // Try next selector
      }

      // Re-fetch element after potential scroll (may have become stale)
      if (readiness.scrolled) {
        const refetched = refetchAfterScroll(element, params, () => FSB.querySelectorWithShadow(currentSelector));
        element = refetched.element;
        if (!element) {
          lastAttemptError = refetched.error;
          continue; // Try next selector
        }
      }

      if (!FSB.isCanvasBasedEditor()) {
        const editingTarget = resolveTextEntryTarget(element);
        if (!editingTarget) {
          lastAttemptError = 'Selector does not identify a single editable field';
          continue;
        }
        element = editingTarget;
      }

      logger.logActionExecution(FSB.sessionId, 'type', 'element_ready', { tagName: element.tagName, scrolled: readiness.scrolled });

      // Capture pre-state for verification
      const preState = captureActionState(element, 'type');
      mutationAttempted = true;
      // A password box, or a field the page draws as dots: the text this
      // tool reports back shows it no more than FSB's other reads do
      // (content/utils.js readableValue). A value FSB filled from the vault
      // is left out of the result wherever it shows (vault/secret-registry.js).
      const secretField = typeof FSB.isSecretField === 'function' && FSB.isSecretField(element);
      const reportedText = (text) => (secretField && typeof text === 'string' && text !== ''
        ? (FSB.HIDDEN_VALUE || '[hidden]') : text);

    if (element) {
      // Check if it's a valid input element with enhanced contenteditable detection
      const isInput = element.tagName === 'INPUT' || element.tagName === 'TEXTAREA';

      // Enhanced universal text input detection for all platforms
      const isContentEditable = element.isContentEditable === true;

      const codeEditorInfo = FSB.detectCodeEditor(element);
      const isCodeEditorInput = isInput && codeEditorInfo.isCodeEditor;

      // Canvas-based editor bypass: skip element gate and use CDP directly.
      const canvasEditor = FSB.isCanvasBasedEditor();

      // Google Sheets Name Box guard: if AI targets the Name Box with non-cell-reference text,
      // redirect to keyboard emulator to type into the active cell instead.
      if (canvasEditor && isInput) {
        const isGoogleSheets = window.location.hostname === 'docs.google.com' &&
                               window.location.pathname.startsWith('/spreadsheets/');
        const isNameBox = element.dataset?.fsbRole === 'name-box' ||
                          element.id === 't-name-box' ||
                          element.getAttribute('name') === 't-name-box';
        const textVal = (params.text || '').trim();
        const isCellReference = /^[A-Z]{1,3}[0-9]{1,7}(:[A-Z]{1,3}[0-9]{1,7})?$/i.test(textVal);

        if (isGoogleSheets && isNameBox && textVal && !isCellReference) {
          logger.debug('Name Box guard: redirecting non-cell-reference data to active cell', {
            text: textVal.substring(0, 30),
            sessionId: FSB.sessionId
          });
          // Press Escape first to blur the Name Box and return focus to the grid
          try { await tools.keyPress({ key: 'Escape', useDebuggerAPI: true }); } catch(e) {}
          await waitForStability('type_keystroke');
          try {
            const twkResult = await tools.typeWithKeys({ text: params.text, clearFirst: false, delay: 20 });
            if (twkResult.success) {
              if (params.pressEnter) {
                await waitForStability('type_keystroke');
                await tools.keyPress({ key: 'Enter', useDebuggerAPI: true });
              }
              return {
                success: true,
                typed: params.text,
                method: 'google_sheets_keyboard',
                pressedEnter: !!params.pressEnter,
                hadEffect: true,
                note: 'Google Sheets Name Box guard -- data redirected to active cell via keyboard emulator'
              };
            }
            return { success: false, outcome: 'unknown', mayHaveExecuted: true,
              error: 'Keyboard insertion was not confirmed. Inspect the cell before retrying.' };
          } catch (e) {
            return { success: false, outcome: 'unknown', mayHaveExecuted: true,
              error: 'Keyboard insertion may have executed. Inspect the cell before retrying.' };
          }
        }
      }

      if (canvasEditor && !isInput) {
        // Google Sheets: use keyboard emulator (typeWithKeys) instead of CDP Input.insertText.
        // Google Sheets requires keyDown events to enter cell edit mode -- Input.insertText
        // bypasses the keyboard event pipeline entirely, so text has nowhere to go.
        const isGoogleSheets = window.location.hostname === 'docs.google.com' &&
                               window.location.pathname.startsWith('/spreadsheets/');
        if (isGoogleSheets) {
          logger.logActionExecution(FSB.sessionId, 'type', 'google_sheets_keyboard_entry', { hostname: window.location.hostname, textLength: params.text?.length });
          try {
            // clearFirst: false -- in Sheets, typing into a selected cell naturally replaces content.
            // Ctrl+A before typing would select all cells (catastrophic), not just cell content.
            const twkResult = await tools.typeWithKeys({ text: params.text, clearFirst: false, delay: 20 });
            if (twkResult.success) {
              if (params.pressEnter) {
                await waitForStability('type_keystroke');
                await tools.keyPress({ key: 'Enter', useDebuggerAPI: true });
              }
              return {
                success: true,
                typed: params.text,
                method: 'google_sheets_keyboard',
                pressedEnter: !!params.pressEnter,
                hadEffect: true,
                note: 'Google Sheets -- keyboard emulator used for proper keyDown event processing'
              };
            }
          } catch (twkError) {
            return { success: false, outcome: 'unknown', mayHaveExecuted: true,
              error: 'Keyboard insertion may have executed. Inspect the cell before retrying.' };
          }
          return { success: false, outcome: 'unknown', mayHaveExecuted: true,
            error: 'Keyboard insertion was not confirmed. Inspect the cell before retrying.' };
        }

        logger.logActionExecution(FSB.sessionId, 'type', 'canvas_editor_cdp_direct', { hostname: window.location.hostname });

        // --- FORMATTED PASTE PATH ---
        const isGoogleDocs = window.location.hostname === 'docs.google.com' &&
                             window.location.pathname.startsWith('/document/');
        const textHasFormatting = FSB.hasMarkdownFormatting(params.text);

        if (isGoogleDocs && textHasFormatting) {
          logger.logActionExecution(FSB.sessionId, 'type', 'gdocs_formatted_paste_attempt', {
            textLength: params.text.length,
            hasFormatting: true
          });
          let pasteStarted = false;
          try {
            const cursorTarget = document.querySelector('.kix-page-content-wrapper') ||
                                 document.querySelector('.kix-paginateddocumentplugin') ||
                                 document.querySelector('.kix-page') ||
                                 document.querySelector('.kix-appview-editor');
            if (cursorTarget) {
              cursorTarget.focus();
              cursorTarget.click();
              logger.debug('gdocs_formatted_paste: focused cursor target', { tagName: cursorTarget.tagName, className: cursorTarget.className?.substring?.(0, 60) });
              await waitForStability('click');
            }

            // Paste over the selection so a refused paste preserves the document.
            if (clearCanvasFirst) {
              const isMac = navigator.userAgent?.includes('Macintosh') || navigator.platform?.includes('Mac');
              const selected = await new Promise((resolve, reject) => {
                chrome.runtime.sendMessage({
                  action: 'keyboardDebuggerAction',
                  method: 'pressKey',
                  key: 'a',
                  modifiers: { ctrl: !isMac, meta: isMac, shift: false, alt: false }
                }, (response) => {
                  if (chrome.runtime.lastError) reject(new Error(chrome.runtime.lastError.message));
                  else resolve(response);
                });
              });
              if (!selected?.success) return { ...selected, success: false,
                outcome: selected?.result?.mayHaveExecuted ? 'unknown' : 'failed',
                mayHaveExecuted: !!selected?.result?.mayHaveExecuted };
              await waitForStability('type_complete');
            }

            const html = FSB.markdownToHTML(params.text);
            const plainText = FSB.stripMarkdown(params.text);
            pasteStarted = true;
            const pasteResult = await FSB.clipboardPasteHTML(html, plainText, { replaceAll: clearCanvasFirst });
            if (pasteResult.code === 'TAB_NOT_FOREGROUND') return { ...pasteResult,
              outcome: 'failed', mayHaveExecuted: false };

            if (pasteResult.success) {
              logger.logActionExecution(FSB.sessionId, 'type', 'gdocs_formatted_paste_verified', {
                textLenBefore: pasteResult.textLenBefore,
                textLenAfter: pasteResult.textLenAfter
              });
              if (params.pressEnter) {
                await waitForStability('type_keystroke');
                document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', keyCode: 13, bubbles: true }));
                document.dispatchEvent(new KeyboardEvent('keyup', { key: 'Enter', code: 'Enter', keyCode: 13, bubbles: true }));
              }
              return {
                success: true,
                typed: params.text,
                method: 'gdocs_formatted_clipboard_paste',
                pressedEnter: !!params.pressEnter,
                hadEffect: true,
                note: 'Google Docs -- markdown converted to HTML, pasted via clipboard for rich formatting'
              };
            }
            logger.warn('Formatted paste was not confirmed', {
              error: pasteResult.error,
              textLenBefore: pasteResult.textLenBefore,
              textLenAfter: pasteResult.textLenAfter,
              nothingInserted: !!pasteResult.nothingInserted
            });
            if (!pasteResult.nothingInserted) {
              return { success: false, outcome: 'unknown', mayHaveExecuted: true,
                error: 'Formatted paste may have executed. Inspect the document before retrying.' };
            }
            // The paste provably changed nothing; the plain insertion below is the only write.
          } catch (fmtError) {
            if (pasteStarted) {
              return { success: false, outcome: 'unknown', mayHaveExecuted: true,
                error: 'Formatted paste may have executed. Inspect the document before retrying.' };
            }
            // Selection alone does not change document text.
            logger.warn('Formatted paste was not attempted', { error: fmtError.message });
          }
        }
        // --- END FORMATTED PASTE PATH ---

        const cdpText = (isGoogleDocs && textHasFormatting) ? FSB.stripMarkdown(params.text) : params.text;

        try {
          const cdpResult = await new Promise((resolve, reject) => {
            chrome.runtime.sendMessage({
              action: 'cdpInsertText',
              text: cdpText,
              clearFirst: clearCanvasFirst
            }, (response) => {
              if (chrome.runtime.lastError) reject(new Error(chrome.runtime.lastError.message));
              else if (response && response.success) resolve(response);
              else reject(Object.assign(new Error(response?.error || 'CDP insertion failed'), { response }));
            });
          });
          // Trust CDP on canvas editors -- no DOM validation possible
          if (params.pressEnter) {
            await waitForStability('type_keystroke');
            document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', keyCode: 13, bubbles: true }));
            document.dispatchEvent(new KeyboardEvent('keyup', { key: 'Enter', code: 'Enter', keyCode: 13, bubbles: true }));
          }
          return {
            success: true,
            typed: params.text,
            method: 'canvas_editor_cdp',
            pressedEnter: !!params.pressEnter,
            hadEffect: true,
            note: 'Canvas-based editor -- CDP insertion used, DOM validation skipped'
          };
        } catch (cdpError) {
          const refused = cdpRefusedBeforeInput(cdpError.response);
          if (refused) return refused;
          return { success: false, outcome: 'unknown', mayHaveExecuted: true,
            error: 'CDP insertion may have executed. Inspect the editor before retrying.', typed: params.text };
        }
      }

      if (!isInput && !isContentEditable) {
        lastAttemptError = 'Element is not an input field';
        continue; // Try next selector
      }

      // Universal activation strategy - click ALL input elements by default
      const shouldSkipClick = params.clickFirst === false; // Explicit opt-out only

      // Universal click-first activation (unless explicitly disabled)
      if (!shouldSkipClick) {
        element.click();
        await waitForStability('light');
      }

      // Always focus after clicking
      element.focus();
      await waitForStability('type_keystroke');

      // Final verification - ensure element is truly focused and ready.
      // Inside a shadow root the document only reports the host, so ask the
      // element's own root which element has focus.
      const focusAttempts = 0;
      if (element.getRootNode().activeElement !== element) {
        return { success: false, outcome: 'failed', mayHaveExecuted: false,
          error: 'Editable field did not receive focus' };
      }

      // Universal text insertion handling for both input elements and contenteditable
      let previousValue = '';
      let insertionSuccess = false;
      let textMayHaveExecuted = false;

      // CODE EDITOR CDP FAST-PATH
      if (codeEditorInfo.isCodeEditor) {
        // Use editor APIs to move their model cursors even in background tabs.
        if (['monaco', 'codemirror6', 'codemirror', 'ace'].includes(codeEditorInfo.type)) {
          try {
            logger.debug('Trying editor API via MAIN world injection', {
              sessionId: FSB.sessionId,
              editorType: codeEditorInfo.type,
              textLength: params.text.length
            });

            const editorResult = await new Promise((resolve, reject) => {
              chrome.runtime.sendMessage({
                action: 'monacoEditorInsert',
                text: params.text,
                clearFirst,
                selector: currentSelector
              }, (response) => {
                if (chrome.runtime.lastError) reject(new Error(chrome.runtime.lastError.message));
                else if (response?.success) resolve(response);
                else reject(new Error(response?.error || 'Editor API failed'));
              });
            });

            await waitForStability('type_complete');

            logger.debug('Editor API via MAIN world succeeded', {
              sessionId: FSB.sessionId,
              editorType: codeEditorInfo.type,
              method: editorResult.method
            });

            return {
              success: true,
              typed: params.text,
              method: editorResult.method,
              pressedEnter: !!params.pressEnter,
              clickedFirst: !shouldSkipClick,
              hadEffect: true,
              editorType: codeEditorInfo.type,
              elementInfo: {
                tag: element.tagName,
                type: 'code_editor',
                name: element.name || element.id || element.className
              }
            };
          } catch (editorApiError) {
            if (/No editor API found on page/.test(editorApiError.message)) {
              logger.debug('No editor API available; trying CDP', { sessionId: FSB.sessionId });
            } else {
            logger.debug('Editor API result uncertain; skipping fallback', {
              sessionId: FSB.sessionId,
              error: editorApiError.message
            });
            return { success: false, outcome: 'unknown', mayHaveExecuted: true,
              error: 'Editor insertion may have executed. Inspect the editor before retrying.' };
            }
          }
        }

        // STEP 2: CDP fast-path
        try {
          logger.debug('Code editor detected, using CDP fast-path', {
            sessionId: FSB.sessionId,
            editorType: codeEditorInfo.type,
            elementTag: element.tagName,
            textLength: params.text.length
          });

          const cdpResult = await new Promise((resolve, reject) => {
            chrome.runtime.sendMessage({
              action: 'cdpInsertText',
              text: params.text,
              clearFirst,
              // The editor keeps its own cursor, so appending moves it with a keystroke.
              position: clearFirst ? 'replace_all' : 'end',
              editorOwnsCaret: true
            }, (response) => {
              if (chrome.runtime.lastError) reject(new Error(chrome.runtime.lastError.message));
              else if (response?.success) resolve(response);
              else reject(Object.assign(new Error(response?.error || 'CDP failed'), { response }));
            });
          });

          await waitForStability('type_complete');

          logger.debug('CDP code editor fast-path succeeded', {
            sessionId: FSB.sessionId,
            editorType: codeEditorInfo.type
          });

          return {
            success: true,
            typed: params.text,
            method: 'cdp_code_editor',
            pressedEnter: !!params.pressEnter,
            clickedFirst: !shouldSkipClick,
            hadEffect: true,
            editorType: codeEditorInfo.type,
            elementInfo: {
              tag: element.tagName,
              type: 'code_editor',
              name: element.name || element.id || element.className
            }
          };
        } catch (cdpCodeEditorError) {
          const refused = cdpRefusedBeforeInput(cdpCodeEditorError.response);
          if (refused?.code === 'TAB_NOT_FOREGROUND') return refused;
          if (refused) {
            logger.debug('CDP sent no input; trying DOM editor insertion', { sessionId: FSB.sessionId });
          } else {
            logger.debug('CDP code editor result uncertain; skipping fallback', {
              sessionId: FSB.sessionId,
              error: cdpCodeEditorError.message
            });
            return { success: false, outcome: 'unknown', mayHaveExecuted: true,
              error: 'CDP insertion may have executed. Inspect the editor before retrying.' };
          }
        }
      }

      if (isCodeEditorInput) {
        previousValue = element.value || '';
        element.focus();
        await waitForStability('light');

        let codeInserted = false;

        if (!codeInserted && document.execCommand) {
          try {
            if (clearFirst) element.select();
            else element.setSelectionRange(element.value.length, element.value.length);
            if (document.execCommand('insertText', false, params.text)) {
              codeInserted = true;
              textMayHaveExecuted = true;
            }
          } catch (e) {
            logger.debug('Code editor execCommand failed', { error: e.message });
          }
        }

        if (!codeInserted) {
          if (element.value !== previousValue) {
            return { success: false, outcome: 'unknown', mayHaveExecuted: true,
              error: 'Editor content changed unexpectedly. Inspect it before retrying.' };
          }
          element.value = clearFirst ? params.text : previousValue + params.text;
          textMayHaveExecuted = true;
          element.dispatchEvent(new Event('input', { bubbles: true }));
          element.dispatchEvent(new Event('change', { bubbles: true }));
        }

        logger.debug('Code editor typing complete', {
          sessionId: FSB.sessionId,
          editorType: codeEditorInfo.type,
          method: codeInserted ? 'specialized' : 'fallback',
          textLength: params.text.length
        });

      } else if (isInput) {
        previousValue = element.value;
        element.value = clearFirst ? params.text : previousValue + params.text;
        textMayHaveExecuted = true;
        element.dispatchEvent(new Event('input', { bubbles: true }));
        element.dispatchEvent(new Event('change', { bubbles: true }));
        element.dispatchEvent(new KeyboardEvent('keyup', { bubbles: true }));
      } else if (isContentEditable) {
        previousValue = readInitialEditorText(element);
        element.focus();
        selectEditableInsertion(element, clearFirst);
        let commandReportedSuccess = false;
        try {
          commandReportedSuccess = Boolean(document.execCommand &&
            document.execCommand('insertText', false, params.text));
        } catch (error) {
          logger.debug('Editable insertText failed', { sessionId: FSB.sessionId, error: error.message });
        }
        await waitForStability('type_keystroke');
        const expected = clearFirst
          ? normalizeEditorText(params.text)
          : previousValue + normalizeEditorText(params.text);
        const observed = readEditorText(element);
        insertionSuccess = observed === expected;
        if (!insertionSuccess) {
          const mayHaveExecuted = commandReportedSuccess || observed !== previousValue;
          return {
            success: false,
            outcome: mayHaveExecuted ? 'unknown' : 'failed',
            mayHaveExecuted,
            error: mayHaveExecuted
              ? 'Editable text changed but did not match the requested text. Inspect it before retrying.'
              : 'The editable field did not accept the text.',
            expectedValue: reportedText(expected),
            actualValue: reportedText(observed),
            final_text: reportedText(observed)
          };
        }
      }

      // Verify insertion before Enter or Tab can submit and clear the field.
      const insertionCheck = readEditorText(element);
      const expectedValue = clearFirst
        ? normalizeEditorText(params.text)
        : normalizeEditorText(previousValue) + normalizeEditorText(params.text);
      const finalSuccess = insertionCheck === expectedValue;
      const isAmazonSearch = element.id === 'twotabsearchtextbox' ||
                             element.name === 'searchtext' ||
                             window.location.hostname.includes('amazon');

      if (!finalSuccess || (isContentEditable && !insertionSuccess)) {
        const mayHaveExecuted = textMayHaveExecuted || insertionCheck !== normalizeEditorText(previousValue);
        return {
          success: false,
          outcome: mayHaveExecuted ? 'unknown' : 'failed',
          mayHaveExecuted,
          error: mayHaveExecuted
            ? 'Text insertion was attempted but could not be verified. Inspect the field before retrying.'
            : 'The field did not accept the requested text.',
          typed: params.text,
          actualValue: reportedText(insertionCheck),
          expectedValue: reportedText(expectedValue),
          final_text: reportedText(insertionCheck)
        };
      }

      // Gmail/email recipient field: dispatch Tab to confirm the recipient "chip"
      const recipientKeywords = ['to recipients', 'cc recipients', 'bcc recipients', 'to', 'cc', 'bcc', 'recipients'];
      const elAriaLabel = (element.getAttribute('aria-label') || '').toLowerCase();
      const elName = (element.getAttribute('name') || '').toLowerCase();
      const isRecipientField = recipientKeywords.some(kw => elAriaLabel.includes(kw)) ||
                               ['to', 'cc', 'bcc'].includes(elName);
      const looksLikeEmail = params.text && params.text.includes('@');

      if (isRecipientField && looksLikeEmail) {
        logger.debug('Recipient field detected, sending Tab to confirm chip', {
          sessionId: FSB.sessionId, ariaLabel: elAriaLabel, text: params.text
        });
        await waitForStability('type_complete');
        element.dispatchEvent(new KeyboardEvent('keydown', {
          key: 'Tab', code: 'Tab', keyCode: 9, which: 9, bubbles: true, cancelable: true
        }));
        element.dispatchEvent(new KeyboardEvent('keyup', {
          key: 'Tab', code: 'Tab', keyCode: 9, which: 9, bubbles: true, cancelable: true
        }));
        await waitForStability('type_complete');
      }

      // Optional: Press Enter after typing
      if (params.pressEnter) {
        const enterEvent = new KeyboardEvent('keydown', {
          key: 'Enter', code: 'Enter', keyCode: 13, which: 13,
          bubbles: true, cancelable: true
        });
        element.dispatchEvent(enterEvent);
        const enterUpEvent = new KeyboardEvent('keyup', {
          key: 'Enter', code: 'Enter', keyCode: 13, which: 13,
          bubbles: true, cancelable: true
        });
        element.dispatchEvent(enterUpEvent);
      }

      const finalCheck = readEditorText(element);

      // Gmail recipient chip check
      if (isRecipientField && looksLikeEmail && finalCheck !== expectedValue) {
        const chipEl = element.closest('[role="list"], .fX, .afV')?.querySelector(
          '.vR, [data-hovercard-id], [data-name], .afX'
        );
        const fieldCleared = finalCheck.trim() === '' || !finalCheck.includes(params.text);
        if (chipEl || fieldCleared) {
          logger.debug('Recipient chip detected or field cleared after Tab, treating as success', {
            sessionId: FSB.sessionId, chipFound: !!chipEl, fieldCleared
          });
          return {
            success: true,
            typed: params.text,
            method: 'recipient_chip',
            pressedEnter: !!params.pressEnter,
            clickedFirst: !shouldSkipClick,
            hadEffect: true,
            note: chipEl ? 'recipient_chip_confirmed' : 'field_cleared_after_tab',
            elementInfo: {
              tag: element.tagName,
              type: isInput ? element.type : 'contenteditable',
              name: element.name || element.id || FSB.getClassName(element)
            }
          };
        }
      }

      if (isContentEditable) {
        return {
          success: true,
          typed: params.text,
          final_text: reportedText(finalCheck),
          actualValue: reportedText(finalCheck),
          selector: currentSelector,
          hadEffect: true,
          insertionSuccess: true,
          validationPassed: true,
          pressedEnter: !!params.pressEnter
        };
      }

      // Wait for page stability before capturing post-state. A plain field
      // that still holds exactly the text answers on that; a recipient chip,
      // a suggestion list or an Enter may still change the page, so they keep
      // the full window until it does (adaptive waits, fsbEffectReached).
      const textHolds = !(isRecipientField && looksLikeEmail)
        && typedTextHolds(element, params, finalCheck, expectedValue);
      await waitForPageStability({ maxWait: 1000, stableTime: 200, settle: textHolds ? 'confirmed' : 'action' });

      // Capture post-state for verification
      let postState;
      let verification;
      do {
        postState = captureActionState(element, 'type');
        verification = verifyActionEffect(preState, postState, 'type');
      } while (!textHolds && !fsbEffectReached(preState, postState, verification.changes) && await fsbAwaitLateEffect());
      lastVerification = verification;

      if (!verification.verified) {
        verification.verified = true;
        verification.reason = 'Text insertion was verified before follow-up keys';
      }

      // Record successful action
      selectorUsed = currentSelector;
      actionRecorder.record(null, 'type', params, {
        selectorTried: params.selector,
        selectorUsed: currentSelector,
        elementFound: true,
        elementDetails: captureElementDetails(element),
        coordinatesUsed: null,
        coordinateSource: null,
        success: true,
        hadEffect: true,
        effectDetails: verification.changes,
        duration: Date.now() - startTime
      });

      return {
        success: true,
        typed: params.text,
        selector: currentSelector,
        selectorIndex: selectorIndex,
        usedFallback: selectorIndex > 0,
        hadEffect: true,
        verification: {
          verified: verification.verified,
          reason: verification.reason,
          changes: verification.changes
        },
        actualValue: reportedText(finalCheck),
        final_text: reportedText(finalCheck),
        pressedEnter: !!params.pressEnter,
        clickedFirst: !shouldSkipClick,
        focused: element.getRootNode().activeElement === element,
        focusAttempts: focusAttempts,
        scrolled: readiness.scrolled || false,
        insertionSuccess: isContentEditable ? insertionSuccess : true,
        amazonSpecific: isAmazonSearch,
        validationPassed: true,
        finalTextContent: reportedText(finalCheck),
        elementInfo: {
          tag: element.tagName,
          type: isInput ? element.type : 'contenteditable',
          previousValue: reportedText(previousValue.substring(0, 20)),
          name: element.name || element.id || FSB.getClassName(element),
          contentEditable: isContentEditable,
          ariaLabel: element.getAttribute('aria-label'),
          dataTestId: element.getAttribute('data-testid'),
          className: FSB.getClassName(element)
        }
      };
    }

    // Try fallback selectors for messaging interfaces
    const fallbackSelectors = FSB.generateMessagingSelectors(currentSelector);
    logger.debug('Trying fallback selectors for type', { sessionId: FSB.sessionId, count: fallbackSelectors.length });

    for (const fallbackSelector of fallbackSelectors) {
      const fallbackElement = document.querySelector(fallbackSelector);
      if (fallbackElement) {
        logger.logActionExecution(FSB.sessionId, 'type', 'fallback_found', { selector: fallbackSelector });
        return await tools.type({...params, selector: fallbackSelector});
      }
    }

    // Enhanced error reporting for debugging
    const availableInputs = Array.from(document.querySelectorAll('input, textarea, [contenteditable="true"]'))
      .map(el => ({
        tag: el.tagName,
        id: el.id,
        name: el.name,
        class: FSB.getClassName(el),
        type: el.type || 'contenteditable',
        visible: el.offsetWidth > 0 && el.offsetHeight > 0
      }))
      .slice(0, 5);

    logger.error('Failed to find typeable element', { sessionId: FSB.sessionId, selector: currentSelector, availableInputs });
    lastAttemptError = 'Input element not found with any selector';

    } catch (error) {
      logger.error('Unexpected error in type function', {
        sessionId: FSB.sessionId,
        error: error.message,
        stack: error.stack,
        params,
        currentSelector: currentSelector
      });

      if (mutationAttempted) {
        return { success: false, outcome: 'unknown', mayHaveExecuted: true,
          error: 'Text insertion may have executed. Inspect the field before retrying.' };
      }

      if (lastVerification && lastVerification.verified) {
        logger.warn('Type verification passed but post-success error occurred, returning success', {
          sessionId: FSB.sessionId,
          error: error.message,
          verification: lastVerification.reason
        });
        return {
          success: true,
          typed: params.text,
          selector: currentSelector,
          hadEffect: true,
          verification: {
            verified: true,
            reason: lastVerification.reason,
            changes: lastVerification.changes
          },
          pressedEnter: !!params.pressEnter,
          validationPassed: true,
          recoveredFromError: error.message
        };
      }

      lastAttemptError = error.message || 'Unknown error occurred in type function';
    }
    } // End selector loop

    // Canvas editor fallback: when all selectors fail but we're on a canvas editor
    if (FSB.isCanvasBasedEditor()) {
      // Google Sheets: use keyboard emulator first (same reason as above -- Input.insertText
      // doesn't enter cell edit mode, so text goes nowhere)
      const isGoogleSheetsFallback = window.location.hostname === 'docs.google.com' &&
                                     window.location.pathname.startsWith('/spreadsheets/');
      if (isGoogleSheetsFallback) {
        logger.logActionExecution(FSB.sessionId, 'type', 'google_sheets_fallback_keyboard', {
          hostname: window.location.hostname,
          reason: 'all selectors exhausted, using keyboard emulator for Sheets'
        });
        try {
          const twkResult = await tools.typeWithKeys({ text: params.text, clearFirst: false, delay: 20 });
          if (twkResult.success) {
            if (params.pressEnter) {
              await waitForStability('type_keystroke');
              await tools.keyPress({ key: 'Enter', useDebuggerAPI: true });
            }
            return {
              success: true,
              typed: params.text,
              method: 'google_sheets_keyboard_fallback',
              pressedEnter: !!params.pressEnter,
              note: 'Google Sheets fallback -- keyboard emulator used (all selectors exhausted)'
            };
          }
          return { success: false, outcome: 'unknown', mayHaveExecuted: true,
            error: 'Keyboard insertion was not confirmed. Inspect the cell before retrying.' };
        } catch (twkErr) {
          logger.debug('Google Sheets fallback typeWithKeys failed', { error: twkErr.message });
          return { success: false, outcome: 'unknown', mayHaveExecuted: true,
            error: 'Keyboard insertion may have executed. Inspect the cell before retrying.' };
        }
      }

      logger.logActionExecution(FSB.sessionId, 'type', 'canvas_fallback_attempt', {
        hostname: window.location.hostname,
        reason: 'all selectors exhausted'
      });
      try {
        const canvasTarget = document.querySelector('.kix-page-column') || document.querySelector('.kix-appview-editor');
        if (canvasTarget) {
          canvasTarget.click();
          await waitForStability('click');
          const eventTargetIframe = document.querySelector('.docs-texteventtarget-iframe');
          if (eventTargetIframe && eventTargetIframe.contentDocument) {
            try {
              const innerEditable = eventTargetIframe.contentDocument.querySelector('[contenteditable="true"]');
              if (innerEditable) innerEditable.focus();
            } catch (e) {
              // Cross-origin iframe
            }
          }
          await waitForStability('type_complete');
        }
        const cdpResult = await new Promise((resolve, reject) => {
          chrome.runtime.sendMessage({
            action: 'cdpInsertText',
            text: params.text,
            clearFirst: clearCanvasFirst
          }, (response) => {
            if (chrome.runtime.lastError) reject(new Error(chrome.runtime.lastError.message));
            else if (response && response.success) resolve(response);
            else reject(Object.assign(new Error(response?.error || 'CDP insertion failed'), { response }));
          });
        });
        if (params.pressEnter) {
          await waitForStability('type_keystroke');
          document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', keyCode: 13, bubbles: true }));
          document.dispatchEvent(new KeyboardEvent('keyup', { key: 'Enter', code: 'Enter', keyCode: 13, bubbles: true }));
        }
        return {
          success: true,
          typed: params.text,
          method: 'canvas_editor_cdp_fallback',
          pressedEnter: !!params.pressEnter,
          note: 'Canvas editor fallback -- no element found, CDP insertion used directly'
        };
      } catch (cdpFallbackErr) {
        logger.debug('Canvas editor CDP fallback failed', { error: cdpFallbackErr.message });
        const refused = cdpRefusedBeforeInput(cdpFallbackErr.response);
        if (refused) return refused;
        return { success: false, outcome: 'unknown', mayHaveExecuted: true,
          error: 'CDP insertion may have executed. Inspect the editor before retrying.' };
      }
    }

    // Record failure - all selectors exhausted
    const typeNotFoundDiagnostic = diagnoseElementFailure(params.selector);
    actionRecorder.record(null, 'type', params, {
      selectorTried: params.selector,
      selectorUsed: null,
      elementFound: false,
      elementDetails: null,
      coordinatesUsed: null,
      coordinateSource: null,
      success: false,
      error: lastAttemptError || 'Type action had no effect with any available selector',
      hadEffect: false,
      diagnostic: typeNotFoundDiagnostic,
      duration: Date.now() - startTime
    });

    const typeFailReport = buildFailureReport('type', params.selector, lastElement, lastAttemptError || 'Type action had no effect with any available selector', typeNotFoundDiagnostic);
    typeFailReport.hadEffect = false;
    typeFailReport.selectorsTriad = selectors.length;
    typeFailReport.lastVerification = lastVerification;
    return typeFailReport;
  },
  // Press Enter key on an element with verification
  pressEnter: async (params) => {
    const startTime = Date.now();
    const selectors = params.selectors || [params.selector];
    let lastAttemptError = null;
    let lastVerification = null;
    let lastElement = null;

    for (let selectorIndex = 0; selectorIndex < selectors.length; selectorIndex++) {
      const currentSelector = selectors[selectorIndex];

      try {
        let element = FSB.querySelectorWithShadow(currentSelector);
        if (!element) {
          lastAttemptError = `Element not found with selector: ${currentSelector}`;
          continue;
        }

        const readiness = await FSB.smartEnsureReady(element, 'pressEnter');
        if (!readiness.ready) {
          lastAttemptError = `Element not ready: ${readiness.failureReason}`;
          continue;
        }

        if (readiness.scrolled) {
          const refetched = refetchAfterScroll(element, params, () => FSB.querySelectorWithShadow(currentSelector));
          element = refetched.element;
          if (!element) {
            lastAttemptError = refetched.error;
            continue;
          }
        }

        const isInsideForm = !!element.closest('form');
        const preState = captureActionState(element, 'pressEnter');
        const preUrl = window.location.href;
        const preValue = typeof element.value === 'string' ? element.value : '';
        let submitSeen = false;
        const noteSubmit = () => { submitSeen = true; };
        document.addEventListener('submit', noteSubmit, true);

        let enter;
        let verification;
        let submitted;
        // The listener stays until the Enter has been judged for the last time:
        // a form that checks its fields first may submit during a later wait.
        try {
          element.focus();
          enter = await sendEnterKey(element);
          if (enter.unknown) return enter.unknown;
          await waitForPageStability({ maxWait: 2000, stableTime: 300, settle: 'action' });

          // Judged again while a form's sign of the Enter, or what the Enter
          // does to the page, may still be on its way (adaptive waits,
          // fsbEffectReached); once, as before, without.
          let postState;
          do {
            postState = captureActionState(element, 'pressEnter');
            verification = verifyActionEffect(preState, postState, 'pressEnter');
            lastVerification = verification;

            // Inside a form only the form's own signs confirm the Enter: a submit
            // event, a new URL, the page leaving, the field gone from the page,
            // or its value cleared. Focus moving, or the page changing somewhere
            // else, does not. Nor does a submit that "Leave site?" may have
            // stopped.
            submitted = (submitSeen && verification.changes?.askedToLeave !== true) || window.location.href !== preUrl
              || verification.changes?.navigationStarted === true || !element.isConnected
              || (preValue !== '' && element.value === '');
          } while (!((!isInsideForm || submitted) && fsbEffectReached(preState, postState, verification.changes))
            && await fsbAwaitLateEffect());
        } finally {
          document.removeEventListener('submit', noteSubmit, true);
        }
        const warning = enter.warning ? { warning: enter.warning } : {};
        if (isInsideForm && !submitted) {
          return {
            success: false,
            outcome: 'unknown',
            mayHaveExecuted: true,
            key: 'Enter',
            selector: currentSelector,
            hadEffect: false,
            error: 'Enter was dispatched but submission could not be confirmed. Inspect the page before retrying.',
            verification,
            ...warning
          };
        }
        const hadEffect = isInsideForm || verification.verified;

        actionRecorder.record(null, 'pressEnter', params, {
          selectorTried: params.selector,
          selectorUsed: currentSelector,
          elementFound: true,
          elementDetails: captureElementDetails(element),
          coordinatesUsed: null,
          coordinateSource: null,
          success: true,
          hadEffect,
          effectDetails: verification.changes,
          duration: Date.now() - startTime
        });

        return {
          success: true,
          key: 'Enter',
          selector: currentSelector,
          selectorIndex: selectorIndex,
          usedFallback: selectorIndex > 0,
          hadEffect,
          isInsideForm: isInsideForm,
          verification: {
            verified: verification.verified,
            reason: verification.reason,
            changes: verification.changes
          },
          ...warning
        };
      } catch (error) {
        lastAttemptError = error.message;
      }
    }

    const enterNotFoundDiagnostic = diagnoseElementFailure(params.selector);
    actionRecorder.record(null, 'pressEnter', params, {
      selectorTried: params.selector,
      selectorUsed: null,
      elementFound: false,
      elementDetails: null,
      coordinatesUsed: null,
      coordinateSource: null,
      success: false,
      error: lastAttemptError || 'Enter key had no effect with any available selector',
      hadEffect: false,
      diagnostic: enterNotFoundDiagnostic,
      duration: Date.now() - startTime
    });

    const enterFailReport = buildFailureReport('pressEnter', params.selector, lastElement, lastAttemptError || 'Enter key had no effect with any available selector', enterNotFoundDiagnostic);
    enterFailReport.hadEffect = false;
    enterFailReport.selectorsTriad = selectors.length;
    enterFailReport.lastVerification = lastVerification;
    return enterFailReport;
  },

  // Move mouse to coordinates (simulated)
  moveMouse: (params) => {
    const element = FSB.pageElementFromPoint(params.x, params.y);
    if (element) {
      element.dispatchEvent(new MouseEvent('mouseover', {
        bubbles: true,
        clientX: params.x,
        clientY: params.y
      }));
      return { success: true, movedTo: { x: params.x, y: params.y } };
    }
    return { success: false, error: 'No element at coordinates' };
  },

  // Navigate to a URL
  navigate: async (params) => {
    if (!params.url) {
      return { success: false, error: 'No URL provided' };
    }

    const preNavState = {
      url: window.location.href,
      timestamp: Date.now()
    };

    let targetUrl;
    try {
      const url = new URL(params.url);
      targetUrl = params.url;
    } catch (e) {
      if (!params.url.startsWith('http://') && !params.url.startsWith('https://')) {
        const urlWithProtocol = 'https://' + params.url;
        try {
          new URL(urlWithProtocol);
          targetUrl = urlWithProtocol;
        } catch (e2) {
          return { success: false, error: 'Invalid URL format' };
        }
      } else {
        return { success: false, error: 'Invalid URL format' };
      }
    }

    window.location.href = targetUrl;

    return {
      success: true,
      hadEffect: true,
      navigatingTo: targetUrl,
      fromUrl: preNavState.url,
      verification: {
        note: 'Navigation initiated - verification will occur after page load',
        expectedUrl: targetUrl
      }
    };
  },

  // Search Google for a website
  searchGoogle: (params) => {
    if (!params.query) {
      return { success: false, error: 'No search query provided' };
    }

    const encodedQuery = encodeURIComponent(params.query);
    const googleSearchUrl = `https://www.google.com/search?q=${encodedQuery}`;

    window.location.href = googleSearchUrl;
    return { success: true, searchingFor: params.query, url: googleSearchUrl };
  },

  // Site-aware search: uses the current site's own search input when available,
  // falling back to Google search only when no site search input is found.
  siteSearch: async (params) => {
    if (!params.query) {
      return { success: false, error: 'No search query provided' };
    }

    const detected = detectSiteSearchInput();

    // Fallback to Google if no site search input found
    if (!detected) {
      const googleResult = tools.searchGoogle(params);
      return { ...googleResult, method: 'google-fallback' };
    }

    const { element: searchInput, tier, selector: matchedSelector } = detected;

    let submissionAttempted = false;
    try {
      // Ensure element is ready (also dismisses cookie consent per Phase 130)
      if (typeof FSB.smartEnsureReady === 'function') {
        await FSB.smartEnsureReady(searchInput, 'click');
      }

      // Focus and click the search input
      searchInput.focus();
      searchInput.click();

      // Clear existing text
      searchInput.value = '';
      searchInput.dispatchEvent(new Event('input', { bubbles: true }));

      // Type the query (set value directly + dispatch input event)
      searchInput.value = params.query;
      searchInput.dispatchEvent(new Event('input', { bubbles: true }));

      // Wait 200ms for autocomplete to populate
      await new Promise(resolve => setTimeout(resolve, 200));

      // Some pages swap their search box for a new one once it takes the
      // focus (Wikipedia mounts its typeahead box that way) and move the focus
      // to the new box. Find the box again, and put the query in it when the
      // page did not carry the query over.
      let field = searchInput;
      if (searchInput.isConnected === false) {
        const replacement = detectSiteSearchInput();
        if (replacement && replacement.element !== searchInput) {
          field = replacement.element;
          if (field.value !== params.query) {
            field.value = params.query;
            field.dispatchEvent(new Event('input', { bubbles: true }));
          }
          field.focus();
        }
      }

      // Capture pre-submit state for verifying effect
      const preUrl = window.location.href;

      // Submit with Enter, pressed as a person presses it where the page
      // allows (sendEnterKey); without that helper, one simulated Enter.
      submissionAttempted = true;
      let warning = {};
      if (typeof sendEnterKey === 'function') {
        const enter = await sendEnterKey(field);
        if (enter.unknown) {
          return { ...enter.unknown, query: params.query, searchInputSelector: matchedSelector, tier };
        }
        if (enter.warning) warning = { warning: enter.warning };
      } else {
        field.dispatchEvent(new KeyboardEvent('keydown', {
          key: 'Enter', code: 'Enter', keyCode: 13, which: 13,
          bubbles: true, cancelable: true
        }));
        field.dispatchEvent(new KeyboardEvent('keyup', {
          key: 'Enter', code: 'Enter', keyCode: 13, which: 13,
          bubbles: true, cancelable: true
        }));
      }

      // Wait for page stability after submit
      await waitForPageStability({ maxWait: 3000, stableTime: 500 });

      if (window.location.href === preUrl) {
        return { success: false, outcome: 'unknown', mayHaveExecuted: true,
          error: 'Search submission may have executed. Inspect the page before retrying.',
          query: params.query, searchInputSelector: matchedSelector, tier, ...warning };
      }

      return {
        success: true,
        query: params.query,
        method: 'site-search',
        searchInputSelector: matchedSelector,
        tier,
        url: window.location.href,
        ...warning
      };
    } catch (error) {
      if (submissionAttempted) {
        return { success: false, outcome: 'unknown', mayHaveExecuted: true,
          error: 'Search submission may have executed. Inspect the page before retrying.',
          query: params.query, searchInputSelector: matchedSelector, tier };
      }
      const googleResult = tools.searchGoogle(params);
      return { ...googleResult, method: 'google-fallback', siteSearchError: error.message };
    }
  },

  // Wait for element to appear
  waitForElement: async (params) => {
    const { selector, timeout = 5000 } = params;
    const startTime = Date.now();

    return new Promise((resolve) => {
      let done = false;
      let checkInterval = null;
      let deadline = null;
      const check = (atDeadline) => {
        if (done) return;
        const element = FSB.querySelectorWithShadow(selector);
        if (element || atDeadline || Date.now() - startTime > timeout) {
          done = true;
          clearInterval(checkInterval);
          clearTimeout(deadline);
          resolve({
            success: !!element,
            found: !!element,
            selector,
            waitTime: Date.now() - startTime
          });
        }
      };
      checkInterval = setInterval(() => check(false), 100);
      // A hidden Safari page can stall the interval (waitForPageStability);
      // this one-shot check still ends the wait at its timeout.
      deadline = setTimeout(() => check(true), timeout);
    });
  },

  // Verify if a message was successfully sent by checking DOM changes
  verifyMessageSent: async (params) => {
    const { timeout = 5000, messageText = '' } = params;
    const startTime = Date.now();

    try {
      const indicators = [
        () => {
          const messages = document.querySelectorAll([
            '[data-testid*="message"]', '.message', '.chat-message', '.msg-',
            '[aria-label*="message"]', '.conversation-message', '.dm-message',
            '.tweet-text', '.msg-form__sent-confirm', '.message-in', '.copyable-text'
          ].join(', '));

          if (messageText) {
            return Array.from(messages).some(msg =>
              msg.textContent?.includes(messageText.substring(0, 20))
            );
          } else {
            const currentCount = messages.length;
            const previousCount = window.fsb_lastMessageCount || 0;
            window.fsb_lastMessageCount = currentCount;
            return currentCount > previousCount;
          }
        },
        () => {
          const inputs = document.querySelectorAll([
            '[contenteditable="true"]', 'textarea', 'input[type="text"]',
            '.message-input', '.compose-input'
          ].join(', '));
          return Array.from(inputs).some(input => {
            const content = input.textContent || input.value || '';
            return content.trim() === '';
          });
        },
        () => {
          const confirmations = document.querySelectorAll([
            '.sent-confirmation', '.message-sent', '.delivery-confirmation',
            '[aria-label*="sent"]', '.success-indicator', '.checkmark'
          ].join(', '));
          return confirmations.length > 0 &&
                 Array.from(confirmations).some(el => el.offsetParent !== null);
        },
        () => {
          const sendButtons = document.querySelectorAll([
            '[aria-label*="send"]', 'button[type="submit"]',
            '.send-button', '.submit-button', '[data-testid*="send"]'
          ].join(', '));
          return Array.from(sendButtons).some(button =>
            button.disabled ||
            button.classList.contains('loading') ||
            button.classList.contains('sent') ||
            button.textContent?.toLowerCase().includes('sent')
          );
        }
      ];

      while (Date.now() - startTime < timeout) {
        for (let i = 0; i < indicators.length; i++) {
          try {
            if (indicators[i]()) {
              return {
                success: true,
                verified: true,
                method: `indicator_${i + 1}`,
                waitTime: Date.now() - startTime
              };
            }
          } catch (error) {
            // Ignore individual indicator errors
          }
        }
        await new Promise(resolve => setTimeout(resolve, 200));
      }

      return {
        success: true,
        verified: false,
        waitTime: Date.now() - startTime,
        note: 'Could not verify message sending, but no errors occurred'
      };

    } catch (error) {
      return {
        success: false,
        error: error.message,
        waitTime: Date.now() - startTime
      };
    }
  },
  waitForDOMStable: async (params) => {
    const { timeout = 5000, stableTime = 500 } = params;
    const startTime = Date.now();
    let lastChangeTime = Date.now();
    let changeCount = 0;
    let networkRequestCount = 0;

    const originalFetch = window.fetch;
    const originalXHROpen = XMLHttpRequest.prototype.open;

    window.fetch = function(...args) {
      networkRequestCount++;
      lastChangeTime = Date.now();
      return originalFetch.apply(this, args);
    };

    XMLHttpRequest.prototype.open = function(...args) {
      networkRequestCount++;
      lastChangeTime = Date.now();
      return originalXHROpen.apply(this, args);
    };

    return new Promise((resolve) => {
      const observer = new MutationObserver((mutations) => {
        const significantMutations = mutations.filter(mutation => {
          if (mutation.type === 'attributes' && mutation.attributeName === 'style') {
            const target = mutation.target;
            if (target.classList && (
              target.classList.contains('loading') ||
              target.classList.contains('spinner') ||
              target.classList.contains('progress')
            )) {
              return false;
            }
          }
          return true;
        });

        if (significantMutations.length > 0) {
          changeCount += significantMutations.length;
          lastChangeTime = Date.now();
        }
      });

      observer.observe(document.body, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeOldValue: false,
        characterData: true,
        attributeFilter: ['class', 'id', 'data-*', 'aria-*']
      });

      let done = false;
      let checkInterval = null;
      let deadline = null;
      let safety = null;
      const check = (atDeadline) => {
        if (done) return;
        const now = Date.now();
        const timeSinceLastChange = now - lastChangeTime;
        const totalTime = now - startTime;

        const isStable = timeSinceLastChange >= stableTime;
        const hasTimedOut = atDeadline || totalTime >= timeout;

        if (isStable || hasTimedOut) {
          done = true;
          clearInterval(checkInterval);
          clearTimeout(deadline);
          clearTimeout(safety);
          observer.disconnect();

          window.fetch = originalFetch;
          XMLHttpRequest.prototype.open = originalXHROpen;

          const result = {
            success: true,
            stable: isStable,
            waitTime: totalTime,
            changeCount,
            networkRequestCount,
            reason: hasTimedOut ? 'timeout' : 'stable',
            stability: isStable ? 'good' : 'poor'
          };

          logger.logTiming(FSB.sessionId, 'WAIT', 'dom_stable', totalTime, { changes: changeCount });
          logger.logDOMOperation(FSB.sessionId, 'stability_check', result);
          resolve(result);
        }
      };
      checkInterval = setInterval(() => check(false), 50);
      // A hidden Safari page can stall the interval (waitForPageStability);
      // this one-shot check still ends the wait at its timeout.
      deadline = setTimeout(() => check(true), timeout);

      safety = setTimeout(() => {
        if (done) return;
        done = true;
        clearInterval(checkInterval);
        clearTimeout(deadline);
        observer.disconnect();
        window.fetch = originalFetch;
        XMLHttpRequest.prototype.open = originalXHROpen;

        resolve({
          success: true,
          stable: false,
          waitTime: timeout,
          changeCount,
          networkRequestCount,
          reason: 'safety_timeout',
          stability: 'unknown'
        });
      }, timeout + 1000);
    });
  },

  // Detect loading indicators
  detectLoadingState: (params) => {
    const detectStart = Date.now();
    const loadingPatterns = [
      '.loading', '.loader', '.spinner', '.progress', '.loading-spinner',
      '.load-more', '.is-loading', '.in-progress', '.pending',
      'div[class*="loading"]', 'div[class*="loader"]', 'div[class*="spinner"]',
      'div[class*="progress"]', '[aria-busy="true"]',
      '.MuiCircularProgress-root', '.ant-spin', '.el-loading-mask',
      '[data-loading="true"]', '[data-state="loading"]'
    ];

    for (const pattern of loadingPatterns) {
      const elements = document.querySelectorAll(pattern);
      for (const element of elements) {
        const rect = element.getBoundingClientRect();
        const isVisible = rect.width > 0 && rect.height > 0 &&
                         window.getComputedStyle(element).display !== 'none' &&
                         window.getComputedStyle(element).visibility !== 'hidden';

        if (isVisible) {
          const result = {
            loading: true,
            indicator: pattern,
            element: {
              tag: element.tagName,
              class: FSB.getClassName(element),
              id: element.id
            }
          };
          logger.logTiming(FSB.sessionId, 'WAIT', 'loading_detect', Date.now() - detectStart, { loading: true, indicator: pattern });
          return result;
        }
      }
    }

    const loadingTexts = ['loading', 'please wait', 'processing', 'fetching', 'updating'];
    const textElements = document.querySelectorAll('*');

    for (const element of textElements) {
      const text = element.textContent?.toLowerCase() || '';
      if (loadingTexts.some(loadingText => text.includes(loadingText))) {
        const rect = element.getBoundingClientRect();
        const isVisible = rect.width > 0 && rect.height > 0;

        if (isVisible && element.children.length === 0) {
          const result = {
            loading: true,
            indicator: 'text',
            text: element.textContent?.trim().substring(0, 50)
          };
          logger.logTiming(FSB.sessionId, 'WAIT', 'loading_detect', Date.now() - detectStart, { loading: true, indicator: 'text' });
          return result;
        }
      }
    }

    logger.logTiming(FSB.sessionId, 'WAIT', 'loading_detect', Date.now() - detectStart, { loading: false });
    return { loading: false };
  },

  // Right click on element
  rightClick: async (params) => {
    const startTime = Date.now();
    let element = FSB.querySelectorWithShadow(params.selector);
    if (!element) {
      actionRecorder.record(null, 'rightClick', params, { selectorTried: params.selector, elementFound: false, success: false, error: 'Element not found', diagnostic: generateDiagnostic('elementNotFound', { selector: params.selector }), duration: Date.now() - startTime });
      return { success: false, error: 'Element not found', selector: params.selector };
    }

    const readiness = await FSB.smartEnsureReady(element, 'rightClick');
    if (!readiness.ready) {
      actionRecorder.record(null, 'rightClick', params, { selectorTried: params.selector, selectorUsed: params.selector, elementFound: true, elementDetails: captureElementDetails(element), success: false, error: `Element not ready for right click: ${readiness.failureReason}`, diagnostic: generateDiagnostic('notReady', { selector: params.selector, checks: readiness.checks }), duration: Date.now() - startTime });
      return { success: false, error: `Element not ready for right click: ${readiness.failureReason}`, selector: params.selector, checks: readiness.checks };
    }

    if (readiness.scrolled) {
      const refetched = refetchAfterScroll(element, params, () => FSB.querySelectorWithShadow(params.selector));
      element = refetched.element;
      if (!element) {
        actionRecorder.record(null, 'rightClick', params, { selectorTried: params.selector, elementFound: false, success: false, error: refetched.error, diagnostic: generateDiagnostic('elementNotFound', { selector: params.selector }), duration: Date.now() - startTime });
        return { success: false, error: refetched.error, selector: params.selector };
      }
    }

    const rect = element.getBoundingClientRect();
    const event = new MouseEvent('contextmenu', {
      bubbles: true, cancelable: true, view: window,
      clientX: rect.left + rect.width / 2,
      clientY: rect.top + rect.height / 2
    });
    element.dispatchEvent(event);
    actionRecorder.record(null, 'rightClick', params, { selectorTried: params.selector, selectorUsed: params.selector, elementFound: true, elementDetails: captureElementDetails(element), coordinatesUsed: { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 }, coordinateSource: 'element_center', success: true, hadEffect: true, duration: Date.now() - startTime });
    return { success: true, rightClicked: params.selector, scrolled: readiness.scrolled };
  },

  // Double click on element
  doubleClick: async (params) => {
    const startTime = Date.now();
    let element = FSB.querySelectorWithShadow(params.selector);
    if (!element) {
      actionRecorder.record(null, 'doubleClick', params, { selectorTried: params.selector, elementFound: false, success: false, error: 'Element not found', diagnostic: generateDiagnostic('elementNotFound', { selector: params.selector }), duration: Date.now() - startTime });
      return { success: false, error: 'Element not found', selector: params.selector };
    }

    const readiness = await FSB.smartEnsureReady(element, 'doubleClick');
    if (!readiness.ready) {
      actionRecorder.record(null, 'doubleClick', params, { selectorTried: params.selector, selectorUsed: params.selector, elementFound: true, elementDetails: captureElementDetails(element), success: false, error: `Element not ready for double click: ${readiness.failureReason}`, diagnostic: generateDiagnostic('notReady', { selector: params.selector, checks: readiness.checks }), duration: Date.now() - startTime });
      return { success: false, error: `Element not ready for double click: ${readiness.failureReason}`, selector: params.selector, checks: readiness.checks };
    }

    if (readiness.scrolled) {
      const refetched = refetchAfterScroll(element, params, () => FSB.querySelectorWithShadow(params.selector));
      element = refetched.element;
      if (!element) {
        actionRecorder.record(null, 'doubleClick', params, { selectorTried: params.selector, elementFound: false, success: false, error: refetched.error, diagnostic: generateDiagnostic('elementNotFound', { selector: params.selector }), duration: Date.now() - startTime });
        return { success: false, error: refetched.error, selector: params.selector };
      }
    }

    const rect = element.getBoundingClientRect();
    const event = new MouseEvent('dblclick', {
      bubbles: true, cancelable: true, view: window,
      clientX: rect.left + rect.width / 2,
      clientY: rect.top + rect.height / 2
    });
    element.dispatchEvent(event);
    actionRecorder.record(null, 'doubleClick', params, { selectorTried: params.selector, selectorUsed: params.selector, elementFound: true, elementDetails: captureElementDetails(element), coordinatesUsed: { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 }, coordinateSource: 'element_center', success: true, hadEffect: true, duration: Date.now() - startTime });
    return { success: true, doubleClicked: params.selector, scrolled: readiness.scrolled };
  },

  // Enhanced keyboard key press with Chrome Debugger API fallback
  keyPress: async (params) => {
    const { key, ctrlKey = false, shiftKey = false, altKey = false, metaKey = false, selector, useDebuggerAPI = true } = params;

    // Track whether the trusted CDP path was attempted and, if so, why it failed.
    // These surface on the synthetic domEvents fallback below so a no-op untrusted
    // dispatch (e.g. inside a cross-origin payment/OAuth iframe) is not masked as a
    // plain success.
    let cdpAttempted = false;
    let cdpError = null;
    // The browser has no trusted keys at all (Safari: no chrome.debugger).
    let trustedUnavailable = false;

    if (useDebuggerAPI) {
      cdpAttempted = true;
      try {
        const response = await chrome.runtime.sendMessage({
          action: 'keyboardDebuggerAction',
          method: 'pressKey',
          key: key,
          modifiers: { ctrl: ctrlKey, shift: shiftKey, alt: altKey, meta: metaKey }
        });

        if (response.success) {
          return { success: true, key, method: 'debuggerAPI', target: selector || 'activeElement', result: response.result };
        } else {
          if (response.result?.keyDownDispatched || response.result?.mayHaveExecuted) {
            return {
              success: false,
              outcome: 'unknown',
              mayHaveExecuted: true,
              key,
              error: 'The key may have reached the page. Inspect its effect before retrying.'
            };
          }
          if (response?.code === 'TAB_NOT_FOREGROUND') return { ...response,
            outcome: 'failed', mayHaveExecuted: false };
          trustedUnavailable = response?.code === 'capability_unavailable'
            || response?.result?.code === 'capability_unavailable';
          cdpError = (response && response.error) || 'debugger API returned failure';
          logger.logRecovery(FSB.sessionId, 'debugger_api_failed', 'dom_events_fallback', 'started', { error: response.error });
        }
      } catch (error) {
        return {
          success: false,
          outcome: 'unknown',
          mayHaveExecuted: true,
          key,
          error: 'The key dispatch lost its response. Inspect the page before retrying.'
        };
      }
    }

    const target = selector
      ? document.querySelector(selector)
      : (_fsbDeepActiveElement() || document.activeElement);
    if (!target) {
      return { success: false, error: 'No target element' };
    }

    target.focus();

    // The default action applies only where the key lands: the target, or a
    // field inside it that took the focus. A selector naming a node that
    // cannot take focus must not delete text in some other field.
    const focused = _fsbDeepActiveElement();
    let focusInTarget = false;
    for (let node = focused; node && !focusInTarget; node = _fsbComposedParent(node)) {
      focusInTarget = node === target;
    }

    // Legacy keyCode/which ride along for handlers that still read them.
    const keyInit = { key, code: key, ctrlKey, shiftKey, altKey, metaKey, bubbles: true, cancelable: true, composed: true };
    const keyEvent = _fsbKeyEvent('keydown', keyInit);
    target.dispatchEvent(keyEvent);

    // Untrusted key events do nothing by themselves, so Backspace, Delete and
    // Tab are carried out here when the page left them alone. Enter only where
    // the browser has no trusted keys at all, and without Shift.
    let defaultAction = null;
    if (focusInTarget && !keyEvent.defaultPrevented && !ctrlKey && !metaKey && !altKey) {
      try {
        defaultAction = _fsbKeyDefaultAction(key, focused, { shiftKey, enter: trustedUnavailable && !shiftKey });
      } catch (_e) {
        defaultAction = null;
      }
    }

    // After Tab the keyup belongs to the newly focused element, as with a real press.
    const movedFocus = defaultAction === 'focus-next' || defaultAction === 'focus-previous';
    const upTarget = movedFocus ? (_fsbDeepActiveElement() || target) : target;
    upTarget.dispatchEvent(_fsbKeyEvent('keyup', keyInit));

    // Synthetic KeyboardEvents are untrusted (isTrusted:false) and are a NO-OP inside
    // cross-origin iframes (e.g. the Stripe CVC frame). Surface honest signals so the
    // caller/operator can see a degraded untrusted dispatch instead of an unqualified
    // success. `success:true` is preserved for existing same-origin callers.
    // TODO(260701-2du): reliably detect "focus is inside a cross-origin iframe" from the
    // content script and, in that specific case, return success:false rather than only
    // flagging degraded -- fuller cross-origin-iframe detection is a follow-up.
    const degraded = cdpAttempted && cdpError !== null;
    if (degraded) {
      logger.warn('keyPress fell back to untrusted domEvents dispatch (no-op inside cross-origin iframes)', {
        sessionId: FSB.sessionId, key, cdpError, target: selector || 'activeElement'
      });
    }

    const result = {
      success: true,
      key,
      method: 'domEvents',
      trusted: false,
      defaultAction,
      target: selector || 'activeElement',
      modifiers: { ctrlKey, shiftKey, altKey, metaKey }
    };
    if (degraded) {
      result.degraded = true;
      result.cdpError = cdpError;
    }
    return result;
  },

  // Press a sequence of keys
  pressKeySequence: async (params) => {
    const { keys, modifiers = {}, delay = 50, useDebuggerAPI = true } = params;

    if (!Array.isArray(keys) || keys.length === 0) {
      return { success: false, error: 'Keys array is required' };
    }

    if (useDebuggerAPI) {
      try {
        const response = await chrome.runtime.sendMessage({
          action: 'keyboardDebuggerAction', method: 'pressKeySequence',
          keys: keys, modifiers: modifiers, delay: delay
        });

        if (response.success) {
          return { success: true, action: 'pressKeySequence', keys, modifiers, method: 'debuggerAPI', result: response.result };
        } else {
          if (response?.code === 'TAB_NOT_FOREGROUND') return { ...response,
            outcome: response.mayHaveExecuted ? 'unknown' : 'failed', mayHaveExecuted: !!response.mayHaveExecuted };
          logger.logRecovery(FSB.sessionId, 'debugger_api_key_sequence_failed', 'dom_events_fallback', 'started', { error: response.error });
        }
      } catch (error) {
        logger.logRecovery(FSB.sessionId, 'debugger_api_key_sequence_unavailable', 'dom_events_fallback', 'started', { error: error.message });
      }
    }

    const results = [];
    try {
      for (const key of keys) {
        const result = await tools.keyPress({
          key,
          ctrlKey: modifiers.ctrl || modifiers.control,
          shiftKey: modifiers.shift,
          altKey: modifiers.alt,
          metaKey: modifiers.meta || modifiers.cmd,
          useDebuggerAPI: false
        });
        results.push(result);
        if (!result.success) {
          return { success: false, error: `Failed at key: ${key}`, completedKeys: results.length - 1, results };
        }
        if (delay > 0 && keys.indexOf(key) < keys.length - 1) {
          await new Promise(resolve => setTimeout(resolve, delay));
        }
      }
      return { success: true, action: 'pressKeySequence', keys, modifiers, method: 'domEvents', results };
    } catch (error) {
      return { success: false, error: error.message || 'Key sequence failed', keys, modifiers, results };
    }
  },

  // Type text using real keyboard events
  typeWithKeys: async (params) => {
    const { text, delay = 30, useDebuggerAPI = true, clearFirst = true } = params;

    if (!text || typeof text !== 'string') {
      return { success: false, error: 'Text parameter is required' };
    }

    if (useDebuggerAPI) {
      try {
        if (clearFirst) {
          try {
            await chrome.runtime.sendMessage({ action: 'keyboardDebuggerAction', method: 'pressKey', key: 'a', modifiers: { ctrl: true } });
            await new Promise(resolve => setTimeout(resolve, 30));
            await chrome.runtime.sendMessage({ action: 'keyboardDebuggerAction', method: 'pressKey', key: 'Backspace', modifiers: {} });
            await new Promise(resolve => setTimeout(resolve, 30));
          } catch (clearErr) { /* Non-fatal */ }
        }

        const response = await chrome.runtime.sendMessage({
          action: 'keyboardDebuggerAction', method: 'typeText', text: text, delay: delay
        });

        if (response.success) {
          return { success: true, action: 'typeWithKeys', text, method: 'debuggerAPI', characterCount: text.length, result: response.result };
        } else {
          if (response?.code === 'TAB_NOT_FOREGROUND') return { ...response,
            outcome: response.mayHaveExecuted ? 'unknown' : 'failed', mayHaveExecuted: !!response.mayHaveExecuted };
          logger.logRecovery(FSB.sessionId, 'debugger_api_text_failed', 'return_error', 'failed', { error: response.error });
          return { success: false, error: response.error || 'Keyboard debugger API failed', completedChars: response.result?.completedChars || 0, method: 'debugger-failed', text, action: 'typeWithKeys' };
        }
      } catch (error) {
        logger.logRecovery(FSB.sessionId, 'debugger_api_text_unavailable', 'return_error', 'failed', { error: error.message });
        return { success: false, error: error.message || 'Debugger API unavailable', method: 'debugger-exception', text, action: 'typeWithKeys' };
      }
    }

    // Fallback to DOM events
    const results = [];
    try {
      if (clearFirst) {
        const activeEl = document.activeElement;
        if (activeEl) {
          if (activeEl.tagName === 'INPUT' || activeEl.tagName === 'TEXTAREA') {
            activeEl.value = '';
            activeEl.dispatchEvent(new Event('input', { bubbles: true }));
          } else if (activeEl.contentEditable === 'true') {
            document.execCommand('selectAll', false, null);
            document.execCommand('delete', false, null);
          }
        }
      }

      for (const char of text) {
        let key = char;
        let modifiers = {};

        if (char >= 'A' && char <= 'Z') {
          key = char.toLowerCase();
          modifiers.shift = true;
        }

        const shiftChars = {
          '!': '1', '@': '2', '#': '3', '$': '4', '%': '5',
          '^': '6', '&': '7', '*': '8', '(': '9', ')': '0',
          '_': '-', '+': '=', '{': '[', '}': ']', '|': '\\',
          ':': ';', '"': "'", '<': ',', '>': '.', '?': '/'
        };

        if (shiftChars[char]) {
          key = shiftChars[char];
          modifiers.shift = true;
        }

        const result = await tools.keyPress({ key, shiftKey: modifiers.shift, useDebuggerAPI: false });
        results.push({ char, key, modifiers, result });

        if (!result.success) {
          return { success: false, error: `Failed at character: ${char}`, completedChars: results.length - 1, results };
        }

        if (delay > 0 && text.indexOf(char) < text.length - 1) {
          await new Promise(resolve => setTimeout(resolve, delay));
        }
      }

      return { success: true, action: 'typeWithKeys', text, method: 'domEvents', characterCount: text.length, results };
    } catch (error) {
      return { success: false, error: error.message || 'Text typing failed', text, results };
    }
  },

  // Send special keys
  sendSpecialKey: async (params) => {
    const { specialKey, useDebuggerAPI = true } = params;

    if (!specialKey || typeof specialKey !== 'string') {
      return { success: false, error: 'SpecialKey parameter is required' };
    }

    if (useDebuggerAPI) {
      try {
        const response = await chrome.runtime.sendMessage({
          action: 'keyboardDebuggerAction', method: 'sendSpecialKey', specialKey: specialKey
        });
        if (response.success) {
          return { success: true, action: 'sendSpecialKey', specialKey, method: 'debuggerAPI', result: response.result };
        } else {
          if (response?.code === 'TAB_NOT_FOREGROUND') return { ...response,
            outcome: response.mayHaveExecuted ? 'unknown' : 'failed', mayHaveExecuted: !!response.mayHaveExecuted };
          logger.logRecovery(FSB.sessionId, 'debugger_api_special_key_failed', 'dom_events_fallback', 'started', { error: response.error });
        }
      } catch (error) {
        logger.logRecovery(FSB.sessionId, 'debugger_api_special_key_unavailable', 'dom_events_fallback', 'started', { error: error.message });
      }
    }

    try {
      const parts = specialKey.split('+').map(part => part.trim());
      const modifiers = {};
      let targetKey = parts[parts.length - 1];

      for (let i = 0; i < parts.length - 1; i++) {
        const modifier = parts[i].toLowerCase();
        if (modifier === 'ctrl' || modifier === 'control') modifiers.ctrlKey = true;
        else if (modifier === 'alt') modifiers.altKey = true;
        else if (modifier === 'shift') modifiers.shiftKey = true;
        else if (modifier === 'meta' || modifier === 'cmd' || modifier === 'command') modifiers.metaKey = true;
      }

      const result = await tools.keyPress({ key: targetKey, ...modifiers, useDebuggerAPI: false });
      return { success: result.success, action: 'sendSpecialKey', specialKey, method: 'domEvents', parsedKey: targetKey, parsedModifiers: modifiers, result };
    } catch (error) {
      return { success: false, error: error.message || 'Special key send failed', specialKey };
    }
  },

  // Select text in element
  selectText: (params) => {
    const element = FSB.querySelectorWithShadow(params.selector);
    if (element) {
      if (element.select) {
        element.select();
      } else if (window.getSelection) {
        const selection = window.getSelection();
        const range = document.createRange();
        range.selectNodeContents(element);
        selection.removeAllRanges();
        selection.addRange(range);
      }
      return { success: true, selected: params.selector };
    }
    return { success: false, error: 'Element not found' };
  },

  // Select a specific text range within an element by character offsets
  selectTextRange: (params) => {
    const { selector, startOffset, endOffset } = params;
    const element = FSB.querySelectorWithShadow(selector);
    if (!element) {
      return { success: false, error: 'Element not found', selector };
    }

    // Walk text nodes to find the node and offset for a given character position
    function findTextPosition(root, charOffset) {
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, null);
      let currentOffset = 0;
      let node;
      while ((node = walker.nextNode())) {
        const nodeLen = node.textContent.length;
        if (currentOffset + nodeLen >= charOffset) {
          return { node, offset: charOffset - currentOffset };
        }
        currentOffset += nodeLen;
      }
      // If charOffset exceeds total text length, clamp to end of last text node
      const allText = root.textContent || '';
      const lastNode = walker.currentNode || root;
      return { node: lastNode, offset: lastNode.textContent ? lastNode.textContent.length : 0 };
    }

    try {
      const totalText = element.textContent || '';
      const clampedStart = Math.max(0, Math.min(startOffset, totalText.length));
      const clampedEnd = Math.max(clampedStart, Math.min(endOffset, totalText.length));

      const startPos = findTextPosition(element, clampedStart);
      const endPos = findTextPosition(element, clampedEnd);

      const range = document.createRange();
      range.setStart(startPos.node, startPos.offset);
      range.setEnd(endPos.node, endPos.offset);

      const selection = window.getSelection();
      selection.removeAllRanges();
      selection.addRange(range);

      const selectedText = selection.toString();
      // The element's whole text, as its nodes hold it and as it is drawn,
      // is for the service worker alone: it hides the selection when that
      // text shows a value FSB filled, and drops this field
      // (vault/secret-registry.js scrubSelection).
      const shownText = typeof element.innerText === 'string' ? element.innerText : '';
      return {
        success: true,
        selectedText,
        startOffset: clampedStart,
        endOffset: clampedEnd,
        totalLength: totalText.length,
        selector,
        containerText: shownText && shownText !== totalText ? [totalText, shownText] : [totalText]
      };
    } catch (error) {
      return { success: false, error: error.message || 'Text range selection failed', selector };
    }
  },

  // Focus on element with auto-wait
  focus: async (params) => {
    const startTime = Date.now();
    let element = FSB.querySelectorWithShadow(params.selector);
    if (!element) {
      actionRecorder.record(null, 'focus', params, { selectorTried: params.selector, elementFound: false, success: false, error: 'Element not found', diagnostic: generateDiagnostic('elementNotFound', { selector: params.selector }), duration: Date.now() - startTime });
      return { success: false, error: 'Element not found', selector: params.selector };
    }

    const readiness = await FSB.smartEnsureReady(element, 'focus');
    if (!readiness.ready) {
      // Obscured fallback: programmatic focus bypasses canvas overlays
      const isObscured = readiness.failureReason && readiness.failureReason.includes('obscured');
      if (isObscured && element && typeof element.focus === 'function') {
        try { element.focus(); return { success: true, focused: params.selector, method: 'programmatic_focus_obscured_fallback' }; } catch (e) { /* continue to error */ }
      }
      actionRecorder.record(null, 'focus', params, { selectorTried: params.selector, selectorUsed: params.selector, elementFound: true, elementDetails: captureElementDetails(element), success: false, error: `Element not ready for focus: ${readiness.failureReason}`, diagnostic: generateDiagnostic('notReady', { selector: params.selector, checks: readiness.checks }), duration: Date.now() - startTime });
      return { success: false, error: `Element not ready for focus: ${readiness.failureReason}`, selector: params.selector, checks: readiness.checks };
    }

    if (readiness.scrolled) {
      const refetched = refetchAfterScroll(element, params, () => FSB.querySelectorWithShadow(params.selector));
      element = refetched.element;
      if (!element) {
        actionRecorder.record(null, 'focus', params, { selectorTried: params.selector, elementFound: false, success: false, error: refetched.error, diagnostic: generateDiagnostic('elementNotFound', { selector: params.selector }), duration: Date.now() - startTime });
        return { success: false, error: refetched.error, selector: params.selector };
      }
    }

    element.focus();
    actionRecorder.record(null, 'focus', params, { selectorTried: params.selector, selectorUsed: params.selector, elementFound: true, elementDetails: captureElementDetails(element), success: true, hadEffect: true, duration: Date.now() - startTime });
    return { success: true, focused: params.selector, scrolled: readiness.scrolled };
  },

  // Blur (unfocus) element
  blur: (params) => {
    const startTime = Date.now();
    const element = FSB.querySelectorWithShadow(params.selector);
    if (element) {
      element.blur();
      actionRecorder.record(null, 'blur', params, { selectorTried: params.selector, selectorUsed: params.selector, elementFound: true, elementDetails: captureElementDetails(element), success: true, hadEffect: true, duration: Date.now() - startTime });
      return { success: true, blurred: params.selector };
    }
    actionRecorder.record(null, 'blur', params, { selectorTried: params.selector, elementFound: false, success: false, error: 'Element not found', diagnostic: generateDiagnostic('elementNotFound', { selector: params.selector }), duration: Date.now() - startTime });
    return { success: false, error: 'Element not found' };
  },

  // Hover over element
  hover: async (params) => {
    const startTime = Date.now();
    let element = FSB.querySelectorWithShadow(params.selector);
    if (!element) {
      actionRecorder.record(null, 'hover', params, { selectorTried: params.selector, elementFound: false, success: false, error: 'Element not found', diagnostic: generateDiagnostic('elementNotFound', { selector: params.selector }), duration: Date.now() - startTime });
      return { success: false, error: 'Element not found', selector: params.selector };
    }

    const readiness = await FSB.smartEnsureReady(element, 'hover');
    if (!readiness.ready) {
      // Obscured fallback: dispatch hover events programmatically past canvas overlays
      const isObscured = readiness.failureReason && readiness.failureReason.includes('obscured');
      if (isObscured && element) {
        try {
          const rect = element.getBoundingClientRect();
          element.dispatchEvent(new MouseEvent('mouseenter', { bubbles: true, clientX: rect.left + rect.width / 2, clientY: rect.top + rect.height / 2 }));
          element.dispatchEvent(new MouseEvent('mouseover', { bubbles: true, clientX: rect.left + rect.width / 2, clientY: rect.top + rect.height / 2 }));
          return { success: true, hovered: params.selector, method: 'programmatic_hover_obscured_fallback' };
        } catch (e) { /* continue to error */ }
      }
      actionRecorder.record(null, 'hover', params, { selectorTried: params.selector, selectorUsed: params.selector, elementFound: true, elementDetails: captureElementDetails(element), success: false, error: `Element not ready for hover: ${readiness.failureReason}`, diagnostic: generateDiagnostic('notReady', { selector: params.selector, checks: readiness.checks }), duration: Date.now() - startTime });
      return { success: false, error: `Element not ready for hover: ${readiness.failureReason}`, selector: params.selector, checks: readiness.checks };
    }

    if (readiness.scrolled) {
      const refetched = refetchAfterScroll(element, params, () => FSB.querySelectorWithShadow(params.selector));
      element = refetched.element;
      if (!element) {
        actionRecorder.record(null, 'hover', params, { selectorTried: params.selector, elementFound: false, success: false, error: refetched.error, diagnostic: generateDiagnostic('elementNotFound', { selector: params.selector }), duration: Date.now() - startTime });
        return { success: false, error: refetched.error, selector: params.selector };
      }
    }

    const rect = element.getBoundingClientRect();
    const x = rect.left + rect.width / 2;
    const y = rect.top + rect.height / 2;
    // CSS :hover follows only real pointer input, so the pointer moves onto the
    // element through the debugger. Its coordinates belong to the top frame's
    // viewport, so inside a frame, or when native input is unavailable, the
    // element gets mouse events instead.
    let method = 'synthetic_events';
    let nativeUnavailable = 'the element is inside a frame';
    if (window === window.top) {
      try {
        const moved = await chrome.runtime.sendMessage({ action: 'cdpMouseMove', x, y });
        if (moved && moved.success) {
          method = 'native_pointer';
          FSB.hoverParkedOn = element;
        } else {
          nativeUnavailable = (moved && moved.error) || 'no response from the background';
        }
      } catch (error) {
        nativeUnavailable = error.message;
      }
    }
    if (method === 'synthetic_events') {
      element.dispatchEvent(new MouseEvent('mouseover', { bubbles: true, cancelable: true, view: window, clientX: x, clientY: y }));
      element.dispatchEvent(new MouseEvent('mouseenter', { bubbles: true, cancelable: true, view: window, clientX: x, clientY: y }));
    }
    const hoverApplied = element.matches(':hover');

    actionRecorder.record(null, 'hover', params, { selectorTried: params.selector, selectorUsed: params.selector, elementFound: true, elementDetails: captureElementDetails(element), success: true, hadEffect: true, effectDetails: { method, hoverApplied }, duration: Date.now() - startTime });
    const result = { success: true, hovering: params.selector, scrolled: readiness.scrolled, method };
    if (!hoverApplied) {
      result.warning = method === 'native_pointer'
        ? 'The pointer is on the element, but the page reports no :hover state for it. Another element may be on top of it.'
        : `Hover was simulated with mouse events because native input was unavailable (${nativeUnavailable}), so CSS :hover styles, such as menus that open on hover, do not apply.`;
    }
    return result;
  },

  // Select dropdown option with verification
  selectOption: async (params) => {
    const startTime = Date.now();
    const selectors = params.selectors || [params.selector];
    let lastAttemptError = null;

    for (let selectorIndex = 0; selectorIndex < selectors.length; selectorIndex++) {
      const currentSelector = selectors[selectorIndex];
      try {
        let element = FSB.querySelectorWithShadow(currentSelector);
        if (!element || element.tagName !== 'SELECT') { lastAttemptError = `Select element not found with selector: ${currentSelector}`; continue; }

        const readiness = await FSB.smartEnsureReady(element, 'selectOption');
        if (!readiness.ready) { lastAttemptError = `Element not ready: ${readiness.failureReason}`; continue; }
        if (readiness.scrolled) {
          const refetched = refetchAfterScroll(element, params, () => FSB.querySelectorWithShadow(currentSelector));
          element = refetched.element;
          if (!element) { lastAttemptError = refetched.error; continue; }
          if (element.tagName !== 'SELECT') { lastAttemptError = `Select element not found with selector: ${currentSelector}`; continue; }
        }

        // The option is found before the select is touched: setting a value it
        // does not have leaves a select with nothing selected.
        const { option, index, asked } = findSelectOption(element, params);
        if (!option) { lastAttemptError = `No option matches ${asked}. ${listSelectOptions(element)}`; continue; }
        const wanted = { value: option.value, text: String(option.text ?? '').trim() };
        const shows = (select) => {
          const chosen = select.options ? select.options[select.selectedIndex] : null;
          return !!chosen && chosen.value === wanted.value && String(chosen.text ?? '').trim() === wanted.text;
        };
        const answer = { selected: params.value ?? params.index ?? params.text, option: wanted, selector: currentSelector, selectorIndex, usedFallback: selectorIndex > 0 };
        // Choosing the option a dropdown already shows changes nothing, and
        // fires nothing, for a person too.
        if (element.selectedIndex === index) {
          return { success: true, ...answer, alreadyInState: true, message: `"${wanted.text}" was already selected.` };
        }

        const preState = captureActionState(element, 'selectOption');
        element.selectedIndex = index;
        element.dispatchEvent(new Event('change', { bubbles: true }));
        // A select that shows the asked-for option answers on that
        // (waitForPageStability, settle); a list the change reloads shows in
        // the next read.
        await waitForPageStability({ maxWait: 1000, stableTime: 200, settle: shows(element) ? 'confirmed' : 'action' });

        let verification;
        let current;
        let refused;
        // A page that keeps the choice itself may take it back at first and
        // show it once it has gone through, so a refusal is judged again
        // within the window (adaptive waits, fsbAwaitLateEffect).
        do {
          const postState = captureActionState(element, 'selectOption');
          verification = verifyActionEffect(preState, postState, 'selectOption');
          // A page that draws the dropdown anew has the one that counts now.
          current = element;
          if (element.isConnected === false) {
            const redrawn = FSB.querySelectorWithShadow(currentSelector);
            if (redrawn && redrawn.tagName === 'SELECT') current = redrawn;
          }
          // A menu that opens a page may go back to its first entry as it does.
          refused = !shows(current) && !verification.changes?.navigationStarted;
        } while (refused && await fsbAwaitLateEffect());
        if (refused) {
          const chosen = current.options ? current.options[current.selectedIndex] : null;
          const error = `"${wanted.text}" was selected, but the page changed the dropdown: it now shows ${chosen ? `"${String(chosen.text ?? '').trim()}"` : 'no option'}.`;
          actionRecorder.record(null, 'selectOption', params, { selectorTried: selectors[0], selectorUsed: currentSelector, elementFound: true, elementDetails: captureElementDetails(element), success: false, outcome: 'unknown', mayHaveExecuted: true, error, verification, duration: Date.now() - startTime });
          return { ...buildFailureReport('selectOption', currentSelector, current, error), outcome: 'unknown', mayHaveExecuted: true };
        }

        actionRecorder.record(null, 'selectOption', params, { selectorTried: selectors[0], selectorUsed: currentSelector, elementFound: true, elementDetails: captureElementDetails(element), success: true, hadEffect: true, verification: verification, duration: Date.now() - startTime });
        return { success: true, ...answer, hadEffect: true, verification: { verified: true, reason: verification.verified ? verification.reason : 'The dropdown shows the option.', changes: verification.changes } };
      } catch (error) { lastAttemptError = error.message; }
    }

    actionRecorder.record(null, 'selectOption', params, { selectorTried: selectors[0], selectorUsed: null, elementFound: false, success: false, error: lastAttemptError || 'Selection had no effect with any available selector', diagnostic: generateDiagnostic('noEffect', { selector: selectors[0] }), duration: Date.now() - startTime });
    return buildFailureReport('selectOption', selectors[0], null, lastAttemptError || 'Selection had no effect with any available selector');
  },

  // Check/uncheck checkbox or radio with verification
  toggleCheckbox: async (params) => {
    const startTime = Date.now();
    const selectors = params.selectors || [params.selector];
    let lastAttemptError = null;
    let lastVerification = null;

    for (let selectorIndex = 0; selectorIndex < selectors.length; selectorIndex++) {
      const currentSelector = selectors[selectorIndex];
      try {
        let element = FSB.querySelectorWithShadow(currentSelector);
        if (!element || (element.type !== 'checkbox' && element.type !== 'radio')) { lastAttemptError = `Checkbox/radio element not found with selector: ${currentSelector}`; continue; }

        // Binary state pre-check: skip if already in target state
        if (params.checked !== undefined) {
          const targetIntent = params.checked ? 'check' : 'uncheck';
          const stateCheck = checkBinaryState(element, targetIntent);
          if (!stateCheck.shouldAct) {
            return {
              success: true,
              action: 'toggleCheckbox',
              alreadyInState: true,
              checked: element.checked,
              message: `Already ${targetIntent}ed (${stateCheck.attribute}=${stateCheck.currentState})`,
              selector: currentSelector
            };
          }
        }

        const readiness = await FSB.smartEnsureReady(element, 'toggleCheckbox');
        if (!readiness.ready) { lastAttemptError = `Element not ready: ${readiness.failureReason}`; continue; }
        if (readiness.scrolled) {
          const refetched = refetchAfterScroll(element, params, () => FSB.querySelectorWithShadow(currentSelector));
          element = refetched.element;
          if (!element) { lastAttemptError = refetched.error; continue; }
          if (element.type !== 'checkbox' && element.type !== 'radio') { lastAttemptError = `Checkbox/radio element not found with selector: ${currentSelector}`; continue; }
        }

        const preState = captureActionState(element, 'toggleCheckbox');
        if (params.checked !== undefined) { element.checked = params.checked; } else { element.checked = !element.checked; }
        const checkedAs = element.checked;
        element.dispatchEvent(new Event('change', { bubbles: true }));
        // A box that keeps the state it was given answers on that
        // (waitForPageStability, settle).
        await waitForPageStability({ maxWait: 1000, stableTime: 200, settle: element.checked === checkedAs ? 'confirmed' : 'action' });

        let verification;
        // As for a dropdown: the page may take the state back at first.
        do {
          const postState = captureActionState(element, 'toggleCheckbox');
          verification = verifyActionEffect(preState, postState, 'toggleCheckbox');
        } while (!verification.verified && await fsbAwaitLateEffect());
        lastVerification = verification;
        if (!verification.verified) { lastAttemptError = `Toggle had no verified effect: ${verification.reason}`; continue; }

        actionRecorder.record(null, 'toggleCheckbox', params, { selectorTried: selectors[0], selectorUsed: currentSelector, elementFound: true, elementDetails: captureElementDetails(element), success: true, hadEffect: true, verification: verification, duration: Date.now() - startTime });
        return { success: true, checked: element.checked, selector: currentSelector, selectorIndex, usedFallback: selectorIndex > 0, hadEffect: true, verification: { verified: verification.verified, reason: verification.reason, changes: verification.changes } };
      } catch (error) { lastAttemptError = error.message; }
    }

    actionRecorder.record(null, 'toggleCheckbox', params, { selectorTried: selectors[0], selectorUsed: null, elementFound: false, success: false, error: lastAttemptError || 'Toggle had no effect with any available selector', diagnostic: generateDiagnostic('noEffect', { selector: selectors[0] }), duration: Date.now() - startTime });
    return buildFailureReport('toggleCheckbox', selectors[0], null, lastAttemptError || 'Toggle had no effect with any available selector');
  },

  refresh: () => { window.location.reload(); return { success: true, action: 'page refresh initiated' }; },
  goBack: () => { window.history.back(); return { success: true, action: 'navigated back' }; },
  goForward: () => { window.history.forward(); return { success: true, action: 'navigated forward' }; },

  getText: (params) => {
    const element = FSB.querySelectorWithShadow(params.selector);
    if (element) {
      const fieldValue = typeof FSB.readableValue === 'function' ? FSB.readableValue(element) : element.value;
      const textValue = element.innerText || element.textContent || fieldValue || '';
      return { success: true, text: textValue, value: textValue };
    }
    return { success: false, error: 'Element not found' };
  },

  readPage: (params) => {
    try {
      const fullMode = params.full === true;
      const selectorArg = params.selector || null;
      const root = selectorArg ? document.querySelector(selectorArg) : document.body;

      if (selectorArg && !root) {
        return { success: false, error: 'Selector not found: ' + selectorArg };
      }

      // Everything unless the caller asks for the main content. The MCP tool
      // has the opposite default (content/messaging.js, 'readPage').
      const text = FSB.extractPageText(root || document.body, {
        viewportOnly: !fullMode,
        format: 'markdown-lite',
        scope: params.scope === 'main' && !selectorArg ? 'main' : 'all'
      });

      if (!text || text.trim().length === 0) {
        return { success: true, text: '[No readable text content on page]', charCount: 0 };
      }
      return { success: true, text, charCount: text.length };
    } catch (err) {
      return { success: false, error: 'readPage failed: ' + err.message };
    }
  },

  getEditorContent: (params) => {
    const viewLines = document.querySelector('.view-lines');
    if (viewLines) { const lines = viewLines.querySelectorAll('.view-line'); const content = Array.from(lines).map(line => line.textContent).join('\n'); return { success: true, content, method: 'monacoViewLines', lineCount: lines.length }; }
    const editorSelector = params?.selector || '[role="textbox"]';
    const editor = document.querySelector(editorSelector);
    if (editor) { const content = editor.innerText || editor.textContent || ''; return { success: true, content, method: 'contenteditable', lineCount: content.split('\n').length }; }
    const cmContent = document.querySelector('.cm-content');
    if (cmContent) { const content = cmContent.innerText || cmContent.textContent || ''; return { success: true, content, method: 'codeMirror', lineCount: content.split('\n').length }; }
    const aceContent = document.querySelector('.ace_text-layer');
    if (aceContent) { const content = aceContent.innerText || aceContent.textContent || ''; return { success: true, content, method: 'aceEditor', lineCount: content.split('\n').length }; }
    const codeTextarea = document.querySelector('.monaco-editor textarea, .CodeMirror textarea, .ace_editor textarea');
    if (codeTextarea && codeTextarea.value) { return { success: true, content: codeTextarea.value, method: 'editorTextarea', lineCount: codeTextarea.value.split('\n').length }; }
    return { success: false, error: 'No code editor content found on page' };
  },

  getAttribute: (params) => {
    const element = FSB.querySelectorWithShadow(params.selector);
    if (element) {
      let value = element.getAttribute(params.attribute);
      // A page may mirror a secret field's value into its attributes
      // (content/utils.js readableAttribute).
      if (value && typeof FSB.readableAttribute === 'function') {
        value = FSB.readableAttribute(element, params.attribute, value);
      }
      return { success: true, attribute: params.attribute, value };
    }
    return { success: false, error: 'Element not found' };
  },

  setAttribute: (params) => {
    const element = FSB.querySelectorWithShadow(params.selector);
    if (element) {
      // The service worker refuses this first on a field holding a value
      // FSB filled from the vault (vault/secret-registry.js
      // attributeWriteRefusal).
      element.setAttribute(params.attribute, params.value);
      return { success: true, attribute: params.attribute, value: params.value };
    }
    return { success: false, error: 'Element not found' };
  },

  clearInput: async (params) => {
    const startTime = Date.now();
    const element = FSB.querySelectorWithShadow(params.selector);
    if (element && (element.tagName === 'INPUT' || element.tagName === 'TEXTAREA')) {
      element.value = '';
      element.dispatchEvent(new Event('input', { bubbles: true }));
      element.dispatchEvent(new Event('change', { bubbles: true }));
      // Only for an MCP action, whose change report would wait here anyway:
      // an emptied field answers on that (waitForPageStability, settle).
      // Other callers never waited here and still do not.
      if (FSB._mcpSettleWindow) {
        await waitForPageStability({ maxWait: 1000, stableTime: 200, settle: element.value === '' ? 'confirmed' : 'action' });
        while (element.value !== '' && await fsbAwaitLateEffect()) { /* the page may empty it a moment later */ }
      }
      actionRecorder.record(null, 'clearInput', params, { selectorTried: params.selector, selectorUsed: params.selector, elementFound: true, elementDetails: captureElementDetails(element), success: true, hadEffect: true, duration: Date.now() - startTime });
      return { success: true, cleared: params.selector };
    }
    actionRecorder.record(null, 'clearInput', params, { selectorTried: params.selector, elementFound: false, success: false, error: 'Input element not found', diagnostic: generateDiagnostic('elementNotFound', { selector: params.selector }), duration: Date.now() - startTime });
    return { success: false, error: 'Input element not found' };
  },

  // Multi-tab management tools
  openNewTab: async (params) => {
    const url = params.url || 'about:blank';
    try { const response = await chrome.runtime.sendMessage({ action: 'openNewTab', url: url, active: params.active !== false }); if (response.success) { return { success: true, tabId: response.tabId, url: url, active: params.active !== false }; } else { return { success: false, error: response.error || 'Failed to open new tab' }; } } catch (error) { return { success: false, error: `Failed to communicate with background script: ${error.message}` }; }
  },

  switchToTab: async (params) => {
    const tabId = params.tabId;
    if (!tabId) { return { success: false, error: 'Tab ID is required' }; }
    try { const response = await chrome.runtime.sendMessage({ action: 'switchToTab', tabId: tabId }); if (response.success) { return { success: true, tabId: tabId, previousTab: response.previousTab }; } else { return { success: false, error: response.error || 'Failed to switch to tab' }; } } catch (error) { return { success: false, error: `Failed to communicate with background script: ${error.message}` }; }
  },

  closeTab: async (params) => {
    const tabId = params.tabId;
    if (!tabId) { return { success: false, error: 'Tab ID is required' }; }
    try { const response = await chrome.runtime.sendMessage({ action: 'closeTab', tabId: tabId }); if (response.success) { return { success: true, tabId: tabId, closed: true }; } else { return { success: false, error: response.error || 'Failed to close tab' }; } } catch (error) { return { success: false, error: `Failed to communicate with background script: ${error.message}` }; }
  },

  listTabs: async (params) => {
    try { const response = await chrome.runtime.sendMessage({ action: 'listTabs', currentWindowOnly: params.currentWindowOnly !== false }); if (response.success) { return { success: true, tabs: response.tabs, currentTab: response.currentTab, totalTabs: response.tabs.length }; } else { return { success: false, error: response.error || 'Failed to list tabs' }; } } catch (error) { return { success: false, error: `Failed to communicate with background script: ${error.message}` }; }
  },

  getCurrentTab: async (params) => {
    try { const response = await chrome.runtime.sendMessage({ action: 'getCurrentTab' }); if (response.success) { return { success: true, tabId: response.tab.id, url: response.tab.url, title: response.tab.title, active: response.tab.active, tab: response.tab }; } else { return { success: false, error: response.error || 'Failed to get current tab info' }; } } catch (error) { return { success: false, error: `Failed to communicate with background script: ${error.message}` }; }
  },

  waitForTabLoad: async (params) => {
    const tabId = params.tabId;
    const timeout = params.timeout || 30000;
    if (!tabId) { return { success: false, error: 'Tab ID is required' }; }
    try { const response = await chrome.runtime.sendMessage({ action: 'waitForTabLoad', tabId: tabId, timeout: timeout }); if (response.success) { return { success: true, tabId: tabId, loaded: true, url: response.url, loadTime: response.loadTime }; } else { return { success: false, error: response.error || 'Tab failed to load within timeout' }; } } catch (error) { return { success: false, error: `Failed to communicate with background script: ${error.message}` }; }
  },

  // Game controls helper
  gameControl: async (params) => {
    const { action } = params;
    const gameKeyMap = { 'start': 'Enter', 'enter': 'Enter', 'up': 'ArrowUp', 'down': 'ArrowDown', 'left': 'ArrowLeft', 'right': 'ArrowRight', 'fire': ' ', 'shoot': ' ', 'jump': ' ', 'thrust': 'ArrowUp', 'hyperspace': 'Shift', 'pause': 'Escape' };
    const key = gameKeyMap[action.toLowerCase()] || action;
    const gameTargets = ['canvas', 'iframe[src*="game"]', 'div[id*="game"]', 'div[class*="game"]', 'body'];
    let targetElement = null;
    for (const selector of gameTargets) { targetElement = document.querySelector(selector); if (targetElement) break; }
    if (targetElement && targetElement !== document.body) { targetElement.focus(); await waitForStability('light'); }
    const result = await tools.keyPress({ key: key, useDebuggerAPI: true });
    return { success: result.success, action: action, key: key, targetElement: targetElement ? targetElement.tagName : 'body', gameControlUsed: true, result: result };
  },

  arrowUp: async (params = {}) => { return await tools.keyPress({ key: 'ArrowUp', useDebuggerAPI: true, ...params }); },
  arrowDown: async (params = {}) => { return await tools.keyPress({ key: 'ArrowDown', useDebuggerAPI: true, ...params }); },
  arrowLeft: async (params = {}) => { return await tools.keyPress({ key: 'ArrowLeft', useDebuggerAPI: true, ...params }); },
  arrowRight: async (params = {}) => { return await tools.keyPress({ key: 'ArrowRight', useDebuggerAPI: true, ...params }); },

  // Fixed Google Sheets signed-in-tab operation surface used by the capability
  // session adapter. It intentionally accepts operation keys, never requests.
  sheetsSession: async (params = {}) => {
    if (!isGoogleSheetsPage()) return sheetsError('GOOGLE_SHEETS_ACTIVE_TAB_REQUIRED', 'active-sheets-tab-required');
    const activeId = sheetsSpreadsheetId();
    if (params.spreadsheetId && params.spreadsheetId !== activeId) {
      return sheetsError('GOOGLE_SHEETS_TARGET_MISMATCH', 'active-spreadsheet-id-mismatch');
    }
    const operation = String(params.operation || '');
    const args = params.args && typeof params.args === 'object' ? params.args : {};
    return sheetsWithUiLock(async () => {
      if (operation === 'getSpreadsheet') return sheetsSpreadsheetMetadata();
      if (operation === 'getValues') return sheetsReadValues(args.range, args.majorDimension);
      if (operation === 'updateValues') return sheetsUpdateValues(args.range, args.values, args.valueInputOption);
      if (operation === 'appendValues') {
        return sheetsAppendValues(args.range, args.values, args.valueInputOption, args.insertDataOption);
      }
      if (operation === 'clearValues') return sheetsClearValues(args.range);
      return sheetsError('RECIPE_DOM_FALLBACK_PENDING', 'unsupported-sheets-ui-operation');
    });
  },

  // =========================================================================
  // GOOGLE SHEETS: fillsheet — mechanical CSV data entry
  // AI generates data, this tool handles the cell-by-cell typing deterministically
  // =========================================================================
  fillsheet: async (params) => {
    const { startCell, data, sheetName } = params;
    if (!data || typeof data !== 'string') {
      return { success: false, error: 'data parameter is required (CSV string)' };
    }
    if (!startCell || typeof startCell !== 'string') {
      return { success: false, error: 'startCell parameter is required (e.g., "A1")' };
    }

    // Verify we're on Google Sheets
    if (!FSB.isCanvasBasedEditor || !FSB.isCanvasBasedEditor()) {
      return { success: false, error: 'fillsheet only works on Google Sheets (canvas-based editor not detected)' };
    }

    // Legacy callers use the same bounded signed-in-tab adapter as typed Sheets calls.
    if (!sheetsUi) return sheetsError('GOOGLE_SHEETS_SESSION_UNAVAILABLE', 'sheets-ui-helper-unavailable');
    return sheetsWithUiLock(async () => {
      const sharedRows = sheetsUi.csvToValues(data);
      if (!sharedRows.length) return { success: false, error: 'No data rows parsed from CSV' };
      await sheetsRenameSpreadsheet(sheetName);
      const sharedResult = await sheetsUpdateValues(startCell, sharedRows, 'RAW');
      if (!sharedResult.success) return { ...sharedResult, action: 'fillsheet' };
      if (sharedRows.length > 1) {
        try {
          const formatted = await sheetsBoldHeaderRow(startCell, sharedRows[0].length);
          if (!formatted.success) {
            console.warn('[fillsheet] Header formatting failed (non-fatal):', formatted.reason || formatted.error);
          }
        } catch (formatError) {
          console.warn('[fillsheet] Header formatting failed (non-fatal):', formatError?.message || formatError);
        }
      }
      return {
        success: true,
        action: 'fillsheet',
        startCell,
        rows: sharedRows.length,
        cols: sharedRows[0].length,
        cellsFilled: sharedResult.updatedCells,
        chunks: sharedResult.chunks,
        transport: sharedResult.transport || 'ui',
        hadEffect: sharedResult.verified === true
      };
    });
  },

  // =========================================================================
  // GOOGLE SHEETS: readsheet — read cell range via Name Box + formula bar
  // Returns CSV of existing data for AI to see what's already in the sheet
  // =========================================================================
  readsheet: async (params) => {
    const { range } = params;
    if (!range || typeof range !== 'string') {
      return { success: false, error: 'range parameter is required (e.g., "A1:C5")' };
    }

    if (!FSB.isCanvasBasedEditor || !FSB.isCanvasBasedEditor()) {
      return { success: false, error: 'readsheet only works on Google Sheets' };
    }

    if (!sheetsUi) return sheetsError('GOOGLE_SHEETS_SESSION_UNAVAILABLE', 'sheets-ui-helper-unavailable');
    return sheetsWithUiLock(async () => {
      const sharedResult = await sheetsReadValues(range, 'ROWS');
      if (!sharedResult.success) return { ...sharedResult, action: 'readsheet' };
      return {
        success: true,
        action: 'readsheet',
        range,
        rows: sharedResult.data.values.length,
        cols: sharedResult.data.values[0]?.length || 0,
        data: sheetsUi.valuesToCsv(sharedResult.data.values),
        transport: 'ui',
        renderSemantics: 'formula-bar',
        hadEffect: false
      };
    });
  },

  // =========================================================================
  // DRAG-AND-DROP: dragdrop — mechanical drag simulation with 3 fallback methods
  // Tries an HTML5 drag, a PointerEvent sequence, then a MouseEvent sequence.
  // The HTML5 drag follows what a browser does: it starts from the nearest draggable
  // element, and a page that refuses the drag or the drop never receives a drop.
  // Returns { success, method } on success or { success: false, error } on failure.
  // A delivered drop with no visible result returns outcome: 'unknown'.
  // =========================================================================
  dragdrop: async (params) => {
    // MCP sends sourceRef/targetRef. Autopilot sends the names in the tool schema.
    const sourceRef = params.sourceRef ?? params.sourceSelector;
    const targetRef = params.targetRef ?? params.targetSelector;
    const { steps: userSteps, holdMs: userHoldMs, stepDelayMs: userStepDelayMs } = params;

    if (!sourceRef || !targetRef) {
      return { success: false, error: 'sourceSelector and targetSelector are required (CSS selectors or element references, e.g., "#card" or "e5")', action: 'dragdrop' };
    }

    // Each end is a snapshot ref, a selector, or an element from an internal caller.
    // A stale ref is refused, because its selector may now match a different element.
    const resolveEnd = (value) => {
      if (typeof value === 'string' && FSB.refMap.resolve(value)?.stale) return null;
      const element = typeof value === 'string'
        ? FSB.resolveRef(value) || FSB.querySelectorWithShadow(value)
        : value;
      return element?.nodeType === Node.ELEMENT_NODE ? element : null;
    };
    const source = resolveEnd(sourceRef);
    const target = resolveEnd(targetRef);

    if (!source) {
      return { success: false, error: `Source element not found: ${sourceRef}`, action: 'dragdrop' };
    }
    if (!target) {
      return { success: false, error: `Target element not found: ${targetRef}`, action: 'dragdrop' };
    }

    const steps = userSteps || 10;
    const holdMs = userHoldMs || 150;
    const stepDelayMs = userStepDelayMs || 20;
    const delay = (ms) => new Promise(resolve => setTimeout(resolve, ms));

    // A drag picks up the nearest draggable element, which may be an ancestor of the
    // one named, even across a shadow boundary. Without one, a browser starts no drag.
    let dragRoot = source;
    while (dragRoot && !dragRoot.draggable) {
      dragRoot = dragRoot.parentElement || dragRoot.getRootNode().host;
    }
    const tracked = dragRoot || source;
    // Links and images drag by default, but libraries usually drive those with pointer
    // events. Only an explicit draggable marks a page built around HTML5 drag.
    const explicitDrag = dragRoot?.getAttribute('draggable') === 'true';

    // Snapshot DOM state for change detection
    function snapshotState() {
      const sourceParent = tracked.parentNode;
      const targetParent = target.parentNode;
      const sourceBox = tracked.getBoundingClientRect();
      const targetBox = target.getBoundingClientRect();
      return {
        sourceParent,
        sourceIndex: sourceParent ? Array.from(sourceParent.children).indexOf(tracked) : -1,
        sourceParentChildCount: sourceParent ? sourceParent.children.length : 0,
        targetParentChildCount: targetParent ? targetParent.children.length : 0,
        targetChildCount: target.children.length,
        sourceInDOM: tracked.isConnected,
        // Between centres, so a page that reflows or scrolls does not change them
        gapX: sourceBox.left + sourceBox.width / 2 - targetBox.left - targetBox.width / 2,
        gapY: sourceBox.top + sourceBox.height / 2 - targetBox.top - targetBox.height / 2
      };
    }

    // Whether node is element or inside it, across shadow roots
    const within = (node, element) => {
      for (let n = node; n; n = n.parentNode || n.host) if (n === element) return true;
      return false;
    };

    function sourceMoved(before, after) {
      // Source moved to another parent, even if no count changed
      if (before.sourceParent !== after.sourceParent) return true;
      // Source index within parent changed
      if (before.sourceIndex !== after.sourceIndex) return true;
      // Source removed from DOM entirely (some drag libs re-render)
      return before.sourceInDOM && !after.sourceInDOM;
    }

    function detectChange(before, after) {
      if (sourceMoved(before, after)) return true;
      // Source moved out of its original parent
      if (before.sourceParentChildCount !== after.sourceParentChildCount) return true;
      // Target parent gained a child
      if (before.targetParentChildCount !== after.targetParentChildCount) return true;
      // Target itself gained a child
      if (before.targetChildCount !== after.targetChildCount) return true;
      // Source reached the target without moving in the DOM, as a free drag does. On
      // an axis it must cross the target or close half the gap, which animations and
      // hover effects do not. A slider or grip may only ever close one axis.
      const approached = (gapBefore, gapAfter) => Math.abs(gapBefore) > 8 &&
        (Math.sign(gapBefore) !== Math.sign(gapAfter) || Math.abs(gapAfter) <= Math.abs(gapBefore) / 2);
      return approached(before.gapX, after.gapX) || approached(before.gapY, after.gapY);
    }

    const sourceRect = source.getBoundingClientRect();
    const targetRect = target.getBoundingClientRect();
    const startX = sourceRect.left + sourceRect.width / 2;
    const startY = sourceRect.top + sourceRect.height / 2;
    const endX = targetRect.left + targetRect.width / 2;
    const endY = targetRect.top + targetRect.height / 2;

    // Repeating a drop the page may already have applied could apply it twice
    const unconfirmedDrop = () => ({
      success: false,
      outcome: 'unknown',
      mayHaveExecuted: true,
      method: 'html5_drag',
      action: 'dragdrop',
      error: 'The page accepted the drop but showed no change. The element may have moved, so inspect the page before retrying.'
    });
    const html5Moved = () => {
      logger.log('info', 'dragdrop succeeded with HTML5 DragEvent', { sessionId: FSB.sessionId, method: 'html5_drag' });
      return { success: true, method: 'html5_drag', action: 'dragdrop', hadEffect: true };
    };
    let dropDelivered = false;

    // -----------------------------------------------------------------------
    // Method 1: HTML5 DragEvent sequence
    // -----------------------------------------------------------------------
    if (dragRoot) {
      try {
        const before = snapshotState();
        const dt = new DataTransfer();
        const dragEvent = (type, x, y) => new DragEvent(type, {
          bubbles: true, cancelable: true, composed: true, dataTransfer: dt, clientX: x, clientY: y
        });
        // A browser fills this in for links and images, and pages read it on drop.
        // An image inside a link carries the link's URL.
        if (dragRoot.matches('a[href], img')) {
          const link = dragRoot.closest('a[href]');
          const url = link?.href || dragRoot.currentSrc || dragRoot.src;
          dt.setData('text/uri-list', url);
          if (link === dragRoot) dt.setData('text/plain', url);
          dt.setData('text/html', dragRoot.outerHTML);
        }

        // A cancelled dragstart ends the drag before it begins
        if (dragRoot.dispatchEvent(dragEvent('dragstart', startX, startY))) {
          await delay(50);
          target.dispatchEvent(dragEvent('dragenter', endX, endY));
          // Pages often decide on dragover from state dragenter set a tick earlier
          await delay(50);
          const dropAllowed = !target.dispatchEvent(dragEvent('dragover', endX, endY));
          await delay(50);

          if (dropAllowed) {
            // Handlers run inside dispatchEvent, so changes read this early came from
            // the drop rather than the page's own timers. Class and style changes are
            // usually hover cleanup, so they prove nothing. A page that swaps or hands
            // over content changes what both ends hold and moves neither. That counts
            // only when neither end holds the other, and only for content, because
            // pages reset aria and data flags on both ends when a drag ends.
            let pageChanged = false;
            const ends = within(tracked, target) || within(target, tracked) ? [] : [tracked, target];
            const changedEnds = new Set();
            const noteChanges = (records) => {
              for (const record of records) {
                const content = record.type !== 'attributes';
                if (content || !['class', 'style'].includes(record.attributeName)) pageChanged = true;
                if (content) for (const end of ends) if (within(record.target, end)) changedEnds.add(end);
              }
            };
            const watcher = new MutationObserver(noteChanges);
            for (const root of new Set([document, source.getRootNode(), target.getRootNode()])) {
              watcher.observe(root, { subtree: true, childList: true, attributes: true, characterData: true });
            }
            target.dispatchEvent(dragEvent('drop', endX, endY));
            dropDelivered = true;
            // React 18 commits a state update made in the handler in a microtask
            await Promise.resolve();
            noteChanges(watcher.takeRecords());
            watcher.disconnect();

            dragRoot.dispatchEvent(dragEvent('dragend', endX, endY));
            await delay(100);

            const after = snapshotState();
            if (detectChange(before, after)) return html5Moved();
            if (explicitDrag && changedEnds.size === 2) return html5Moved();
            if (explicitDrag && pageChanged) {
              logger.log('info', 'dragdrop delivered: page reacted without moving the element', { sessionId: FSB.sessionId, method: 'html5_drag' });
              return {
                success: true,
                method: 'html5_drag',
                action: 'dragdrop',
                hadEffect: true,
                warning: 'The page reacted to the drop, but the element did not move. Check that the page shows the result you expected.'
              };
            }
            if (explicitDrag) {
              logger.log('warn', 'dragdrop outcome unknown: drop delivered with no visible change', { sessionId: FSB.sessionId, method: 'html5_drag' });
              return unconfirmedDrop();
            }
          } else {
            // A browser sends no drop to a target that refused it, but a page can
            // still commit the move, for example in dragend. Only the source counts
            // here, because a refusal message changes the page around it too.
            target.dispatchEvent(dragEvent('dragleave', endX, endY));
            dragRoot.dispatchEvent(dragEvent('dragend', endX, endY));
            await delay(100);
            if (sourceMoved(before, snapshotState())) return html5Moved();
          }
        }
      } catch (e) {
        // Method 1 failed, continue to Method 2
      }
    }

    // -----------------------------------------------------------------------
    // Method 2: PointerEvent sequence (works for react-beautiful-dnd and similar)
    // -----------------------------------------------------------------------
    try {
      const before = snapshotState();

      source.dispatchEvent(new PointerEvent('pointerdown', {
        bubbles: true, cancelable: true, composed: true, clientX: startX, clientY: startY, pointerId: 1, isPrimary: true,
        button: 0, buttons: 1, pointerType: 'mouse'
      }));
      await delay(holdMs);

      for (let i = 1; i <= steps; i++) {
        const t = i / steps;
        const x = startX + (endX - startX) * t;
        const y = startY + (endY - startY) * t;
        document.dispatchEvent(new PointerEvent('pointermove', {
          bubbles: true, cancelable: true, composed: true, clientX: x, clientY: y, pointerId: 1, isPrimary: true,
          button: 0, buttons: 1, pointerType: 'mouse'
        }));
        await delay(stepDelayMs);
      }

      document.dispatchEvent(new PointerEvent('pointerup', {
        bubbles: true, cancelable: true, composed: true, clientX: endX, clientY: endY, pointerId: 1, isPrimary: true,
        button: 0, buttons: 0, pointerType: 'mouse'
      }));
      await delay(200);

      const after = snapshotState();
      if (detectChange(before, after)) {
        logger.log('info', 'dragdrop succeeded with PointerEvent sequence', { sessionId: FSB.sessionId, method: 'pointer_events' });
        return { success: true, method: 'pointer_events', action: 'dragdrop', hadEffect: true };
      }
    } catch (e) {
      // Method 2 failed, continue to Method 3
    }

    // -----------------------------------------------------------------------
    // Method 3: MouseEvent sequence (fallback for basic drag implementations)
    // -----------------------------------------------------------------------
    try {
      const before = snapshotState();

      source.dispatchEvent(new MouseEvent('mousedown', {
        bubbles: true, cancelable: true, composed: true, clientX: startX, clientY: startY,
        button: 0, buttons: 1, view: window
      }));
      await delay(holdMs);

      for (let i = 1; i <= steps; i++) {
        const t = i / steps;
        const x = startX + (endX - startX) * t;
        const y = startY + (endY - startY) * t;
        document.dispatchEvent(new MouseEvent('mousemove', {
          bubbles: true, cancelable: true, composed: true, clientX: x, clientY: y,
          button: 0, buttons: 1, view: window
        }));
        await delay(stepDelayMs);
      }

      document.dispatchEvent(new MouseEvent('mouseup', {
        bubbles: true, cancelable: true, composed: true, clientX: endX, clientY: endY,
        button: 0, buttons: 0, view: window
      }));
      await delay(200);

      const after = snapshotState();
      if (detectChange(before, after)) {
        logger.log('info', 'dragdrop succeeded with MouseEvent sequence', { sessionId: FSB.sessionId, method: 'mouse_events' });
        return { success: true, method: 'mouse_events', action: 'dragdrop', hadEffect: true };
      }
    } catch (e) {
      // Method 3 failed
    }

    // All methods exhausted
    logger.log('warn', 'dragdrop: all three methods failed', { sessionId: FSB.sessionId, sourceRef, targetRef });
    if (dropDelivered) return unconfirmedDrop();
    return { success: false, error: 'All drag methods failed - use keyboard move alternative', action: 'dragdrop', hadEffect: false };
  }
};

  // =========================================================================
  // DROP FILE: dropfile -- simulate file drop onto a dropzone element
  // Creates a synthetic File in a DataTransfer object and dispatches
  // dragenter, dragover, drop events on the target element.
  // Works with Dropzone.js, react-dropzone, native HTML5 drop handlers.
  // =========================================================================
  tools.dropfile = async (params) => {
    const { selector, fileName, fileContent, mimeType } = params;

    if (!selector) {
      return { success: false, error: 'selector is required (CSS selector for the dropzone element)', action: 'dropfile' };
    }

    const name = fileName || 'test-upload.txt';
    const content = fileContent || 'FSB automated file upload test content.';
    const type = mimeType || 'text/plain';

    // Resolve element
    const element = FSB.querySelectorWithShadow(selector);
    if (!element) {
      return buildFailureReport('dropfile', selector, null, 'Dropzone element not found');
    }

    try {
      // Create a real File object
      const file = new File([content], name, { type, lastModified: Date.now() });

      // Create DataTransfer with the file
      const dataTransfer = new DataTransfer();
      dataTransfer.items.add(file);

      // Dispatch the full drag-and-drop event sequence on the target
      // 1. dragenter -- signals a drag has entered the dropzone
      element.dispatchEvent(new DragEvent('dragenter', {
        bubbles: true,
        cancelable: true,
        dataTransfer
      }));

      // 2. dragover -- must be dispatched and default prevented for drop to work
      const dragOverEvent = new DragEvent('dragover', {
        bubbles: true,
        cancelable: true,
        dataTransfer
      });
      element.dispatchEvent(dragOverEvent);

      // Small delay to let dropzone libraries process dragenter/dragover
      await new Promise(resolve => setTimeout(resolve, 100));
      const preState = FSB._mcpSettleWindow ? captureActionState(element, 'dropfile') : null;

      // 3. drop -- the actual file drop event
      const dropEvent = new DragEvent('drop', {
        bubbles: true,
        cancelable: true,
        dataTransfer
      });
      element.dispatchEvent(dropEvent);

      // 4. dragleave -- cleanup signal
      element.dispatchEvent(new DragEvent('dragleave', {
        bubbles: true,
        cancelable: true,
        dataTransfer
      }));

      // Wait for the dropzone to process the file
      await waitForStability('dropfile', { settle: 'action' });
      await fsbAwaitEffect(preState, element, 'dropfile');

      // Check for success indicators: file name appearing in DOM, progress bar, upload status
      const dropzoneText = element.textContent || element.innerText || '';
      const parentText = element.parentElement ? (element.parentElement.textContent || '') : '';
      const nameWithoutExt = name.replace(/\.[^.]+$/, '');
      const fileNameVisible = dropzoneText.includes(name) || dropzoneText.includes(nameWithoutExt) ||
                              parentText.includes(name) || parentText.includes(nameWithoutExt);

      // Check if a file input was populated as a side effect
      const nearbyInputs = element.querySelectorAll('input[type="file"]');
      const inputPopulated = Array.from(nearbyInputs).some(inp => inp.files && inp.files.length > 0);

      logger.log('info', 'dropfile dispatched DragEvent sequence', {
        sessionId: FSB.sessionId,
        selector,
        fileName: name,
        mimeType: type,
        contentLength: content.length,
        fileNameVisible,
        inputPopulated
      });

      return {
        success: true,
        action: 'dropfile',
        fileName: name,
        mimeType: type,
        contentLength: content.length,
        fileNameVisible,
        inputPopulated,
        note: fileNameVisible ? 'File name detected in dropzone area after drop' :
              inputPopulated ? 'File input populated after drop' :
              'DragEvent sequence dispatched -- verify file acceptance via DOM snapshot'
      };
    } catch (e) {
      logger.log('error', 'dropfile failed', { sessionId: FSB.sessionId, error: e.message, selector });
      return { success: false, error: `dropfile failed: ${e.message}`, action: 'dropfile', selector };
    }
  };

  // =========================================================================
  // NAMESPACE EXPORTS
  // =========================================================================
  FSB.validateCoordinates = validateCoordinates;
  FSB.ensureCoordinatesVisible = ensureCoordinatesVisible;
  // =========================================================================
  // CHECK / UNCHECK: Generic ARIA-based intent commands
  // These enforce a target state (checked or unchecked) without toggling.
  // Uses checkBinaryState() to skip if already in target state.
  // Works with any ARIA-compatible checkbox, toggle, or switch.
  // CLI registration: check and uncheck are auto-discovered from the tools object.
  // =========================================================================
  tools.check = async (params) => {
    const selectors = params.selectors || [params.selector];
    let element = null;
    let selectorUsed = null;

    for (const sel of selectors) {
      element = FSB.querySelectorWithShadow(sel);
      if (element) { selectorUsed = sel; break; }
    }

    if (!element) {
      return buildFailureReport('check', params.selector, null, 'Element not found');
    }

    const stateCheck = checkBinaryState(element, 'check');
    if (!stateCheck.shouldAct) {
      return { success: true, action: 'check', alreadyInState: true, message: 'Already checked', selector: selectorUsed };
    }

    // Capture pre-state for verification
    const preState = captureActionState(element, 'click');

    // Perform the check action
    if (element.type === 'checkbox' || element.type === 'radio') {
      element.checked = true;
      element.dispatchEvent(new Event('change', { bubbles: true }));
    } else {
      element.click();
    }
    await waitForStability('light');

    // Verify it's now checked
    const postCheck = checkBinaryState(element, 'check');
    const postState = captureActionState(element, 'click');
    const verification = verifyActionEffect(preState, postState, 'click');

    return {
      success: !postCheck.shouldAct,
      action: 'check',
      toggled: true,
      verified: !postCheck.shouldAct,
      selector: selectorUsed,
      verification: {
        confidence: verification.confidence,
        whatChanged: verification.whatChanged,
        localChanges: verification.localChanges
      }
    };
  };

  tools.uncheck = async (params) => {
    const selectors = params.selectors || [params.selector];
    let element = null;
    let selectorUsed = null;

    for (const sel of selectors) {
      element = FSB.querySelectorWithShadow(sel);
      if (element) { selectorUsed = sel; break; }
    }

    if (!element) {
      return buildFailureReport('uncheck', params.selector, null, 'Element not found');
    }

    const stateCheck = checkBinaryState(element, 'uncheck');
    if (!stateCheck.shouldAct) {
      return { success: true, action: 'uncheck', alreadyInState: true, message: 'Already unchecked', selector: selectorUsed };
    }

    // Capture pre-state for verification
    const preState = captureActionState(element, 'click');

    // Perform the uncheck action
    if (element.type === 'checkbox') {
      element.checked = false;
      element.dispatchEvent(new Event('change', { bubbles: true }));
    } else {
      element.click();
    }
    await waitForStability('light');

    // Verify it's now unchecked
    const postCheck = checkBinaryState(element, 'uncheck');
    const postState = captureActionState(element, 'click');
    const verification = verifyActionEffect(preState, postState, 'click');

    return {
      success: !postCheck.shouldAct,
      action: 'uncheck',
      toggled: true,
      verified: !postCheck.shouldAct,
      selector: selectorUsed,
      verification: {
        confidence: verification.confidence,
        whatChanged: verification.whatChanged,
        localChanges: verification.localChanges
      }
    };
  };

  // =========================================================================
  // TOGGLECHECK: Notion-aware checkbox toggle
  //
  // Strategy 1: Find the checkbox element inside .notion-to_do-block and .click() it
  // Strategy 2: CDP mouse click at checkbox coordinates (left edge of block)
  // NO Strategy 3 (keyboard Escape→Ctrl+Enter) — it has side effects that uncheck OTHER blocks
  //
  // IMPORTANT: Filters out empty spacer blocks. Notion renders empty .notion-to_do-block
  // elements between real todos. Only blocks with text content are counted.
  // =========================================================================
  tools.togglecheck = async (params) => {
    const { index } = params;
    const idx = (typeof index === 'number' && index >= 1) ? index : 1;

    // Filter out empty spacer blocks — only count blocks with actual text content
    const allBlocks = document.querySelectorAll('.notion-selectable.notion-to_do-block');
    const todoBlocks = Array.from(allBlocks).filter(b => b.textContent?.trim().length > 0);

    if (!todoBlocks.length) {
      return { success: false, error: `No Notion todo blocks with text found (${allBlocks.length} empty blocks skipped)`, action: 'togglecheck' };
    }
    if (idx > todoBlocks.length) {
      return { success: false, error: `Todo index ${idx} out of range (found ${todoBlocks.length} todos, ${allBlocks.length - todoBlocks.length} empty blocks skipped)`, action: 'togglecheck' };
    }

    const block = todoBlocks[idx - 1];
    const text = block.textContent?.trim()?.substring(0, 60) || '(empty)';
    const delay = (ms) => new Promise(r => setTimeout(r, ms));

    console.log(`[FSB togglecheck] Starting toggle for todo ${idx}/${todoBlocks.length}: "${text}" (${allBlocks.length - todoBlocks.length} empty blocks filtered out)`);

    block.scrollIntoView({ block: 'center', behavior: 'instant' });
    await delay(150);

    // Pre-state: check strikethrough on the textbox
    const textEl = block.querySelector('[role="textbox"]') || block;
    const getStrike = () => window.getComputedStyle(textEl).textDecorationLine?.includes('line-through') || false;
    const preStrike = getStrike();

    // IDEMPOTENT: If already checked, skip — don't uncheck
    // The AI may call togglecheck multiple times to "verify". Without this guard,
    // repeated calls create a check→uncheck→check cycle.
    if (preStrike) {
      console.log(`[FSB togglecheck] Todo ${idx} already checked (strikethrough detected), skipping`);
      return {
        success: true,
        action: 'togglecheck',
        todoIndex: idx,
        todoText: text,
        totalTodos: todoBlocks.length,
        skippedEmpty: allBlocks.length - todoBlocks.length,
        alreadyChecked: true,
        wasChecked: true,
        nowChecked: true,
        toggled: false,
        method: 'skipped_already_checked'
      };
    }

    // ---- STRATEGY 1: Find and .click() the checkbox element directly ----
    let method = 'none';

    const candidates = [
      block.querySelector('[role="checkbox"]'),
      block.querySelector('div[contenteditable="false"]'),
      ...Array.from(block.children).filter(c =>
        c.tagName === 'DIV' && c.getAttribute('role') !== 'textbox' && !c.querySelector('[role="textbox"]')
      ),
      block.firstElementChild?.firstElementChild,
    ].filter(Boolean);

    const seen = new Set();
    const uniqueCandidates = candidates.filter(c => { if (seen.has(c)) return false; seen.add(c); return true; });

    for (const candidate of uniqueCandidates) {
      const cRect = candidate.getBoundingClientRect();
      if (cRect.width > 40 || cRect.height > 40) continue;
      if (cRect.width === 0 || cRect.height === 0) continue;

      candidate.click();
      await delay(400);
      if (getStrike() !== preStrike) { method = 'direct_click'; break; }

      const cCenter = { x: cRect.left + cRect.width / 2, y: cRect.top + cRect.height / 2 };
      const mInit = { bubbles: true, cancelable: true, view: window, clientX: cCenter.x, clientY: cCenter.y, button: 0, buttons: 1 };
      candidate.dispatchEvent(new MouseEvent('mousedown', mInit));
      candidate.dispatchEvent(new MouseEvent('mouseup', mInit));
      candidate.dispatchEvent(new MouseEvent('click', mInit));
      await delay(400);
      if (getStrike() !== preStrike) { method = 'dispatch_click'; break; }
    }

    // ---- STRATEGY 2: CDP mouse click at checkbox coordinates ----
    if (method === 'none') {
      const blockRect = block.getBoundingClientRect();
      const cbX = blockRect.left + 14;
      const cbY = blockRect.top + blockRect.height / 2;

      try {
        await chrome.runtime.sendMessage({ action: 'cdpMouseClick', x: cbX, y: cbY });
      } catch (e) {
        const pointEl = FSB.pageElementFromPoint(cbX, cbY);
        if (pointEl) pointEl.click();
      }
      await delay(400);
      if (getStrike() !== preStrike) { method = 'cdp_mouse'; }
    }

    // NO Strategy 3 — keyboard shortcuts (Escape→Ctrl+Enter) have side effects
    // that uncheck previously-toggled blocks. If Strategy 1+2 fail, report failure.

    const postStrike = getStrike();
    const toggled = preStrike !== postStrike;

    console.log(`[FSB togglecheck] FINAL: method=${method}, pre=${preStrike}, post=${postStrike}, toggled=${toggled}, text="${text}"`);

    return {
      success: toggled,
      action: 'togglecheck',
      todoIndex: idx,
      todoText: text,
      totalTodos: todoBlocks.length,
      skippedEmpty: allBlocks.length - todoBlocks.length,
      wasChecked: preStrike,
      nowChecked: postStrike,
      toggled,
      method
    };
  };

  /**
   * A native hover leaves the pointer on the element it hovered, as a user's
   * would, so a menu that opens on hover stays open for a click inside it. When
   * such a menu covers the target of a later action, readiness calls this to
   * move the pointer to a corner of the viewport outside the hovered element.
   * @returns {Promise<boolean>} Whether the pointer moved
   */
  async function releaseParkedPointer() {
    const parked = FSB.hoverParkedOn;
    if (!parked) return false;
    FSB.hoverParkedOn = null;
    const width = window.innerWidth;
    const height = window.innerHeight;
    const corners = [[2, height - 2], [2, 2], [width - 2, height - 2], [width - 2, 2]];
    const resting = corners.find(([x, y]) => {
      const hit = FSB.pageElementFromPoint(x, y);
      if (!hit) return true;
      if (hit === parked || parked.contains(hit)) return false;
      return !(hit.closest && hit.closest('[data-fsb-overlay]'));
    });
    if (!resting) return false;
    try {
      const moved = await chrome.runtime.sendMessage({ action: 'cdpMouseMove', x: resting[0], y: resting[1] });
      if (!moved || !moved.success) return false;
    } catch (_error) {
      return false;
    }
    // A menu that closes on mouseleave often waits a moment before it does.
    await new Promise((resolve) => setTimeout(resolve, 100));
    return true;
  }

  tools.cdpClickAt = async (params) => {
    const { x, y, shiftKey, ctrlKey, altKey } = params;
    if (typeof x !== 'number' || typeof y !== 'number') {
      return { success: false, error: 'x and y coordinates required (viewport-relative numbers)' };
    }
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    if (x < 0 || y < 0 || x > vw || y > vh) {
      return { success: false, error: `Coordinates (${x}, ${y}) outside viewport bounds (${vw}x${vh}). Use values within 0-${vw} for x and 0-${vh} for y.` };
    }
    try {
      const result = await chrome.runtime.sendMessage({
        action: 'cdpMouseClick', x, y,
        shiftKey: !!shiftKey, ctrlKey: !!ctrlKey, altKey: !!altKey
      });
      return result || { success: false, error: 'No response from CDP click handler' };
    } catch (e) {
      return { success: false, error: `CDP click failed: ${e.message}` };
    }
  };

  tools.cdpClickAndHold = async (params) => {
    const { x, y, holdMs } = params;
    if (typeof x !== 'number' || typeof y !== 'number') {
      return { success: false, error: 'x and y coordinates required (viewport-relative numbers)' };
    }
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    if (x < 0 || y < 0 || x > vw || y > vh) {
      return { success: false, error: `Coordinates (${x}, ${y}) outside viewport bounds (${vw}x${vh}). Use values within 0-${vw} for x and 0-${vh} for y.` };
    }
    try {
      const result = await chrome.runtime.sendMessage({
        action: 'cdpMouseClickAndHold', x, y,
        holdMs: holdMs || 5000
      });
      return result || { success: false, error: 'No response from CDP click-and-hold handler' };
    } catch (e) {
      return { success: false, error: `CDP click-and-hold failed: ${e.message}` };
    }
  };

  tools.cdpDrag = async (params) => {
    const { startX, startY, endX, endY, steps, stepDelayMs, shiftKey, ctrlKey, altKey } = params;
    if (typeof startX !== 'number' || typeof startY !== 'number' ||
        typeof endX !== 'number' || typeof endY !== 'number') {
      return { success: false, error: 'startX, startY, endX, endY required (viewport-relative numbers)' };
    }
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    if (startX < 0 || startY < 0 || startX > vw || startY > vh ||
        endX < 0 || endY < 0 || endX > vw || endY > vh) {
      return { success: false, error: `Drag coordinates outside viewport bounds (${vw}x${vh}). start=(${startX},${startY}) end=(${endX},${endY}). All values must be within viewport.` };
    }
    try {
      const result = await chrome.runtime.sendMessage({
        action: 'cdpMouseDrag', startX, startY, endX, endY,
        steps: steps || 10, stepDelayMs: stepDelayMs || 20,
        shiftKey: !!shiftKey, ctrlKey: !!ctrlKey, altKey: !!altKey
      });
      return result || { success: false, error: 'No response from CDP drag handler' };
    } catch (e) {
      return { success: false, error: `CDP drag failed: ${e.message}` };
    }
  };

  tools.cdpDragVariableSpeed = async (params) => {
    const { startX, startY, endX, endY, steps, minDelayMs, maxDelayMs } = params;
    if (typeof startX !== 'number' || typeof startY !== 'number' ||
        typeof endX !== 'number' || typeof endY !== 'number') {
      return { success: false, error: 'startX, startY, endX, endY required (viewport-relative numbers)' };
    }
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    if (startX < 0 || startY < 0 || startX > vw || startY > vh ||
        endX < 0 || endY < 0 || endX > vw || endY > vh) {
      return { success: false, error: `Drag coordinates outside viewport bounds (${vw}x${vh}). start=(${startX},${startY}) end=(${endX},${endY}). All values must be within viewport.` };
    }
    try {
      const result = await chrome.runtime.sendMessage({
        action: 'cdpMouseDragVariableSpeed', startX, startY, endX, endY,
        steps: steps || 20, minDelayMs: minDelayMs || 5, maxDelayMs: maxDelayMs || 40
      });
      return result || { success: false, error: 'No response from CDP variable-speed drag handler' };
    } catch (e) {
      return { success: false, error: `CDP variable-speed drag failed: ${e.message}` };
    }
  };

  tools.cdpScrollAt = async (params) => {
    const { x, y, deltaX, deltaY } = params;
    if (typeof x !== 'number' || typeof y !== 'number') {
      return { success: false, error: 'x and y coordinates required (viewport-relative numbers)' };
    }
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    if (x < 0 || y < 0 || x > vw || y > vh) {
      return { success: false, error: `Coordinates (${x}, ${y}) outside viewport bounds (${vw}x${vh}). Use values within 0-${vw} for x and 0-${vh} for y.` };
    }
    try {
      const result = await chrome.runtime.sendMessage({
        action: 'cdpMouseWheel', x, y,
        deltaX: deltaX || 0, deltaY: (typeof deltaY === 'number') ? deltaY : -120
      });
      return result || { success: false, error: 'No response from CDP mouseWheel handler' };
    } catch (e) {
      return { success: false, error: `CDP mouseWheel failed: ${e.message}` };
    }
  };

  // =========================================================================
  // DOM POINTER/WHEEL FALLBACKS (Safari port)
  //
  // Safari Web Extensions have no chrome.debugger, so the seven _route:'cdp'
  // tools above have no trusted-input path. These are their DOM equivalents,
  // selected by ai/tool-executor.js when FsbPlatform.caps.trustedInput is
  // false (the mapping lives in utils/platform-adapter.js CDP_DOM_FALLBACKS).
  //
  // Every one returns the SAME honest degradation shape that tools.keyPress
  // already uses -- trusted:false, degraded:true -- because synthetic events
  // carry isTrusted:false. Sites that gate on event.isTrusted, native HTML5
  // file-drop targets, and canvas apps reading getCoalescedEvents() will not
  // respond to these. That is reported, never masked as a plain success.
  // =========================================================================

  const FSB_UNTRUSTED_NOTE = 'chrome.debugger unavailable on this platform; dispatched untrusted DOM events';

  function _fsbDegraded(base) {
    return Object.assign({}, base, { trusted: false, degraded: true, cdpError: FSB_UNTRUSTED_NOTE });
  }

  // The element that really holds focus. document.activeElement stops at a
  // shadow host, so the walk steps into open shadow roots the way holdsFocus
  // does. Null when nothing past the page itself is focused.
  function _fsbDeepActiveElement() {
    let active = document.activeElement;
    while (active && active.shadowRoot && active.shadowRoot.activeElement) {
      active = active.shadowRoot.activeElement;
    }
    if (!active || active === document.body || active === document.documentElement) return null;
    return active;
  }

  function _fsbCheckPoint(x, y) {
    if (typeof x !== 'number' || typeof y !== 'number') {
      return 'x and y coordinates required (viewport-relative numbers)';
    }
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    if (x < 0 || y < 0 || x > vw || y > vh) {
      return `Coordinates (${x}, ${y}) outside viewport bounds (${vw}x${vh}). Use values within 0-${vw} for x and 0-${vh} for y.`;
    }
    return null;
  }

  // elementFromPoint stops at a shadow host, so descend open shadow roots to
  // reach the element a real click would actually land on. Start from the page
  // element under the point: the status pill takes pointer events for human
  // drags, and an agent's click goes to what lies beneath it.
  function _fsbHitTest(x, y) {
    let el = typeof FSB.pageElementFromPoint === 'function'
      ? FSB.pageElementFromPoint(x, y)
      : document.elementFromPoint(x, y);
    let guard = 0;
    while (el && el.shadowRoot && typeof el.shadowRoot.elementFromPoint === 'function' && guard < 10) {
      const inner = el.shadowRoot.elementFromPoint(x, y);
      if (!inner || inner === el) break;
      el = inner;
      guard += 1;
    }
    return el;
  }

  function _fsbPointerInit(x, y, extra) {
    return Object.assign({
      pointerId: 1,
      pointerType: 'mouse',
      isPrimary: true,
      bubbles: true,
      cancelable: true,
      composed: true,
      view: window,
      clientX: x,
      clientY: y,
      screenX: x + (window.screenX || 0),
      screenY: y + (window.screenY || 0),
      button: 0,
      buttons: 1,
      detail: 1
    }, extra || {});
  }

  function _fsbEventCtor(type) {
    if (type.indexOf('pointer') === 0) return window.PointerEvent || window.MouseEvent;
    return window.MouseEvent;
  }

  // Returns the types whose event the page cancelled with preventDefault().
  function _fsbDispatchSeq(el, types, x, y, extra) {
    const prevented = [];
    for (const type of types) {
      // buttons is a bitmask of currently-held buttons: 0 once released.
      const released = (type === 'pointerup' || type === 'mouseup' || type === 'click' || type === 'dblclick');
      const init = _fsbPointerInit(x, y, Object.assign({ buttons: released ? 0 : 1 }, extra || {}));
      const Ctor = _fsbEventCtor(type);
      try {
        if (el.dispatchEvent(new Ctor(type, init)) === false) prevented.push(type);
      } catch (_e) {
        // PointerEvent is unavailable in a few embedded contexts; MouseEvent
        // alone is still better than aborting the whole sequence.
        try { el.dispatchEvent(new MouseEvent(type.replace(/^pointer/, 'mouse'), init)); } catch (_e2) { /* give up on this type */ }
      }
    }
    return prevented;
  }

  // The parent as rendered. _fsbHitTest descends into open shadow roots, and
  // parentElement stops at one, so the walk has to step from a shadow root to
  // its host, and from slotted content into the slot that lays it out.
  function _fsbComposedParent(node) {
    if (node.assignedSlot) return node.assignedSlot;
    if (node.parentElement) return node.parentElement;
    const parent = node.parentNode;
    return parent && parent.nodeType === 11 && parent.host ? parent.host : null;
  }

  function _fsbDraggableAncestor(el) {
    for (let node = el; node; node = _fsbComposedParent(node)) {
      if (node === document.body || node === document.documentElement) return null;
      if (node.draggable === true
          || (typeof node.getAttribute === 'function' && node.getAttribute('draggable') === 'true')) {
        return node;
      }
    }
    return null;
  }

  // Whether a box can still scroll by `delta` on one axis: it scrolls on that
  // axis, overflows on it, and is not already at the edge the delta points to.
  function _fsbCanScrollAxis(overflow, position, viewSize, contentSize, delta) {
    if (overflow !== 'auto' && overflow !== 'scroll') return false;
    if (!(contentSize > viewSize)) return false;
    return delta > 0 ? position + viewSize < contentSize - 1 : position > 0;
  }

  // The box a real wheel at this point would scroll: the nearest ancestor that
  // can still move on an axis the wheel moves on. A horizontal strip under a
  // vertical wheel, or a list already at its end, hands the scroll on to the
  // box around it, as the browser's own scroll chaining does.
  function _fsbScrollableAncestor(el, deltaX, deltaY) {
    const dx = Number(deltaX) || 0;
    const dy = Number(deltaY) || 0;
    let node = el;
    while (node && node !== document.body && node !== document.documentElement) {
      const style = window.getComputedStyle(node);
      const canY = dy !== 0
        && _fsbCanScrollAxis(style.overflowY, node.scrollTop, node.clientHeight, node.scrollHeight, dy);
      const canX = dx !== 0
        && _fsbCanScrollAxis(style.overflowX, node.scrollLeft, node.clientWidth, node.scrollWidth, dx);
      if (canY || canX) return node;
      node = _fsbComposedParent(node);
    }
    return document.scrollingElement || document.documentElement;
  }

  function _fsbDescribe(el) {
    if (!el) return null;
    const id = el.id ? '#' + el.id : '';
    return '<' + (el.tagName || '?').toLowerCase() + id + '>';
  }

  function _fsbMods(params) {
    return {
      shiftKey: !!params.shiftKey,
      ctrlKey: !!params.ctrlKey,
      altKey: !!params.altKey,
      metaKey: !!params.metaKey
    };
  }

  function _fsbHasAttr(node, name) {
    return typeof node.hasAttribute === 'function' && node.hasAttribute(name);
  }

  // The element a real mousedown on `el` would focus, or null when the click
  // lands on nothing focusable.
  function _fsbClickFocusTarget(el) {
    let node = el;
    while (node && node !== document.body && node !== document.documentElement) {
      if (node.isContentEditable) {
        // Only the editing host, the outermost editable element, takes focus.
        let host = node;
        let up = _fsbComposedParent(host);
        while (up && up.isContentEditable) {
          host = up;
          up = _fsbComposedParent(host);
        }
        return host;
      }
      const tag = node.tagName;
      const focusable = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || tag === 'BUTTON'
        || tag === 'IFRAME' || (tag === 'A' && _fsbHasAttr(node, 'href')) || _fsbHasAttr(node, 'tabindex');
      if (focusable && !node.disabled) return node;
      node = _fsbComposedParent(node);
    }
    return null;
  }

  // A real mousedown moves focus to the focusable element under the pointer,
  // or off the current one when there is none. An untrusted mousedown has no
  // default action, so without this a click into a field leaves focus where it
  // was and the typing that follows goes nowhere.
  function _fsbFocusForClick(el) {
    const target = _fsbClickFocusTarget(el);
    if (target) {
      if (document.activeElement !== target) {
        try { target.focus({ preventScroll: true }); } catch (_e) { /* not focusable after all */ }
      }
      return;
    }
    const active = document.activeElement;
    if (active && active !== document.body && active !== document.documentElement && typeof active.blur === 'function') {
      active.blur();
    }
  }

  tools.pointerClickAt = async (params) => {
    const bad = _fsbCheckPoint(params.x, params.y);
    if (bad) return { success: false, error: bad };
    const { x, y } = params;
    const el = _fsbHitTest(x, y);
    if (!el) return { success: false, error: `No element at (${x}, ${y})` };

    const mods = _fsbMods(params);
    // The dispatched `click` already runs onclick handlers and activation
    // behaviour (checkbox toggle, link follow). Do NOT follow it with
    // el.click(): that is just as untrusted, so it reaches nothing new and a
    // second click undoes every toggle.
    const prevented = _fsbDispatchSeq(el, ['pointerover', 'pointerenter', 'pointermove', 'pointerdown', 'mousedown'], x, y, mods);
    // Focus moves between mousedown and mouseup, and a page that cancels the
    // mousedown keeps it where it is (custom dropdowns rely on that).
    if (prevented.indexOf('mousedown') === -1) _fsbFocusForClick(el);
    _fsbDispatchSeq(el, ['pointerup', 'mouseup', 'click'], x, y, mods);
    await waitForStability('click');
    return _fsbDegraded({ success: true, method: 'domPointerEvents', x, y, target: _fsbDescribe(el), modifiers: mods });
  };

  tools.pointerDoubleClickAt = async (params) => {
    const bad = _fsbCheckPoint(params.x, params.y);
    if (bad) return { success: false, error: bad };
    const { x, y } = params;
    const el = _fsbHitTest(x, y);
    if (!el) return { success: false, error: `No element at (${x}, ${y})` };

    const mods = _fsbMods(params);
    _fsbDispatchSeq(el, ['pointerover', 'pointermove', 'pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click'], x, y, { ...mods, detail: 1 });
    _fsbDispatchSeq(el, ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click'], x, y, { ...mods, detail: 2 });
    _fsbDispatchSeq(el, ['dblclick'], x, y, { ...mods, detail: 2 });
    await waitForStability('click');
    return _fsbDegraded({ success: true, method: 'domPointerEvents', x, y, target: _fsbDescribe(el) });
  };

  tools.pointerClickAndHoldAt = async (params) => {
    const bad = _fsbCheckPoint(params.x, params.y);
    if (bad) return { success: false, error: bad };
    const { x, y } = params;
    const holdMs = typeof params.holdMs === 'number' ? params.holdMs : 5000;
    const el = _fsbHitTest(x, y);
    if (!el) return { success: false, error: `No element at (${x}, ${y})` };

    _fsbDispatchSeq(el, ['pointerover', 'pointermove', 'pointerdown', 'mousedown'], x, y);
    await new Promise((resolve) => setTimeout(resolve, holdMs));
    _fsbDispatchSeq(el, ['pointerup', 'mouseup', 'click'], x, y);
    return _fsbDegraded({ success: true, method: 'domPointerEvents', x, y, holdMs, target: _fsbDescribe(el) });
  };

  // HTML5 drag-and-drop does NOT observe pointer events at all -- it is a
  // separate event family driven by the native drag source. So when the origin
  // element is draggable we must fire the drag sequence too, with a shared
  // DataTransfer so the drop target can read what the source set.
  async function _fsbPointerDragImpl(params, easing, label) {
    const { startX, startY, endX, endY } = params;
    for (const [n, v] of [['startX', startX], ['startY', startY], ['endX', endX], ['endY', endY]]) {
      if (typeof v !== 'number') return { success: false, error: `${n} required (viewport-relative number)` };
    }
    const badStart = _fsbCheckPoint(startX, startY);
    if (badStart) return { success: false, error: badStart };
    const badEnd = _fsbCheckPoint(endX, endY);
    if (badEnd) return { success: false, error: badEnd };

    const steps = Math.max(2, Math.min(200, typeof params.steps === 'number' ? params.steps : 20));
    const source = _fsbHitTest(startX, startY);
    if (!source) return { success: false, error: `No element at (${startX}, ${startY})` };

    const mods = _fsbMods(params);
    // A browser starts an HTML5 drag from the nearest draggable ancestor of
    // the pressed point, and the hit test usually lands on a label or icon
    // inside the draggable card rather than on the card itself.
    const dragSource = _fsbDraggableAncestor(source);
    const isDraggable = dragSource !== null;
    let dt = null;
    if (isDraggable && typeof DataTransfer === 'function') {
      try { dt = new DataTransfer(); } catch (_e) { dt = null; }
    }

    function fireDrag(el, type, x, y) {
      if (!isDraggable) return;
      try {
        const init = _fsbPointerInit(x, y, { dataTransfer: dt });
        el.dispatchEvent(new DragEvent(type, init));
      } catch (_e) { /* DragEvent unsupported here; pointer events already fired */ }
    }

    _fsbDispatchSeq(source, ['pointerover', 'pointermove', 'pointerdown', 'mousedown'], startX, startY, mods);
    fireDrag(dragSource, 'dragstart', startX, startY);

    let last = source;
    for (let i = 1; i <= steps; i += 1) {
      const t = easing(i / steps);
      const px = startX + (endX - startX) * t;
      const py = startY + (endY - startY) * t;
      const over = _fsbHitTest(px, py) || last;
      _fsbDispatchSeq(over, ['pointermove', 'mousemove'], px, py, mods);
      fireDrag(dragSource, 'drag', px, py);
      if (over !== last) fireDrag(over, 'dragenter', px, py);
      fireDrag(over, 'dragover', px, py);
      last = over;
      await new Promise((resolve) => setTimeout(resolve, 0));
    }

    const target = _fsbHitTest(endX, endY) || last;
    fireDrag(target, 'drop', endX, endY);
    _fsbDispatchSeq(target, ['pointerup', 'mouseup'], endX, endY, mods);
    fireDrag(dragSource, 'dragend', endX, endY);
    await waitForStability('click');

    return _fsbDegraded({
      success: true,
      method: label,
      startX, startY, endX, endY, steps,
      html5Drag: isDraggable,
      target: _fsbDescribe(target)
    });
  }

  tools.pointerDrag = async (params) => _fsbPointerDragImpl(params, (t) => t, 'domPointerEvents');

  tools.pointerDragVariableSpeed = async (params) => {
    // easeInOutQuad: slow start, fast middle, slow finish.
    const ease = (t) => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2);
    const steps = typeof params.steps === 'number' ? params.steps : 30;
    return _fsbPointerDragImpl(Object.assign({}, params, { steps }), ease, 'domPointerEventsVariableSpeed');
  };

  tools.wheelScrollAt = async (params) => {
    const bad = _fsbCheckPoint(params.x, params.y);
    if (bad) return { success: false, error: bad };
    const { x, y } = params;
    const deltaX = typeof params.deltaX === 'number' ? params.deltaX : 0;
    const deltaY = typeof params.deltaY === 'number' ? params.deltaY : -120;
    const el = _fsbHitTest(x, y);
    if (!el) return { success: false, error: `No element at (${x}, ${y})` };

    // An untrusted WheelEvent does NOT scroll anything -- the browser only
    // scrolls on a real user wheel. So dispatch the event for listener parity
    // (infinite-scroll handlers, custom zoom) and then perform the actual
    // scroll programmatically unless a listener consumed the wheel tick with
    // preventDefault(). dispatchEvent() returns false in that case.
    let shouldScroll = true;
    try {
      shouldScroll = el.dispatchEvent(new WheelEvent('wheel', _fsbPointerInit(x, y, {
        deltaX, deltaY, deltaMode: 0, buttons: 0
      }))) !== false;
    } catch (_e) { /* WheelEvent unsupported; the scrollBy below still applies */ }

    const scroller = _fsbScrollableAncestor(el, deltaX, deltaY);
    const beforeTop = scroller.scrollTop;
    const beforeLeft = scroller.scrollLeft;
    if (shouldScroll) {
      scroller.scrollBy({ top: deltaY, left: deltaX, behavior: 'auto' });
    }
    await waitForStability('scroll');

    return _fsbDegraded({
      success: true,
      method: 'domWheelEvent',
      x, y, deltaX, deltaY,
      scroller: _fsbDescribe(scroller),
      scrolled: { top: scroller.scrollTop - beforeTop, left: scroller.scrollLeft - beforeLeft },
      target: _fsbDescribe(el)
    });
  };

  // Put the selection where an insert at `position` belongs, as
  // prepareCdpTextTarget does for the CDP path: all of the field for
  // replace_all, its end for end. False when it cannot be placed: email and
  // number inputs throw on setSelectionRange.
  function _fsbPlaceSelection(el, position, isFormField) {
    try {
      if (isFormField) {
        if (typeof el.setSelectionRange !== 'function') return false;
        const length = (el.value || '').length;
        el.setSelectionRange(position === 'end' ? length : 0, length);
        return true;
      }
      const selection = typeof window.getSelection === 'function' ? window.getSelection() : null;
      if (!selection || typeof document.createRange !== 'function') return false;
      const range = document.createRange();
      range.selectNodeContents(el);
      if (position === 'end') range.collapse(false);
      selection.removeAllRanges();
      selection.addRange(range);
      return true;
    } catch (_e) {
      return false;
    }
  }

  tools.domInsertTextAt = async (params) => {
    const text = typeof params.text === 'string' ? params.text : '';
    // insert_text's `position` (caret | end | replace_all), defaulting to the
    // caret the way cdpInsertText does. clearFirst is the older spelling of
    // replace_all; it stays opt-in, so an insert never wipes a field unasked.
    const position = params.position != null
      ? params.position
      : (params.clearFirst === true ? 'replace_all' : 'caret');
    if (!['caret', 'end', 'replace_all'].includes(position)) {
      return { success: false, error: 'Invalid insertion position' };
    }
    let el = null;

    if (params.selector) {
      el = FSB.elementCache.get(params.selector) || document.querySelector(params.selector);
      if (!el) return { success: false, error: `Element not found: ${params.selector}` };
    } else {
      el = _fsbDeepActiveElement();
      if (!el) {
        return { success: false, error: 'No focused element and no selector provided' };
      }
    }

    // Refuse before changing focus or selection: the value fallback must not
    // bypass a field's editing restrictions when execCommand refuses it.
    if (!_fsbIsEditable(el) || (typeof el.matches === 'function' && el.matches(':disabled'))) {
      return { success: false, error: 'Target is not editable', target: _fsbDescribe(el) };
    }
    try { el.focus(); } catch (_e) { /* already focused or not focusable */ }

    const isFormField = el.tagName === 'INPUT' || el.tagName === 'TEXTAREA';
    // With the selection over the whole field, insertText below replaces it in
    // one edit; collapsed at the end, it appends.
    const placed = position === 'caret' || _fsbPlaceSelection(el, position, isFormField);
    if (!placed && position === 'replace_all') {
      if (isFormField) {
        el.value = '';
        el.dispatchEvent(new Event('input', { bubbles: true }));
      } else {
        try {
          document.execCommand('selectAll', false, null);
          document.execCommand('delete', false, null);
        } catch (_e) { /* contenteditable without execCommand support */ }
      }
    }

    // execCommand('insertText') is what makes rich editors (Slack, Notion,
    // Google Docs) see a real edit rather than a value assignment. It is
    // deprecated but still the only in-page path that fires the right
    // composition/input events. Fall back to direct assignment. An end the
    // selection could not reach goes straight to the assignment, since the
    // caret could be anywhere in the field.
    let inserted = false;
    if (placed || position !== 'end') {
      try {
        inserted = document.execCommand('insertText', false, text);
      } catch (_e) {
        inserted = false;
      }
    }
    if (!inserted && isFormField) {
      el.value = position === 'replace_all' ? text : (el.value || '') + text;
      inserted = true;
    }
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
    await waitForStability('type');

    if (!inserted) {
      return { success: false, error: 'insertText was rejected and the element is not a form field', target: _fsbDescribe(el) };
    }
    return _fsbDegraded({
      success: true,
      method: 'domInsertText',
      textLength: text.length,
      position,
      clearFirst: position === 'replace_all',
      target: _fsbDescribe(el)
    });
  };

  function _fsbIsEditable(el) {
    if (!el) return false;
    if (el.isContentEditable) return true;
    if (el.disabled || el.readOnly) return false;
    if (el.tagName === 'TEXTAREA') return true;
    if (el.tagName !== 'INPUT') return false;
    return /^(text|search|url|tel|email|password|number)$/.test(String(el.type || 'text').toLowerCase());
  }

  function _fsbTabbables() {
    const list = document.querySelectorAll(
      'a[href], button, input, select, textarea, iframe, [tabindex], [contenteditable=""], [contenteditable="true"]'
    );
    return Array.prototype.filter.call(list, (el) =>
      !el.disabled && el.tabIndex >= 0 && String(el.type || '').toLowerCase() !== 'hidden'
      && (typeof el.getClientRects !== 'function' || el.getClientRects().length > 0));
  }

  // What the browser would do for a key the page left alone, for keyPress's
  // untrusted fallback. Untrusted key events have no default action, so
  // Backspace in a text field deletes nothing unless it is done here. Enter is
  // carried out only when mods.enter says the browser has no trusted keys
  // (Safari, _fsbEnterDefaultAction); in Chrome a simulated Enter stays a bare
  // event, and sendEnterKey reports that rather than guessing. Arrow keys are
  // left out: moving a caret by hand behaves differently in every kind of
  // control.
  function _fsbKeyDefaultAction(key, el, mods) {
    if (key === 'Enter') return mods && mods.enter === true ? _fsbEnterDefaultAction(el) : null;
    if (key === 'Backspace' || key === 'Delete') {
      if (!_fsbIsEditable(el)) return null;
      const command = key === 'Backspace' ? 'delete' : 'forwardDelete';
      return document.execCommand(command, false, null) ? command : null;
    }
    if (key === 'Tab') {
      const list = _fsbTabbables();
      if (list.length === 0) return null;
      _fsbTabNeighbour(list, el, mods.shiftKey === true).focus();
      return mods.shiftKey ? 'focus-previous' : 'focus-next';
    }
    return null;
  }

  // Input types of one line of text: Enter in one submits its form, and two
  // or more of them stop a form without a submit button from submitting on
  // Enter (HTML, "implicit submission").
  const FSB_IMPLICIT_SUBMIT_TYPES = /^(text|search|url|tel|email|password|date|month|week|time|datetime-local|number)$/;

  function _fsbIsSubmitButton(el) {
    if (!el) return false;
    if (el.tagName === 'BUTTON') return String(el.type || 'submit').toLowerCase() === 'submit';
    return el.tagName === 'INPUT' && /^(submit|image)$/.test(String(el.type || '').toLowerCase());
  }

  // The form's controls in document order. form.elements leaves out image
  // buttons, which can still be its default button.
  function _fsbFormControls(form) {
    const controls = Array.prototype.slice.call(form.elements || []);
    const images = typeof form.querySelectorAll === 'function'
      ? Array.prototype.slice.call(form.querySelectorAll('input[type="image"]')) : [];
    const FOLLOWING = 4; // Node.DOCUMENT_POSITION_FOLLOWING
    let added = false;
    for (const image of images) {
      if (controls.indexOf(image) < 0) { controls.push(image); added = true; }
    }
    if (added) controls.sort((a, b) => (a === b ? 0 : (a.compareDocumentPosition(b) & FOLLOWING ? -1 : 1)));
    return controls;
  }

  // Enter as the browser carries it out, for Safari, which has no trusted
  // keys. In a field of one line it submits the form: the form's first
  // submit button is clicked, and nothing happens when that button is
  // disabled; a form with no submit button submits only when it has no other
  // such field. On a focused button, link or summary it clicks. A text area
  // and editable text are left alone: inserting a line by hand behaves
  // differently in every editor. Returns 'submit', 'click' or null.
  function _fsbEnterDefaultAction(el) {
    if (!el || el.disabled) return null;
    const tag = el.tagName;
    if (tag === 'INPUT') {
      const type = String(el.type || 'text').toLowerCase();
      if (/^(submit|image|button|reset)$/.test(type)) {
        el.click();
        return 'click';
      }
      if (!FSB_IMPLICIT_SUBMIT_TYPES.test(type) || el.readOnly) return null;
      const form = el.form;
      if (!form) return null;
      const controls = _fsbFormControls(form);
      const defaultButton = controls.find(_fsbIsSubmitButton);
      if (defaultButton) {
        if (defaultButton.disabled) return null;
        defaultButton.click();
        return 'submit';
      }
      const fields = controls.filter((control) => control.tagName === 'INPUT'
        && FSB_IMPLICIT_SUBMIT_TYPES.test(String(control.type || 'text').toLowerCase()));
      if (fields.length > 1 || typeof form.requestSubmit !== 'function') return null;
      form.requestSubmit();
      return 'submit';
    }
    if (tag === 'BUTTON' || tag === 'SUMMARY'
        || (tag === 'A' && typeof el.hasAttribute === 'function' && el.hasAttribute('href'))) {
      el.click();
      return 'click';
    }
    return null;
  }

  // Where Tab, or Shift+Tab, goes from `el` in the page's tab order, wrapping
  // at either end. The page's list misses a field inside a shadow root, which
  // takes the place of the nearest host above it that is listed, and a focused
  // element that Tab skips, such as a modal's tabindex="-1" container. Either
  // way, what is still unlisted takes its place from document order, measured
  // from the outermost host, so Tab goes to the next listed element after it
  // rather than back to the top of the page.
  function _fsbTabNeighbour(list, el, backwards) {
    const PRECEDING = 2; // Node.DOCUMENT_POSITION_PRECEDING
    const FOLLOWING = 4; // Node.DOCUMENT_POSITION_FOLLOWING
    let anchor = el;
    let root = anchor && typeof anchor.getRootNode === 'function' ? anchor.getRootNode() : null;
    while (list.indexOf(anchor) < 0 && root && root.host) {
      anchor = root.host;
      root = typeof anchor.getRootNode === 'function' ? anchor.getRootNode() : null;
    }
    const at = list.indexOf(anchor);
    if (at >= 0) {
      return backwards ? list[(at <= 0 ? list.length : at) - 1] : list[(at + 1) % list.length];
    }
    if (anchor && typeof anchor.compareDocumentPosition === 'function') {
      if (backwards) {
        for (let i = list.length - 1; i >= 0; i--) {
          if (anchor.compareDocumentPosition(list[i]) & PRECEDING) return list[i];
        }
      } else {
        for (let i = 0; i < list.length; i++) {
          if (anchor.compareDocumentPosition(list[i]) & FOLLOWING) return list[i];
        }
      }
    }
    return backwards ? list[list.length - 1] : list[0];
  }

  // Legacy keyCode/which values. A synthetic KeyboardEvent carries 0 unless it
  // is given one, and pages still test e.keyCode === 13 or e.which === 27.
  const FSB_LEGACY_KEY_CODES = {
    Backspace: 8, Tab: 9, Enter: 13, Shift: 16, Control: 17, Alt: 18, Pause: 19,
    CapsLock: 20, Escape: 27, Esc: 27, ' ': 32, Spacebar: 32, PageUp: 33, PageDown: 34,
    End: 35, Home: 36, ArrowLeft: 37, ArrowUp: 38, ArrowRight: 39, ArrowDown: 40,
    Insert: 45, Delete: 46, Meta: 91, ContextMenu: 93
  };

  function _fsbLegacyKeyCode(key) {
    if (typeof key !== 'string') return 0;
    if (Object.prototype.hasOwnProperty.call(FSB_LEGACY_KEY_CODES, key)) return FSB_LEGACY_KEY_CODES[key];
    const fn = /^F([1-9]|1[0-2])$/.exec(key);
    if (fn) return 111 + Number(fn[1]);
    if (key.length === 1 && /[a-z0-9]/i.test(key)) return key.toUpperCase().charCodeAt(0);
    return 0;
  }

  // A synthetic KeyboardEvent for keyPress's fallback, carrying the legacy
  // keyCode/which. An engine that ignores those members of the init
  // dictionary still reports 0, so the value is pinned on the event itself.
  function _fsbKeyEvent(type, init) {
    const keyCode = _fsbLegacyKeyCode(init.key);
    const event = new window.KeyboardEvent(type, Object.assign({}, init, { keyCode, which: keyCode }));
    if (keyCode && event.keyCode !== keyCode) {
      try {
        Object.defineProperty(event, 'keyCode', { get: () => keyCode });
        Object.defineProperty(event, 'which', { get: () => keyCode });
      } catch (_e) { /* the event keeps its own values */ }
    }
    return event;
  }

  // =========================================================================
  // SAFARI upload_file: set a real File on an <input type="file"> from bytes.
  //
  // Chrome uses CDP DOM.setFileInputFiles, which hands the browser process an
  // absolute path. Safari has no CDP, so the container app reads the bytes (only
  // inside a user-granted folder) and they arrive here as base64.
  //
  // input.files is read-only, but it is settable from a DataTransfer's FileList
  // -- that is the one supported in-page route, and sites that read
  // input.files see a genuine File. Sites that gate on event.isTrusted will not
  // be satisfied, which is why the result reports trusted:false.
  // =========================================================================
  tools.domSetFileInput = async (params) => {
    const { selector, name, mime, dataB64 } = params || {};
    if (typeof selector !== 'string' || !selector.trim()) {
      return { success: false, error: 'domSetFileInput requires a selector' };
    }
    if (typeof dataB64 !== 'string') {
      return { success: false, error: 'domSetFileInput requires base64 file data' };
    }
    if (typeof DataTransfer !== 'function' || typeof File !== 'function') {
      return { success: false, error: 'this browser cannot construct a FileList (no DataTransfer/File)' };
    }

    let el = FSB.elementCache.get(selector) || document.querySelector(selector);
    if (!el) return { success: false, error: `Element not found: ${selector}` };

    // Mirror the CDP path: accept a styled dropzone or <label> that wraps a
    // hidden input, not just the input itself.
    let input = (el.tagName === 'INPUT' && String(el.type).toLowerCase() === 'file') ? el : null;
    if (!input) input = el.querySelector('input[type="file"]');
    if (!input) {
      return {
        success: false,
        error: `selector did not resolve to an <input type="file"> (or a container holding one): ${selector}`
      };
    }

    // Validate the charset explicitly. Browser atob() does throw on malformed
    // input, but relying on that leaves the behaviour at the mercy of the host's
    // atob implementation (Node's Buffer, for instance, silently discards
    // invalid characters and would hand us corrupt bytes).
    if (dataB64.length % 4 !== 0 || !/^[A-Za-z0-9+/]*={0,2}$/.test(dataB64)) {
      return { success: false, error: 'file data was not valid base64' };
    }

    let bytes;
    try {
      const bin = atob(dataB64);
      bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);
    } catch (_e) {
      return { success: false, error: 'file data was not valid base64' };
    }

    const fileName = (typeof name === 'string' && name) ? name : 'upload';
    const fileType = (typeof mime === 'string' && mime) ? mime : 'application/octet-stream';

    try {
      const file = new File([bytes], fileName, { type: fileType });
      const dt = new DataTransfer();
      dt.items.add(file);
      input.files = dt.files;
      if (input.files.length !== 1) {
        return { success: false, error: 'assigning input.files did not take effect' };
      }
    } catch (err) {
      return { success: false, error: 'could not set input.files: ' + (err && err.message ? err.message : String(err)) };
    }

    // Frameworks listen for one or the other; fire both.
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
    await waitForStability('click');

    return _fsbDegraded({
      success: true,
      method: 'domSetFileInput',
      selector,
      file: fileName,
      size: bytes.length,
      hadEffect: true
    });
  };

  // =========================================================================
  // VAULT FILL: fillCredentialFields -- fill login form using classified inputs
  // Uses FSB.inferElementPurpose to detect credential-input fields by role/intent.
  // Params: { username, password, oneTimeCode } -- from the FSB vault, or typed
  // by the user in FSB's sheet, sent by the background; any of them may be
  // empty. One-time codes go into autocomplete="one-time-code" inputs or
  // OTP-looking fields, including split one-digit boxes.
  // With layout (from scanLoginFields) and fields: [{ slot, value, secret,
  // report, parts }], each value goes into the slot the scan named
  // (content/login-fields.js), and only if the page still shows the same
  // fields: PINs, customer numbers, memorable words, answers, dates of
  // birth and postcodes as well as the user name, password and code.
  // Returns: { success, filled, fieldsFound } or { success: false, error }.
  // =========================================================================
  const OTP_FIELD_PATTERN = /(^|[^a-z])(otp|totp|one.?time|2fa|mfa|two.?factor|verification.?code|verify.?code|auth(entication|enticator)?.?code|security.?code|login.?code|sign.?in.?code)([^a-z]|$)/i;
  const OTP_EXCLUDE_PATTERN = /cvv|cvc|csc|card|cc-|zip|postal|phone|promo|coupon|gift/i;

  // The background resolved these values for one origin. If the tab navigated
  // before this message landed, this is another document: refuse before any
  // value touches the page. A missing origin is refused too.
  function fillOriginRefusal(params, errorCode) {
    const expected = params && typeof params.expectedOrigin === 'string' ? params.expectedOrigin : '';
    if (expected && expected === window.location.origin) return null;
    return { success: false, errorCode, error: 'The page changed before the fill; nothing was filled' };
  }

  // A one-time code: 4 to 10 digits, or Steam Guard's five characters.
  const STEAM_CODE = /^[23456789BCDFGHJKMNPQRTVWXY]{5}$/;
  function oneTimeCodeOf(value) {
    const text = String(value || '');
    return /^\d{4,10}$/.test(text) || STEAM_CODE.test(text) ? text : '';
  }

  function assignCredentialValue(element, value) {
    if (String(element.tagName).toLowerCase() === 'select') {
      element.value = value;
      return;
    }
    const proto = typeof HTMLTextAreaElement !== 'undefined' && element instanceof HTMLTextAreaElement
      ? HTMLTextAreaElement.prototype : typeof HTMLInputElement !== 'undefined' ? HTMLInputElement.prototype : null;
    const setter = proto && Object.getOwnPropertyDescriptor(proto, 'value')?.set;
    if (setter) setter.call(element, value);
    else element.value = value;
  }

  function notifyCredentialChange(element) {
    element.dispatchEvent(new Event('input', { bubbles: true }));
    element.dispatchEvent(new Event('change', { bubbles: true }));
  }

  function credentialSetValue(element, value) {
    element.focus();
    assignCredentialValue(element, value);
    notifyCredentialChange(element);
    return element.value === value;
  }

  function isOneTimeCodeInput(input) {
    const type = (input.getAttribute('type') || 'text').toLowerCase();
    if (!['text', 'tel', 'number', 'password', ''].includes(type)) return false;
    const autocomplete = (input.getAttribute('autocomplete') || '').toLowerCase();
    if (autocomplete.includes('one-time-code')) return true;
    if (autocomplete.startsWith('cc-')) return false;
    // A page that marks the field as its password is believed over its label
    // ("Passcode", "Security code").
    if (autocomplete.includes('current-password') || autocomplete.includes('new-password')) return false;
    const descriptor = [
      input.name, input.id, input.getAttribute('placeholder'),
      input.getAttribute('aria-label'), input.getAttribute('data-testid'),
      input.labels && input.labels[0] ? input.labels[0].textContent : ''
    ].filter(Boolean).join(' ');
    if (OTP_EXCLUDE_PATTERN.test(descriptor)) return false;
    if (OTP_FIELD_PATTERN.test(descriptor)) return true;
    // A masked passcode can be a reusable PIN. SMS and email descriptors
    // distinguish a delivered passcode from the account's own secret.
    return /(^|[^a-z])pass[\s_-]?code([^a-z]|$)/i.test(descriptor)
      && (type !== 'password' || /(^|[^a-z])(sms|text message|e-?mail)([^a-z]|$)/i.test(descriptor));
  }

  // Nearest ancestor holding every box, a few levels up at most. Boxes may be
  // siblings or each sit in its own wrapper element.
  const SPLIT_CODE_MAX_DEPTH = 4;
  function splitCodeContainer(group) {
    let node = group[0].parentElement;
    for (let depth = 0; node && depth < SPLIT_CODE_MAX_DEPTH; depth += 1) {
      if (node === document.body || node === document.documentElement) return null;
      if (group.every((input) => node.contains(input))) return node;
      node = node.parentElement;
    }
    return null;
  }

  // Split code boxes: several visible, adjacent maxlength=1 inputs.
  function findSplitCodeInputs(inputs, length) {
    const singles = inputs.filter((input) => input.offsetParent && Number(input.getAttribute('maxlength')) === 1
      && ['text', 'tel', 'number', 'password', ''].includes((input.getAttribute('type') || 'text').toLowerCase()));
    if (singles.length < length) return null;
    for (let start = 0; start + length <= singles.length; start += 1) {
      const group = singles.slice(start, start + length);
      if (splitCodeContainer(group)) return group;
    }
    return null;
  }

  tools.fillCredentialFields = async (params) => {
    const refusal = fillOriginRefusal(params, 'page_changed');
    if (refusal) return refusal;
    const username = params && params.username ? String(params.username) : '';
    const password = params && params.password ? String(params.password) : '';
    if (params && typeof params.layout === 'string' && FSB.loginFields) return fillLoginSlots(params);
    const oneTimeCode = oneTimeCodeOf(params && params.oneTimeCode);
    if (!username && !password && !oneTimeCode) {
      return { success: false, error: 'No credentials provided' };
    }

    // Find all visible input fields on the page
    const inputs = Array.from(document.querySelectorAll('input:not([type="hidden"]):not([type="submit"]):not([type="button"])'));
    let usernameField = null;
    let passwordField = null;
    let codeField = null;

    for (const input of inputs) {
      if (!input.offsetParent && input.type !== 'password') continue; // skip invisible (except password which may be in visible form)
      // Only with a code to fill: otherwise a password box labelled
      // "Passcode" would be set aside and never get the password.
      if (oneTimeCode && !codeField && input.offsetParent && isOneTimeCodeInput(input)) {
        codeField = input;
        continue;
      }
      const classification = FSB.inferElementPurpose(input);
      if (!classification) continue;

      if (classification.role === 'credential-input' && classification.intent === 'username' && !usernameField) {
        usernameField = input;
      } else if (classification.role === 'credential-input' && classification.intent === 'password' && !passwordField) {
        passwordField = input;
      } else if (classification.role === 'contact-input' && classification.intent === 'email' && !usernameField) {
        // Email fields often serve as username on login forms
        usernameField = input;
      }
    }

    const filled = [];

    if (usernameField && username) {
      credentialSetValue(usernameField, username);
      filled.push('username');
    }

    if (passwordField && password && secretFormOk(passwordField)) {
      credentialSetValue(passwordField, password);
      filled.push('password');
    }

    let splitCode = null;
    if (oneTimeCode && !codeField && !passwordField) {
      splitCode = findSplitCodeInputs(inputs, oneTimeCode.length);
      // Steam's letters never go into number boxes.
      if (splitCode && /\D/.test(oneTimeCode) && splitCode.some((input) => (input.getAttribute('type') || '').toLowerCase() === 'number')) splitCode = null;
    }
    if (codeField && /\D/.test(oneTimeCode) && (codeField.getAttribute('type') || '').toLowerCase() === 'number') codeField = null;
    if (oneTimeCode && codeField && secretFormOk(codeField)) {
      credentialSetValue(codeField, oneTimeCode);
      filled.push('one-time-code');
    } else if (oneTimeCode && splitCode && splitCode.every(secretFormOk)) {
      splitCode.forEach((input, index) => {
        credentialSetValue(input, oneTimeCode[index]);
      });
      filled.push('one-time-code');
    }

    if (filled.length === 0) {
      return { success: false, error: 'No login fields detected on this page' };
    }

    return {
      success: true,
      filled,
      fieldsFound: {
        username: !!usernameField,
        password: !!passwordField,
        oneTimeCode: !!(codeField || splitCode)
      }
    };
  };

  // ---- Sign-in fields by slot (content/login-fields.js) ---------------------

  function loginFieldDeps() {
    return {
      inferPurpose: (element) => (typeof FSB.inferElementPurpose === 'function' ? FSB.inferElementPurpose(element) : null),
      isOneTimeCode: isOneTimeCodeInput,
    };
  }

  function controlType(element) {
    return (element.getAttribute('type') || '').toLowerCase();
  }

  function isLocked(element) {
    const has = (name) => typeof element.hasAttribute === 'function' && element.hasAttribute(name);
    return element.disabled === true || element.readOnly === true || has('disabled') || has('readonly');
  }

  // A secret never goes into a form that says it sends by GET: an explicit
  // method="get", a value browsers read as GET, or a submit button that sends
  // by GET. A form that names no method fills, as in browsers' own password
  // managers: script-driven sign-in forms usually leave it out and send by
  // script.
  function secretFormOk(element) {
    const form = 'form' in element ? element.form : element.closest?.('form');
    if (!form) return true;
    const declared = typeof form.getAttribute === 'function' ? form.getAttribute('method') : null;
    // Enumerated HTML attributes do not trim whitespace: " post " is GET.
    if (declared !== null && !/^(post|dialog)$/i.test(String(declared))) return false;
    // Image submitters can override the method too and are absent from
    // form.elements. Include submitters associated from outside the form.
    const overrides = element.ownerDocument?.querySelectorAll('button[formmethod], input[formmethod]') || [];
    return !Array.from(overrides).some((control) => control.form === form && control.formMethod === 'get'
      && (control.type === 'submit' || control.type === 'image'));
  }

  function secretTargetOk(element, role) {
    if (!element || isLocked(element) || !secretFormOk(element)) return false;
    const tag = String(element.tagName || '').toLowerCase();
    if (role === 'birthdate' && tag === 'select') return true;
    if (tag !== 'input') return false;
    const type = controlType(element);
    if (FSB.loginFields.SECRET_TYPES.indexOf(type) < 0 && !(role === 'birthdate' && type === 'date')) return false;
    return String(element.getAttribute('role') || '').toLowerCase() !== 'searchbox';
  }

  function fitsType(element, value) {
    return controlType(element) !== 'number' || /^\d+$/.test(value);
  }

  function enabledOption(option) {
    return !option.disabled && !(option.parentElement?.tagName === 'OPTGROUP' && option.parentElement.disabled);
  }

  // Resolve the option or input value before changing any part of the date.
  function datePartValue(element, value, part) {
    if (isLocked(element) || !value || typeof value !== 'string') return null;
    if (String(element.tagName || '').toLowerCase() !== 'select') {
      const limit = Number(element.getAttribute('maxlength'));
      return fitsType(element, value) && !(limit > 0 && value.length > limit) ? value : null;
    }
    const options = Array.from(element.querySelectorAll('option')).filter((option) => enabledOption(option) && option.value !== '');
    const number = Number(value);
    const label = (option) => String(option.textContent || '').trim();
    let match = options.find((option) => label(option) !== '' && Number(label(option)) === number);
    if (!match && part === 'month' && number >= 1 && number <= 12) {
      const lang = document.documentElement?.getAttribute('lang') || undefined;
      const monthNames = new Map();
      const monthLabel = (text) => text.toLowerCase().replace(/\.$/, '');
      for (const style of ['long', 'short']) {
        try {
          const formatter = new Intl.DateTimeFormat(lang, { month: style, timeZone: 'UTC' });
          for (let month = 1; month <= 12; month++) {
            monthNames.set(monthLabel(formatter.format(new Date(Date.UTC(2000, month - 1, 15)))), month);
          }
        } catch (e) { /* the document may specify an invalid locale */ }
      }
      match = options.find((option) => monthNames.get(monthLabel(label(option))) === number);
      if (!match && options.some((option) => monthNames.has(monthLabel(label(option))))) return null;
      if (!match && options.some((option) => option.value === '0') && !options.some((option) => Number(option.value) === 12)) {
        // With opaque labels, only a complete 0..11 range establishes that
        // zero is January rather than a placeholder.
        const values = new Set(options.map((option) => Number(option.value)));
        for (let index = 0; index < 12; index++) if (!values.has(index)) return null;
        match = options.find((option) => Number(option.value) === number - 1);
      }
    }
    if (!match) match = options.find((option) => option.value === value)
      || options.find((option) => Number(option.value) === number);
    return match ? match.value : null;
  }

  function fillDateParts(slot, parts, secret) {
    if (!parts || typeof parts !== 'object') return false;
    const writes = [];
    for (const part of ['day', 'month', 'year']) {
      const element = slot.parts[part];
      if (secret && !secretTargetOk(element, 'birthdate')) return false;
      const value = datePartValue(element, parts[part], part);
      if (value === null) return false;
      writes.push({ element, value, previous: element.value });
    }
    // Change handlers can read sibling controls. Give them the complete
    // date, and restore the previous values if the page rejects a part.
    writes[0].element.focus();
    for (const { element, value } of writes) assignCredentialValue(element, value);
    const accepted = () => writes.every(({ element, value }) => element.value === value);
    if (accepted()) {
      for (const { element } of writes) notifyCredentialChange(element);
      if (accepted()) return true;
    }
    for (const { element, previous } of writes) assignCredentialValue(element, previous);
    return false;
  }

  function fillLoginSlots(params) {
    const sorted = FSB.loginFields.classify(document, loginFieldDeps());
    if (sorted.layout !== params.layout) {
      return { success: false, errorCode: 'page_changed', reason: 'fields_changed', error: 'The sign-in fields on the page changed before the fill; nothing was filled' };
    }
    const bySlot = new Map(sorted.slots.map((slot) => [slot.slot, slot]));
    const filled = [];
    const unfilled = [];
    const note = (list, name) => { if (name && list.indexOf(name) < 0) list.push(name); };
    for (const item of (Array.isArray(params.fields) ? params.fields : [])) {
      if (!item || typeof item !== 'object') continue;
      const slot = bySlot.get(item.slot);
      const report = typeof item.report === 'string' && item.report ? item.report : (slot ? slot.role : '');
      const value = typeof item.value === 'string' ? item.value : '';
      if (!slot || !value || slot.ambiguous) { note(unfilled, report); continue; }
      const secret = item.secret === true || slot.secret === true;
      let ok = false;
      if (slot.format === 'parts' && slot.parts) {
        ok = fillDateParts(slot, item.parts, secret);
      } else if (Array.isArray(slot.element)) {
        // One character a box. A secret other than a code goes only into
        // masked boxes: one character alone is never hidden from what
        // tools read back.
        const boxes = slot.element;
        ok = value.length === boxes.length && (slot.role === 'code' || !secret || slot.masked === true)
          && boxes.every((box) => secretTargetOk(box) && fitsType(box, value));
        if (ok) {
          const previous = boxes.map((box) => box.value);
          boxes.forEach((box, index) => credentialSetValue(box, value[index]));
          ok = boxes.every((box, index) => box.value === value[index] && box.validity?.valid !== false);
          if (!ok) boxes.forEach((box, index) => assignCredentialValue(box, previous[index]));
        }
      } else {
        const element = slot.element;
        ok = (!secret || secretTargetOk(element, slot.role)) && !isLocked(element) && fitsType(element, value)
          && credentialSetValue(element, value);
      }
      note(ok ? filled : unfilled, report);
    }
    const roles = new Set(sorted.slots.map((slot) => slot.role));
    const out = {
      success: filled.length > 0,
      filled,
      unfilled,
      fieldsFound: { username: roles.has('username'), password: roles.has('password'), oneTimeCode: roles.has('code') },
      step: sorted.step,
      needsPerson: sorted.needsPerson,
    };
    if (!out.success) out.error = sorted.slots.length ? 'No saved value fits the sign-in fields on this page' : 'No login fields detected on this page';
    return out;
  }

  // =========================================================================
  // VAULT FILL: scanLoginFields -- what the sign-in page asks for, before
  // the vault is read. Reads no value. Params: { expectedOrigin, waitMs (up
  // to 5000: a page still drawing its form) }. Returns { success, step,
  // fields: [{ slot, role, secret, maxLength, numeric, masked, split,
  // question, format, ambiguous }], layout, needsPerson }.
  // =========================================================================
  tools.scanLoginFields = async (params) => {
    const refusal = fillOriginRefusal(params, 'page_changed');
    if (refusal) return refusal;
    const loginFields = FSB.loginFields;
    if (!loginFields || typeof loginFields.classify !== 'function') {
      return { success: false, error: 'FSB cannot read the sign-in fields on this page' };
    }
    const waitMs = Math.min(Math.max(Number(params && params.waitMs) || 0, 0), 5000);
    const until = Date.now() + waitMs;
    let sorted = loginFields.classify(document, loginFieldDeps());
    while (!sorted.slots.length && Date.now() < until && typeof setTimeout === 'function') {
      await new Promise((resolve) => setTimeout(resolve, 250));
      sorted = loginFields.classify(document, loginFieldDeps());
    }
    return {
      success: true,
      step: sorted.step,
      fields: sorted.slots.map(loginFields.publicSlot),
      layout: sorted.layout,
      needsPerson: sorted.needsPerson,
    };
  };

  const PAYMENT_INPUT_TYPES = ['text', 'tel', 'number', 'password', 'month', ''];

  function paymentControls() {
    const inputs = Array.from(document.querySelectorAll('input, select, textarea')).filter((element) => {
      const rendered = element.offsetParent || element.getClientRects?.().length;
      const visibility = element.ownerDocument?.defaultView?.getComputedStyle(element).visibility;
      return rendered && visibility !== 'hidden' && visibility !== 'collapse' && PAYMENT_INPUT_TYPES.includes(controlType(element));
    });
    const intents = inputs.map((element) => {
      const purpose = FSB.inferElementPurpose(element);
      return purpose?.role === 'payment-input' ? purpose.intent : '';
    });
    const fields = new Map();
    for (const [index, intent] of intents.entries()) {
      if (intent && !fields.has(intent)) fields.set(intent, inputs[index]);
    }
    const start = intents.indexOf('cc-number');
    const numberBoxes = [];
    for (let index = start; index >= 0 && intents[index] === 'cc-number'; index++) {
      const element = inputs[index];
      const length = Number(element.getAttribute('maxlength'));
      if (element.tagName !== 'INPUT' || element.form !== inputs[start].form || length < 3 || length > 8 || !Number.isInteger(length)) break;
      numberBoxes.push({ element, length });
    }
    const parts = numberBoxes.length > 1 && numberBoxes.length <= 6 && splitCodeContainer(numberBoxes.map(({ element }) => element))
      ? numberBoxes : [];
    return { fields, parts };
  }

  // The worker uses the lengths to guard every piece of a split number before filling.
  tools.scanPaymentNumber = async (params) => {
    const refusal = fillOriginRefusal(params, 'merchant_changed');
    if (refusal) return refusal;
    return { success: true, parts: paymentControls().parts.map(({ length }) => length) };
  };

  function paymentFormatHint(element) {
    return ['data-format', 'placeholder', 'aria-label', 'title'].map((name) => element.getAttribute(name))
      .concat(Array.from(element.labels || [], (label) => label.textContent || '')).filter(Boolean).join(' ').toUpperCase();
  }

  function paymentExpiryValues(element, part, month, year) {
    const shortYear = year.slice(-2);
    const hint = paymentFormatHint(element);
    if (part === 'cc-exp-month') {
      if (!month) return [];
      if (element.tagName === 'SELECT') return [datePartValue(element, month, 'month')];
      return [month, String(Number(month))];
    }
    if (part === 'cc-exp-year') {
      if (!year) return [];
      if (element.tagName === 'SELECT') return [datePartValue(element, year, 'year'), datePartValue(element, shortYear, 'year')];
      if (/\bYYYY\b/.test(hint)) return [year];
      if (/\bYY\b/.test(hint)) return [shortYear];
      return [year, shortYear];
    }
    if (!month || !year) return [];
    if (controlType(element) === 'month') return [year + '-' + month];
    const format = /\b(?:MM\s*[/.-]?\s*(?:YYYY|YY)|(?:YYYY|YY)\s*[/.-]?\s*MM)\b/.exec(hint)?.[0];
    if (format) {
      const template = format.replace(/\s*([/.-])\s*/g, '$1').replace(/\s+/g, ' ');
      return [template.replace(/YYYY|YY|MM/g, (token) => ({ YYYY: year, YY: shortYear, MM: month })[token])];
    }
    return [month + '/' + shortYear, month + '/' + year, month + shortYear, month + year, year + '-' + month];
  }

  function paymentValueFits(element, value) {
    if (!value) return false;
    const max = element.getAttribute('maxlength');
    const min = element.getAttribute('minlength');
    return !(max !== null && Number(max) >= 0 && value.length > Number(max)) && !(min && value.length < Number(min));
  }

  // Once the page's own input handlers have run, a text box may hold the value
  // regrouped: checkouts format as they are typed (4242 4242 4242 4242,
  // 08 / 31). The same characters apart from spaces and separators still
  // count as kept. A select must hold its option exactly.
  function paymentValueKept(element, value) {
    if (element.value === value) return true;
    if (String(element.tagName).toLowerCase() === 'select') return false;
    const bare = (text) => String(text == null ? '' : text).replace(/[\s/.-]/g, '');
    return bare(value) !== '' && bare(element.value) === bare(value);
  }

  // formatted: the page's handlers have run since the write, so a regrouped
  // value is accepted; before them the control must hold exactly what was set.
  function paymentWritesAccepted(writes, formatted) {
    return writes.every(({ element, value }) => element.isConnected !== false
      && (formatted ? paymentValueKept(element, value) : element.value === value) && element.validity?.valid !== false);
  }

  function fillPaymentControls(elements, candidates) {
    if (elements.some((element) => isLocked(element) || element.matches?.(':disabled'))) return null;
    const fitting = candidates.filter((values) => elements.every((element, index) => paymentValueFits(element, values[index])));
    if (fitting.length === 0) return null;
    elements[0].focus();
    const previous = elements.map((element) => element.value);
    for (const values of fitting) {
      const writes = elements.map((element, index) => ({ element, value: values[index] }));
      for (const { element, value } of writes) assignCredentialValue(element, value);
      const fits = paymentWritesAccepted(writes);
      if (fits) {
        for (const element of elements) notifyCredentialChange(element);
        if (paymentWritesAccepted(writes, true)) return writes;
      }
      elements.forEach((element, index) => assignCredentialValue(element, previous[index]));
      if (fits) return null;
    }
    return null;
  }

  tools.fillPaymentFields = async (params) => {
    const refusal = fillOriginRefusal(params, 'merchant_changed');
    if (refusal) return refusal;
    const { cardNumber, cardNumberParts, cvv, expiryMonth, expiryYear, cardholderName, billingAddress } = params;
    const { fields, parts } = paymentControls();
    const written = new Map();
    const unfilled = new Set();

    function fill(intent, elements, candidates) {
      const writes = fillPaymentControls(elements, candidates);
      if (writes) written.set(intent, writes);
      else unfilled.add(intent);
    }

    function fillSingle(intent, value) {
      const element = fields.get(intent);
      if (!element) return;
      if (!value) {
        if (element.required && (!element.value || element.validity?.valid === false)) unfilled.add(intent);
        return;
      }
      let candidate = value;
      if (element.tagName === 'SELECT') {
        candidate = Array.from(element.options).find((option) => enabledOption(option)
          && (option.value === value || option.textContent.trim() === value))?.value;
      }
      fill(intent, [element], [[candidate]]);
    }

    if (fields.has('cc-number') && parts.length) {
      let offset = 0;
      const values = parts.map(({ length }) => {
        const start = offset;
        offset += length;
        return cardNumber?.slice(start, offset);
      });
      // Only use a layout whose fragments the worker has already registered as secrets.
      if (offset === cardNumber?.length && Array.isArray(cardNumberParts) && cardNumberParts.length === parts.length
          && parts.every(({ length }, index) => length === cardNumberParts[index])) {
        fill('cc-number', parts.map(({ element }) => element), [values]);
      } else {
        unfilled.add('cc-number');
      }
    } else {
      fillSingle('cc-number', cardNumber);
    }
    fillSingle('cc-csc', cvv);

    const month = expiryMonth ? String(expiryMonth).padStart(2, '0') : '';
    const year = expiryYear ? String(expiryYear) : '';
    for (const intent of ['cc-exp', 'cc-exp-month', 'cc-exp-year']) {
      const element = fields.get(intent);
      if (!element) continue;
      const values = paymentExpiryValues(element, intent, month, year);
      if (values.length || element.required) fill(intent, [element], values.map((value) => [value]));
    }

    const billing = billingAddress || {};
    fillSingle('cc-name', cardholderName);
    fillSingle('billing-address-line1', billing.line1);
    fillSingle('billing-address-line2', billing.line2);
    fillSingle('billing-city', billing.city);
    fillSingle('billing-region', billing.region);
    fillSingle('billing-postal-code', billing.postalCode);
    fillSingle('billing-country', billing.country);
    fillSingle('billing-name', cardholderName);

    const filled = [];
    for (const [intent, writes] of written) {
      if (paymentWritesAccepted(writes, true)) filled.push(intent);
      else unfilled.add(intent);
    }
    const result = { success: filled.length > 0 && unfilled.size === 0, filled, totalFieldsDetected: fields.size };
    if (unfilled.size) {
      result.unfilled = Array.from(unfilled);
      result.error = 'Some checkout fields could not be filled';
    } else if (!result.success) {
      result.error = 'No payment fields detected on this page';
    }
    return result;
  };

  FSB.clickAtCoordinates = clickAtCoordinates;
  FSB.releaseParkedPointer = releaseParkedPointer;
  FSB.captureActionState = captureActionState;
  FSB.EXPECTED_EFFECTS = EXPECTED_EFFECTS;
  FSB.detectChanges = detectChanges;
  FSB.verifyActionEffect = verifyActionEffect;
  FSB.DIAGNOSTIC_MESSAGES = DIAGNOSTIC_MESSAGES;
  FSB.generateDiagnostic = generateDiagnostic;
  FSB.diagnoseElementFailure = diagnoseElementFailure;
  FSB.buildFailureReport = buildFailureReport;
  FSB.runHeuristicFix = runHeuristicFix;
  FSB.checkBinaryState = checkBinaryState;
  FSB.captureElementDetails = captureElementDetails;
  FSB.ActionRecorder = ActionRecorder;
  FSB.actionRecorder = actionRecorder;
  FSB.detectActionOutcome = detectActionOutcome;
  FSB.waitForPageStability = waitForPageStability;
  FSB.waitForStability = waitForStability;
  FSB.countLoadingSigns = countLoadingSigns;
  FSB.pageMoves = fsbPageMoves;
  FSB.STABILITY_PROFILES = STABILITY_PROFILES;
  FSB.detectSiteSearchInput = detectSiteSearchInput;
  FSB.findSubmitButton = findSubmitButton;
  FSB.tools = tools;

  window.FSB._modules['actions'] = { loaded: true, timestamp: Date.now() };
})();
