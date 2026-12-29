/**
 * Tests for the DOM pointer/wheel fallbacks in extension/content/actions.js.
 *
 * These are the Safari replacements for the seven _route:'cdp' tools. They are
 * extracted verbatim from actions.js source and executed against a minimal DOM
 * stub that records every dispatched event, so the assertions are about the
 * ACTUAL shipped code, not a reimplementation.
 *
 * The two behaviours most worth pinning, because both are easy to get subtly
 * wrong and neither fails loudly in a browser:
 *   - pointerDrag must fire the HTML5 drag family ONLY for draggable sources;
 *     HTML5 DnD does not observe pointer events at all.
 *   - wheelScrollAt must actually scrollBy() when unhandled, while respecting
 *     preventDefault() from map/canvas listeners that consume the wheel tick.
 *
 * Run: node tests/actions-pointer-fallbacks.test.js
 */

'use strict';

const fs = require('fs');
const path = require('path');

const SRC = fs.readFileSync(path.join(__dirname, '..', 'extension', 'content', 'actions.js'), 'utf8');

let passed = 0;
let failed = 0;
function passAssert(cond, msg) {
  if (cond) { passed++; console.log('  PASS:', msg); }
  else { failed++; console.error('  FAIL:', msg); }
}
function passAssertEqual(a, b, msg) { passAssert(a === b, msg + ' (got ' + JSON.stringify(a) + ')'); }

// --- extract the shipped block verbatim -------------------------------------
const START = '  const FSB_UNTRUSTED_NOTE';
const END = '  // =========================================================================\n  // VAULT FILL';
const i0 = SRC.indexOf(START);
const i1 = SRC.indexOf(END, i0);
if (i0 < 0 || i1 < 0) {
  console.error('FAIL: could not locate the DOM fallback block in actions.js');
  process.exit(1);
}
const BLOCK = SRC.slice(i0, i1);

// keyPress lives in the tools literal, not the fallback block, but its
// untrusted fallback is what press_key runs on Safari and it calls the
// block's key helpers. It is extracted verbatim too and wired in next to them.
const KP_START = '  keyPress: async (params) => {';
const KP_END = '  // Press a sequence of keys';
const k0 = SRC.indexOf(KP_START);
const k1 = SRC.indexOf(KP_END, k0);
if (k0 < 0 || k1 < 0) {
  console.error('FAIL: could not locate keyPress in actions.js');
  process.exit(1);
}
const KEYPRESS = 'const __kp = {\n' + SRC.slice(k0, k1) + '};\ntools.keyPress = __kp.keyPress;\n';

// --- DOM stub ---------------------------------------------------------------
function makeEl(tag, opts = {}) {
  const el = {
    tagName: tag.toUpperCase(),
    id: opts.id || '',
    draggable: opts.draggable === true,
    value: opts.value !== undefined ? opts.value : '',
    shadowRoot: opts.shadowRoot || null,
    parentElement: opts.parentElement || null,
    scrollTop: 0, scrollLeft: 0,
    scrollHeight: opts.scrollHeight || 0, clientHeight: opts.clientHeight || 0,
    scrollWidth: opts.scrollWidth || 0, clientWidth: opts.clientWidth || 0,
    events: [],
    clicked: 0,
    focused: 0,
    scrollCalls: 0,
    getAttribute: (n) => (n === 'draggable' ? (opts.draggable === true ? 'true' : null) : null),
    dispatchEvent(e) {
      el.events.push(e.type);
      if (opts.preventWheelDefault && e.type === 'wheel' && typeof e.preventDefault === 'function') {
        e.preventDefault();
      }
      return e.defaultPrevented !== true;
    },
    click() { el.clicked += 1; },
    focus() { el.focused += 1; },
    scrollBy(o) {
      el.scrollCalls += 1;
      el.scrollTop += (o.top || 0);
      el.scrollLeft += (o.left || 0);
    }
  };
  return el;
}

function buildEnv({ hit, scroller, active, execOk = true, pageScroller, tabbables = [], overflow, fsb }) {
  const calls = { exec: [], stability: [], debugger: [] };
  class Ev {
    constructor(type, init) {
      this.type = type;
      this.defaultPrevented = false;
      Object.assign(this, init || {});
    }
    preventDefault() {
      if (this.cancelable === true) this.defaultPrevented = true;
    }
  }
  const win = {
    innerWidth: 1000, innerHeight: 800, screenX: 0, screenY: 0,
    PointerEvent: Ev, MouseEvent: Ev, WheelEvent: Ev, DragEvent: Ev, KeyboardEvent: Ev,
    // `overflow` (a Map of element -> { x, y }) gives boxes their own axes;
    // otherwise `scroller` scrolls both ways and nothing else scrolls.
    getComputedStyle: (n) => (overflow && overflow.has(n)
      ? { overflowY: overflow.get(n).y || 'visible', overflowX: overflow.get(n).x || 'visible' }
      : {
        overflowY: n === scroller ? 'auto' : 'visible',
        overflowX: n === scroller ? 'auto' : 'visible'
      })
  };
  const body = makeEl('body');
  const html = makeEl('html');
  const doc = {
    body, documentElement: html,
    scrollingElement: pageScroller || scroller || html,
    activeElement: active || null,
    elementFromPoint: () => hit,
    querySelector: () => hit,
    querySelectorAll: () => tabbables,
    execCommand: (cmd, ui, val) => { calls.exec.push([cmd, val]); return execOk; }
  };
  const sandbox = {
    tools: {},
    window: win, document: doc,
    MouseEvent: Ev, PointerEvent: Ev, WheelEvent: Ev, DragEvent: Ev, Event: Ev,
    DataTransfer: function DataTransfer() { this.items = []; },
    FSB: Object.assign({ elementCache: new Map() }, fsb || {}),
    waitForStability: async (kind) => { calls.stability.push(kind); },
    setTimeout: (fn) => fn(),
    Math, Object, Promise, JSON, String, Number, Array
  };
  // keyPress asks the background for a debugger key press first. Safari has
  // no chrome.debugger, so that always fails and keyPress falls back.
  const chrome = {
    runtime: {
      sendMessage: async (msg) => {
        calls.debugger.push(msg);
        return { success: false, error: 'chrome.debugger unavailable' };
      }
    }
  };
  const logger = { logRecovery() {}, warn() {} };
  const fn = new Function(
    'tools', 'window', 'document', 'MouseEvent', 'PointerEvent', 'WheelEvent',
    'DragEvent', 'Event', 'DataTransfer', 'FSB', 'waitForStability', 'chrome', 'logger',
    BLOCK + '\n' + KEYPRESS + '\nreturn tools;'
  );
  const tools = fn(
    sandbox.tools, sandbox.window, sandbox.document, Ev, Ev, Ev, Ev, Ev,
    sandbox.DataTransfer, sandbox.FSB, sandbox.waitForStability, chrome, logger
  );
  return { tools, calls, doc, win };
}

// Element with the focus-related surface the click and key paths read, whose
// focus()/blur() move document.activeElement the way a browser does.
function focusableEl(env, tag, opts = {}) {
  const el = makeEl(tag, opts);
  const attrs = opts.attrs || {};
  Object.assign(el, {
    type: opts.type || '',
    disabled: opts.disabled === true,
    readOnly: opts.readOnly === true,
    isContentEditable: opts.contentEditable === true,
    tabIndex: opts.tabIndex !== undefined ? opts.tabIndex : 0,
    form: opts.form || null,
    blurred: 0,
    hasAttribute: (n) => Object.prototype.hasOwnProperty.call(attrs, n),
    getClientRects: () => [1],
    focus() { el.focused += 1; env.doc.activeElement = el; },
    blur() { el.blurred += 1; if (env.doc.activeElement === el) env.doc.activeElement = env.doc.body; }
  });
  return el;
}

const DEGRADED_NOTE = /chrome\.debugger unavailable/;

(async function run() {
  console.log('\n=== 1. pointerClickAt ===');
  {
    const el = makeEl('button', { id: 'go' });
    const { tools } = buildEnv({ hit: el });
    const r = await tools.pointerClickAt({ x: 10, y: 20 });
    passAssert(r.success === true, 'succeeds');
    passAssertEqual(r.trusted, false, 'trusted:false');
    passAssertEqual(r.degraded, true, 'degraded:true');
    passAssert(DEGRADED_NOTE.test(r.cdpError), 'cdpError explains the platform gap');
    passAssertEqual(el.events.join(','),
      'pointerover,pointerenter,pointermove,pointerdown,mousedown,pointerup,mouseup,click',
      'full pointer+mouse sequence');
    passAssertEqual(el.events.filter((e) => e === 'click').length, 1, 'exactly one click event');
    passAssertEqual(el.clicked, 0,
      'native .click() NOT invoked -- a second click would double-fire listeners and undo toggles');
    passAssertEqual(r.target, '<button#go>', 'target described');
  }
  {
    const el = makeEl('a');
    const { tools } = buildEnv({ hit: el });
    await tools.pointerClickAt({ x: 10, y: 20, ctrlKey: true });
    passAssertEqual(el.clicked, 0, 'modifier-click does NOT call native .click()');
  }
  {
    const { tools } = buildEnv({ hit: null });
    const r = await tools.pointerClickAt({ x: 5, y: 5 });
    passAssert(r.success === false && /No element at/.test(r.error), 'no element -> explicit failure');
    const bad = await tools.pointerClickAt({ x: -1, y: 5 });
    passAssert(bad.success === false && /outside viewport/.test(bad.error), 'out-of-viewport rejected');
    const nan = await tools.pointerClickAt({});
    passAssert(nan.success === false && /coordinates required/.test(nan.error), 'missing coords rejected');
  }

  console.log('\n=== 1b. pointerClickAt clicks the page element under the status pill ===');
  {
    // The pill takes pointer events so people can drag it; utils.js
    // FSB.pageElementFromPoint answers with the page element beneath it.
    const pill = makeEl('div', { id: 'fsb-pill-host' });
    const page = makeEl('button', { id: 'under-pill' });
    const { tools } = buildEnv({ hit: pill, fsb: { pageElementFromPoint: () => page } });
    const r = await tools.pointerClickAt({ x: 10, y: 20 });
    passAssert(r.success === true, 'succeeds under the pill');
    passAssertEqual(page.events.filter((e) => e === 'click').length, 1, 'the page element beneath the pill gets the click');
    passAssertEqual(pill.events.length, 0, 'the pill itself gets no events');
  }

  console.log('\n=== 2. pointerDoubleClickAt ===');
  {
    const el = makeEl('div');
    const { tools } = buildEnv({ hit: el });
    const r = await tools.pointerDoubleClickAt({ x: 1, y: 1 });
    passAssert(r.success === true && r.degraded === true, 'succeeds, degraded');
    passAssertEqual(el.events.filter((e) => e === 'click').length, 2, 'two click events');
    passAssertEqual(el.events.filter((e) => e === 'dblclick').length, 1, 'one dblclick');
    passAssert(el.events.indexOf('dblclick') === el.events.length - 1, 'dblclick fires last');
  }

  console.log('\n=== 3. pointerClickAndHoldAt ===');
  {
    const el = makeEl('div');
    const { tools } = buildEnv({ hit: el });
    const r = await tools.pointerClickAndHoldAt({ x: 1, y: 1, holdMs: 10 });
    passAssert(r.success === true, 'succeeds');
    passAssertEqual(r.holdMs, 10, 'holdMs echoed');
    const down = el.events.indexOf('pointerdown');
    const up = el.events.indexOf('pointerup');
    passAssert(down !== -1 && up !== -1 && down < up, 'pointerdown precedes pointerup');
  }

  console.log('\n=== 4. pointerDrag -- HTML5 branch ONLY when draggable ===');
  {
    const el = makeEl('div', { draggable: true });
    const { tools } = buildEnv({ hit: el });
    const r = await tools.pointerDrag({ startX: 0, startY: 0, endX: 100, endY: 100, steps: 3 });
    passAssert(r.success === true, 'succeeds');
    passAssertEqual(r.html5Drag, true, 'reports html5Drag:true');
    for (const t of ['dragstart', 'drag', 'dragover', 'drop', 'dragend']) {
      passAssert(el.events.includes(t), `fires ${t}`);
    }
    passAssert(el.events.indexOf('dragstart') < el.events.indexOf('drop'), 'dragstart precedes drop');
    passAssert(el.events.lastIndexOf('dragend') > el.events.indexOf('drop'), 'dragend follows drop');
  }
  {
    const el = makeEl('div', { draggable: false });
    const { tools } = buildEnv({ hit: el });
    const r = await tools.pointerDrag({ startX: 0, startY: 0, endX: 50, endY: 50, steps: 3 });
    passAssertEqual(r.html5Drag, false, 'non-draggable reports html5Drag:false');
    for (const t of ['dragstart', 'drag', 'drop', 'dragend']) {
      passAssert(!el.events.includes(t), `does NOT fire ${t} for a non-draggable source`);
    }
    passAssert(el.events.includes('pointermove'), 'still fires pointermove');
  }
  {
    // Sortable lists: the press lands on the label inside the draggable card.
    const card = makeEl('li', { draggable: true });
    const label = makeEl('span', { parentElement: card });
    const { tools } = buildEnv({ hit: label });
    const r = await tools.pointerDrag({ startX: 0, startY: 0, endX: 0, endY: 0, steps: 2 });
    passAssertEqual(r.html5Drag, true, 'a press inside a draggable element starts an HTML5 drag');
    passAssert(card.events.includes('dragstart') && card.events.includes('drag') && card.events.includes('dragend'),
      'dragstart, drag and dragend fire on the draggable ancestor');
    passAssert(!label.events.includes('dragstart'), 'not on the label that was hit');
    passAssert(label.events.includes('pointerdown') && label.events.includes('mousedown'),
      'pointer and mouse events still go to the element under the pointer');
  }
  {
    const page = makeEl('div', { draggable: false });
    const label = makeEl('span', { parentElement: page });
    const { tools } = buildEnv({ hit: label });
    const r = await tools.pointerDrag({ startX: 0, startY: 0, endX: 5, endY: 5, steps: 2 });
    passAssertEqual(r.html5Drag, false, 'no draggable ancestor means no HTML5 drag');
  }
  {
    const el = makeEl('div');
    const { tools } = buildEnv({ hit: el });
    const r = await tools.pointerDrag({ startX: 0, startY: 0, endX: 10 });
    passAssert(r.success === false && /endY required/.test(r.error), 'missing endY rejected');
  }

  console.log('\n=== 5. pointerDragVariableSpeed ===');
  {
    const el = makeEl('div');
    const { tools } = buildEnv({ hit: el });
    const r = await tools.pointerDragVariableSpeed({ startX: 0, startY: 0, endX: 40, endY: 40 });
    passAssert(r.success === true, 'succeeds');
    passAssertEqual(r.method, 'domPointerEventsVariableSpeed', 'distinct method label');
    passAssertEqual(r.steps, 30, 'defaults to 30 steps');
  }

  console.log('\n=== 6. wheelScrollAt actually scrolls ===');
  {
    const scroller = makeEl('div', { scrollHeight: 5000, clientHeight: 500 });
    const el = makeEl('span', { parentElement: scroller });
    const { tools } = buildEnv({ hit: el, scroller });
    const r = await tools.wheelScrollAt({ x: 5, y: 5, deltaY: 240 });
    passAssert(r.success === true && r.degraded === true, 'succeeds, degraded');
    passAssert(el.events.includes('wheel'), 'dispatches a wheel event for listener parity');
    passAssertEqual(scroller.scrollTop, 240,
      'performs a REAL scrollBy (an untrusted WheelEvent alone scrolls nothing)');
    passAssertEqual(r.scrolled.top, 240, 'reports the observed delta');
  }
  {
    const scroller = makeEl('div', { scrollHeight: 5000, clientHeight: 500 });
    const el = makeEl('canvas', { parentElement: scroller, preventWheelDefault: true });
    const { tools, calls } = buildEnv({ hit: el, scroller });
    const r = await tools.wheelScrollAt({ x: 5, y: 5, deltaY: 240 });
    passAssert(r.success === true && r.degraded === true, 'canceled wheel remains an honest degraded success');
    passAssert(el.events.includes('wheel'), 'dispatches the wheel event to the consuming map/canvas listener');
    passAssertEqual(scroller.scrollCalls, 0, 'preventDefault suppresses the programmatic scroll fallback');
    passAssertEqual(scroller.scrollTop, 0, 'a consumed map zoom does not also scroll its ancestor');
    passAssertEqual(r.scrolled.top, 0, 'reports zero observed scroll for a consumed wheel tick');
    passAssert(calls.stability.includes('scroll'), 'still waits for the listener-driven effect to settle');
  }

  console.log('\n=== 6b. wheelScrollAt walks the composed tree ===');
  // _fsbHitTest lands inside open shadow roots, where parentElement is null at
  // the shadow root. A walk that stops there scrolls the document instead, so
  // each case gives the document its own scroller to catch exactly that.
  {
    const host = makeEl('x-panel', { id: 'host', scrollHeight: 5000, clientHeight: 500 });
    const inner = makeEl('span');
    inner.parentNode = { nodeType: 11, host };
    const page = makeEl('html');
    const { tools } = buildEnv({ hit: inner, scroller: host, pageScroller: page });
    const r = await tools.wheelScrollAt({ x: 5, y: 5, deltaY: 240 });
    passAssertEqual(host.scrollTop, 240, 'shadow content scrolls its scrolling host');
    passAssertEqual(page.scrollCalls, 0, 'not the document');
    passAssertEqual(r.scroller, '<x-panel#host>', 'reports the host as the scroller');
  }
  {
    const outer = makeEl('div', { id: 'feed', scrollHeight: 5000, clientHeight: 500 });
    const host = makeEl('x-card', { parentElement: outer });
    const inner = makeEl('span');
    inner.parentNode = { nodeType: 11, host };
    const page = makeEl('html');
    const { tools } = buildEnv({ hit: inner, scroller: outer, pageScroller: page });
    await tools.wheelScrollAt({ x: 5, y: 5, deltaY: 240 });
    passAssertEqual(outer.scrollTop, 240, 'continues past the host to a light-DOM scroller above it');
    passAssertEqual(page.scrollCalls, 0, 'and does not fall through to the document');
  }
  {
    // Slotted content is laid out inside the component's own scroll box, which
    // its light-DOM parentElement (the host) skips straight over.
    const shadowScroller = makeEl('div', { id: 'list', scrollHeight: 5000, clientHeight: 500 });
    const slot = makeEl('slot', { parentElement: shadowScroller });
    const host = makeEl('x-list');
    const item = makeEl('li', { parentElement: host });
    item.assignedSlot = slot;
    const { tools } = buildEnv({ hit: item, scroller: shadowScroller, pageScroller: makeEl('html') });
    await tools.wheelScrollAt({ x: 5, y: 5, deltaY: 240 });
    passAssertEqual(shadowScroller.scrollTop, 240, 'slotted content scrolls the scroll box inside the component');
    passAssertEqual(host.scrollCalls, 0, 'not the host it is slotted into');
  }

  console.log('\n=== 6c. wheelScrollAt scrolls a box that can move on the wheel\'s axis ===');
  {
    // A code block or wide table: overflows sideways only, inside a vertical feed.
    const feed = makeEl('div', { id: 'feed', scrollHeight: 5000, clientHeight: 500 });
    const pre = makeEl('pre', { id: 'code', parentElement: feed, scrollWidth: 3000, clientWidth: 600, scrollHeight: 200, clientHeight: 200 });
    const line = makeEl('span', { parentElement: pre });
    const overflow = new Map([[feed, { y: 'auto' }], [pre, { x: 'auto' }]]);
    const { tools } = buildEnv({ hit: line, overflow, pageScroller: makeEl('html') });
    const r = await tools.wheelScrollAt({ x: 5, y: 5, deltaY: 240 });
    passAssertEqual(feed.scrollTop, 240, 'a vertical wheel over a horizontal strip scrolls the feed around it');
    passAssertEqual(pre.scrollCalls, 0, 'not the strip, which cannot move vertically');
    passAssertEqual(r.scroller, '<div#feed>', 'and reports the feed as the scroller');
    const side = await tools.wheelScrollAt({ x: 5, y: 5, deltaX: 300, deltaY: 0 });
    passAssertEqual(pre.scrollLeft, 300, 'a horizontal wheel over the same strip scrolls the strip');
    passAssertEqual(side.scroller, '<pre#code>', 'and reports it');
  }
  {
    // A nested list already at its bottom hands a downward wheel to its parent.
    const outer = makeEl('div', { id: 'outer', scrollHeight: 5000, clientHeight: 500 });
    const list = makeEl('ul', { id: 'list', parentElement: outer, scrollHeight: 1000, clientHeight: 400 });
    list.scrollTop = 600;
    const item = makeEl('li', { parentElement: list });
    const overflow = new Map([[outer, { y: 'auto' }], [list, { y: 'auto' }]]);
    const { tools } = buildEnv({ hit: item, overflow, pageScroller: makeEl('html') });
    await tools.wheelScrollAt({ x: 5, y: 5, deltaY: 240 });
    passAssertEqual(outer.scrollTop, 240, 'a list at its bottom passes a downward wheel on');
    passAssertEqual(list.scrollCalls, 0, 'instead of scrolling a list that cannot move');
    await tools.wheelScrollAt({ x: 5, y: 5, deltaY: -240 });
    passAssertEqual(list.scrollTop, 360, 'an upward wheel still scrolls the list itself');
  }

  console.log('\n=== 7. domInsertTextAt ===');
  for (const tag of ['input', 'textarea']) {
    for (const restriction of ['readOnly', 'disabled', 'disabledFieldset']) {
      for (const position of ['caret', 'end', 'replace_all']) {
        const el = makeEl(tag, { value: 'locked' });
        el[restriction] = true;
        el.matches = (selector) => selector === ':disabled' && restriction === 'disabledFieldset';
        const { tools, calls } = buildEnv({ hit: el, active: el, execOk: false });
        const result = await tools.domInsertTextAt({ selector: '#locked', text: 'changed', position });
        const label = `${tag} ${restriction} ${position}`;
        passAssert(result.success === false, `${label}: refuses the edit`);
        passAssertEqual(el.value, 'locked', `${label}: preserves the value`);
        passAssert(el.focused === 0 && el.events.length === 0 && calls.exec.length === 0,
          `${label}: does not focus, dispatch events or execute editing commands`);
      }
    }
  }
  for (const modifier of ['shiftKey', 'ctrlKey', 'altKey', 'metaKey']) {
    const el = makeEl('button');
    const seen = [];
    el.dispatchEvent = (event) => { seen.push(event); return true; };
    const { tools } = buildEnv({ hit: el });
    await tools.pointerDoubleClickAt({ x: 10, y: 10, [modifier]: true });
    passAssert(seen.every((event) => event[modifier] === true), `${modifier} reaches every double-click event`);
    passAssertEqual(seen.filter((event) => event.type === 'click').map((event) => event.detail).join(','),
      '1,2', 'modified double-click retains the click counts');
    passAssert(seen.some((event) => event.type === 'dblclick' && event.detail === 2), 'modified dblclick is dispatched');
  }
  {
    const el = makeEl('input', { value: 'old' });
    const { tools, calls } = buildEnv({ hit: el, active: el });
    const r = await tools.domInsertTextAt({ text: 'hello', selector: '#x' });
    passAssert(r.success === true && r.degraded === true, 'succeeds, degraded');
    passAssertEqual(r.textLength, 5, 'reports text length');
    // insert_text's schema never sends clearFirst, and cdpInsertText treats it
    // as opt-in. Defaulting it ON here would make Safari wipe the very field
    // the model meant to insert into, while Chrome inserts at the cursor.
    passAssertEqual(el.value, 'old', 'does NOT clear by default -- parity with cdpInsertText');
    passAssert(!calls.exec.some((c) => c[0] === 'selectAll' || c[0] === 'delete'),
      'no selectAll/delete without an explicit clearFirst');
    passAssert(calls.exec.some((c) => c[0] === 'insertText' && c[1] === 'hello'),
      'uses execCommand insertText (what rich editors actually observe)');
    passAssert(el.events.includes('input') && el.events.includes('change'), 'fires input + change');
  }
  {
    const el = makeEl('input', { value: 'old' });
    const { tools } = buildEnv({ hit: el, active: el });
    const r = await tools.domInsertTextAt({ text: 'hello', selector: '#x', clearFirst: true });
    passAssert(r.success === true && r.clearFirst === true, 'explicit clearFirst is honoured');
    passAssertEqual(el.value, '', 'explicit clearFirst empties the field');
  }
  // insert_text's schema sends `position`, which cdpInsertText honours. These
  // fields can take a selection, so the insert below lands on it.
  function selectableInput(value) {
    const el = makeEl('input', { value });
    el.ranges = [];
    el.setSelectionRange = (a, b) => { el.ranges.push([a, b]); };
    return el;
  }
  {
    const el = selectableInput('Old title');
    const { tools, calls } = buildEnv({ hit: el, active: el });
    const r = await tools.domInsertTextAt({ text: 'New title', selector: '#t', position: 'replace_all' });
    passAssert(r.success === true && r.position === 'replace_all', 'position replace_all is honoured');
    passAssertEqual(JSON.stringify(el.ranges), '[[0,9]]', 'replace_all selects the whole value');
    passAssert(calls.exec.some((c) => c[0] === 'insertText' && c[1] === 'New title'),
      'and inserts over that selection in one edit');
  }
  {
    const el = selectableInput('Hello');
    const { tools } = buildEnv({ hit: el, active: el });
    const r = await tools.domInsertTextAt({ text: '!', selector: '#t', position: 'end' });
    passAssert(r.success === true && r.position === 'end', 'position end is honoured');
    passAssertEqual(JSON.stringify(el.ranges), '[[5,5]]', 'end collapses the selection after the last character');
  }
  {
    const el = selectableInput('Hello');
    const { tools } = buildEnv({ hit: el, active: el });
    await tools.domInsertTextAt({ text: 'x', selector: '#t' });
    passAssertEqual(el.ranges.length, 0, 'the default caret position leaves the selection alone');
  }
  {
    const el = selectableInput('Old title');
    const { tools } = buildEnv({ hit: el, active: el, execOk: false });
    await tools.domInsertTextAt({ text: 'New title', selector: '#t', position: 'replace_all' });
    passAssertEqual(el.value, 'New title', 'replace_all still replaces when insertText is refused');
  }
  {
    // Email and number inputs throw on setSelectionRange.
    const el = makeEl('input', { value: 'a@b.c' });
    el.setSelectionRange = () => { const e = new Error('no selection'); e.name = 'InvalidStateError'; throw e; };
    const { tools, calls } = buildEnv({ hit: el, active: el });
    const r = await tools.domInsertTextAt({ text: '.uk', selector: '#t', position: 'end' });
    passAssert(r.success === true, 'end on a field that rejects selection still succeeds');
    passAssertEqual(el.value, 'a@b.c.uk', 'by appending to the value');
    passAssert(!calls.exec.some((c) => c[0] === 'insertText'),
      'without an insertText at a caret that could be anywhere');
  }
  {
    const el = makeEl('div');
    const { tools, doc, win } = buildEnv({ hit: el, active: el });
    el.isContentEditable = true;
    const log = [];
    doc.createRange = () => ({
      selectNodeContents: (n) => log.push(['contents', n === el]),
      collapse: (toStart) => log.push(['collapse', toStart])
    });
    win.getSelection = () => ({ removeAllRanges: () => log.push(['clear']), addRange: () => log.push(['add']) });
    await tools.domInsertTextAt({ text: 'x', selector: '#e', position: 'end' });
    passAssertEqual(JSON.stringify(log), '[["contents",true],["collapse",false],["clear"],["add"]]',
      'a contenteditable end selects its contents and collapses to the end');
  }
  {
    const el = makeEl('input', { value: 'v' });
    const { tools } = buildEnv({ hit: el, active: el });
    const r = await tools.domInsertTextAt({ text: 'x', selector: '#t', position: 'middle' });
    passAssert(r.success === false && /Invalid insertion position/.test(r.error), 'an unknown position is refused');
    passAssertEqual(el.value, 'v', 'and the field is untouched');
  }
  {
    const el = makeEl('div');
    const { tools } = buildEnv({ hit: el, active: el, execOk: false });
    const r = await tools.domInsertTextAt({ text: 'x', selector: '#y' });
    passAssert(r.success === false && /not editable/.test(r.error),
      'non-editable element is refused before attempting insertion');
  }
  {
    // The autopilot marks text its task does not give, and a password field
    // refuses it, as type does and as Chrome's insert_text does
    // (background/cdp-tools.js prepareCdpTextTarget).
    const fsb = { isSecretField: (field) => field.secret === true };
    for (const target of [{ selector: '#pw' }, {}]) {
      const el = makeEl('input', { value: '' });
      el.secret = true;
      const { tools, calls } = buildEnv({ hit: el, active: el, fsb });
      const r = await tools.domInsertTextAt({ text: 'hunter2', refuseSecret: true, ...target });
      const label = target.selector ? 'by selector' : 'the focused field';
      passAssert(r.success === false && r.code === 'SECRET_NOT_GIVEN' && r.hadEffect === false,
        `a password field refuses text the task does not give (${label})`);
      passAssert(el.value === '' && el.focused === 0 && el.events.length === 0 && calls.exec.length === 0,
        `without focus, events or a change (${label})`);
    }
    const given = makeEl('input', { value: '' });
    given.secret = true;
    const first = buildEnv({ hit: given, active: given, fsb });
    passAssert((await first.tools.domInsertTextAt({ text: 'from the task', selector: '#pw' })).success === true,
      'text without the mark still goes into it');
    const plain = makeEl('input', { value: '' });
    const second = buildEnv({ hit: plain, active: plain, fsb });
    passAssert((await second.tools.domInsertTextAt({ text: 'hello', selector: '#x', refuseSecret: true })).success === true,
      'and marked text goes into any other field');
  }
  {
    const { tools } = buildEnv({ hit: null, active: null });
    const r = await tools.domInsertTextAt({ text: 'x' });
    passAssert(r.success === false && /No focused element/.test(r.error), 'no target -> failure');
  }
  {
    // document.activeElement stops at a shadow host; the field that has the
    // focus is inside its shadow root.
    const inner = makeEl('input', { value: '' });
    const host = makeEl('div', { shadowRoot: { activeElement: inner } });
    const { tools, calls } = buildEnv({ hit: null, active: host });
    const r = await tools.domInsertTextAt({ text: 'hi' });
    passAssert(r.success === true, 'no selector: a field focused inside a shadow root takes the text');
    passAssert(calls.exec.some((c) => c[0] === 'insertText' && c[1] === 'hi') && inner.focused === 1,
      'and the text goes into that inner field, not the host');
  }
  {
    const host = makeEl('div', { shadowRoot: { activeElement: null } });
    const { tools, calls } = buildEnv({ hit: null, active: host });
    const r = await tools.domInsertTextAt({ text: 'hi' });
    passAssert(r.success === false && /not editable/.test(r.error) && calls.exec.length === 0,
      'a shadow host with nothing focused inside is still refused');
  }

  console.log('\n=== 7b. pointerClickAt moves focus the way a real mousedown does ===');
  {
    // Untrusted mousedown has no default action, so without this a remote
    // click into a field leaves focus where it was and typing goes nowhere.
    const env = {};
    const input = focusableEl(env, 'input', { type: 'text' });
    const realFocus = input.focus;
    input.focus = function () { input.events.push('FOCUS'); realFocus.call(input); };
    Object.assign(env, buildEnv({ hit: input }));
    await env.tools.pointerClickAt({ x: 10, y: 10 });
    passAssert(env.doc.activeElement === input, 'clicking an input focuses it');
    passAssertEqual(input.events.join(','),
      'pointerover,pointerenter,pointermove,pointerdown,mousedown,FOCUS,pointerup,mouseup,click',
      'focus moves between mousedown and mouseup, and the event sequence is unchanged');
  }
  {
    const env = {};
    const host = focusableEl(env, 'div', { contentEditable: true });
    const child = focusableEl(env, 'span', { contentEditable: true, parentElement: host });
    Object.assign(env, buildEnv({ hit: child }));
    await env.tools.pointerClickAt({ x: 10, y: 10 });
    passAssert(env.doc.activeElement === host && child.focused === 0,
      'a click inside a contenteditable focuses its editing host');
  }
  {
    const env = {};
    const field = focusableEl(env, 'input', { type: 'text' });
    const plain = makeEl('div');
    Object.assign(env, buildEnv({ hit: plain, active: field }));
    await env.tools.pointerClickAt({ x: 10, y: 10 });
    passAssertEqual(field.blurred, 1, 'a click on nothing focusable blurs the focused field');
  }
  {
    // Custom dropdowns cancel mousedown precisely so the input keeps focus.
    const env = {};
    const field = focusableEl(env, 'input', { type: 'text' });
    const option = focusableEl(env, 'li', { attrs: { tabindex: '-1' } });
    const realDispatch = option.dispatchEvent;
    option.dispatchEvent = function (e) {
      if (e.type === 'mousedown') e.preventDefault();
      return realDispatch.call(option, e);
    };
    Object.assign(env, buildEnv({ hit: option, active: field }));
    await env.tools.pointerClickAt({ x: 10, y: 10 });
    passAssert(env.doc.activeElement === field && field.blurred === 0 && option.focused === 0,
      'a page that cancels mousedown keeps focus where it was');
  }
  {
    // A real press on a disabled control does nothing. The events dispatched
    // from here would reach the page's listeners all the same (a browser holds
    // back only its own), so none is sent and the answer says why.
    const env = {};
    const wrapper = focusableEl(env, 'div', { attrs: { tabindex: '0' } });
    const button = focusableEl(env, 'button', { id: 'pay', disabled: true, parentElement: wrapper });
    const field = focusableEl(env, 'input', { type: 'text' });
    Object.assign(env, buildEnv({ hit: button, active: field }));
    const r = await env.tools.pointerClickAt({ x: 10, y: 10 });
    passAssert(r.success === false && r.disabled === true, 'a press on a disabled control is refused');
    passAssertEqual(r.error, 'Nothing was pressed: <button#pay> at (10, 10) is disabled.', 'and says which control, where and why');
    passAssert(button.events.length === 0 && wrapper.events.length === 0, 'no event is dispatched, to it or around it');
    passAssert(env.doc.activeElement === field && field.blurred === 0 && wrapper.focused === 0, 'focus stays where it was');
    passAssertEqual(env.calls.stability.length, 0, 'nothing is waited for');

    const twice = await env.tools.pointerDoubleClickAt({ x: 10, y: 10 });
    const held = await env.tools.pointerClickAndHoldAt({ x: 10, y: 10, holdMs: 10 });
    passAssert(twice.success === false && twice.disabled === true && held.success === false && held.disabled === true
      && button.events.length === 0, 'a double click and a hold are refused the same way');
  }
  {
    // What sits inside a disabled control is as dead as the control.
    const env = {};
    const button = focusableEl(env, 'button', { id: 'pay', disabled: true });
    const label = makeEl('span', { parentElement: button });
    Object.assign(env, buildEnv({ hit: label }));
    const r = await env.tools.pointerClickAt({ x: 10, y: 10 });
    passAssert(r.success === false && r.disabled === true && r.target === '<button#pay>' && label.events.length === 0,
      'a press on the text of a disabled button is refused, and names the button');
  }
  {
    // A fieldset switches its controls off without touching their own
    // `disabled`, and leaves everything else in it alive.
    const env = {};
    const fieldset = makeEl('fieldset');
    const input = focusableEl(env, 'input', { type: 'checkbox', parentElement: fieldset });
    input.matches = (selector) => selector === ':disabled';
    const note = makeEl('div', { parentElement: fieldset });
    note.matches = () => false;
    Object.assign(env, buildEnv({ hit: input }));
    const r = await env.tools.pointerClickAt({ x: 10, y: 10 });
    passAssert(r.success === false && r.disabled === true && input.events.length === 0,
      'a control its fieldset switched off is refused');
    const env2 = buildEnv({ hit: note });
    const ok = await env2.tools.pointerClickAt({ x: 10, y: 10 });
    passAssert(ok.success === true && note.events.includes('click'), 'what is not a control in that fieldset is still pressed');
  }
  {
    // aria-disabled is the page's own word, and its listeners still get a real
    // press: so this one goes through, and the page decides.
    const el = makeEl('button', { id: 'soft' });
    el.matches = () => false;
    el.getAttribute = (name) => (name === 'aria-disabled' ? 'true' : null);
    const { tools } = buildEnv({ hit: el });
    const r = await tools.pointerClickAt({ x: 10, y: 10 });
    passAssert(r.success === true && el.events.includes('click'), 'a control that only says aria-disabled is pressed');
  }

  console.log('\n=== 7c. keyPress untrusted fallback (press_key on Safari) ===');
  {
    const env = {};
    const input = focusableEl(env, 'input', { type: 'text' });
    Object.assign(env, buildEnv({ hit: input, active: input }));
    const r = await env.tools.keyPress({ key: 'Backspace' });
    passAssertEqual(env.calls.debugger.length, 1, 'asks for a debugger key press first');
    passAssert(r.success === true && r.trusted === false && r.degraded === true && DEGRADED_NOTE.test(r.cdpError),
      'falls back: succeeds, untrusted, degraded with the debugger error');
    passAssertEqual(r.method, 'domEvents', 'method reported');
    passAssertEqual(input.events.join(','), 'keydown,keyup', 'keydown then keyup on the focused element');
    passAssertEqual(JSON.stringify(env.calls.exec), '[["delete",null]]', 'Backspace deletes when the page leaves it alone');
    passAssertEqual(r.defaultAction, 'delete', 'reports the default action it performed');
  }
  {
    // Internal callers (pressKeySequence, sendSpecialKey) skip the debugger.
    const env = {};
    const input = focusableEl(env, 'input', { type: 'text' });
    Object.assign(env, buildEnv({ hit: input, active: input }));
    const r = await env.tools.keyPress({ key: 'Backspace', useDebuggerAPI: false });
    passAssert(env.calls.debugger.length === 0 && r.degraded === undefined && r.defaultAction === 'delete',
      'without the debugger attempt the default action still runs, and nothing is marked degraded');
  }
  {
    const env = {};
    const input = focusableEl(env, 'input', { type: 'text' });
    const realDispatch = input.dispatchEvent;
    input.dispatchEvent = function (e) {
      if (e.type === 'keydown') e.preventDefault();
      return realDispatch.call(input, e);
    };
    Object.assign(env, buildEnv({ hit: input, active: input }));
    const r = await env.tools.keyPress({ key: 'Backspace' });
    passAssert(env.calls.exec.length === 0 && r.defaultAction === null,
      'a page that handles the keydown itself gets no second, emulated delete');
  }
  {
    const env = {};
    const input = focusableEl(env, 'input', { type: 'text' });
    Object.assign(env, buildEnv({ hit: input, active: input }));
    const r = await env.tools.keyPress({ key: 'Delete' });
    passAssertEqual(JSON.stringify(env.calls.exec), '[["forwardDelete",null]]', 'Delete deletes forward');
    passAssertEqual(r.defaultAction, 'forwardDelete', 'reported');
  }
  {
    const env = {};
    const input = focusableEl(env, 'input', { type: 'text', readOnly: true });
    Object.assign(env, buildEnv({ hit: input, active: input }));
    const r = await env.tools.keyPress({ key: 'Backspace' });
    passAssert(env.calls.exec.length === 0 && r.defaultAction === null, 'a read-only field is not edited');
  }
  {
    const env = {};
    const input = focusableEl(env, 'input', { type: 'text' });
    Object.assign(env, buildEnv({ hit: input, active: input }));
    const r = await env.tools.keyPress({ key: 'Backspace', ctrlKey: true });
    passAssert(env.calls.exec.length === 0 && r.defaultAction === null,
      'a modified key is left to the page (no guessing at shortcuts)');
  }
  {
    // A selector naming something that cannot take focus must not delete
    // text in the field that still has it.
    const env = {};
    const field = focusableEl(env, 'input', { type: 'text' });
    const plain = makeEl('div');
    Object.assign(env, buildEnv({ hit: plain, active: field }));
    const r = await env.tools.keyPress({ key: 'Backspace', selector: '#plain' });
    passAssert(env.calls.exec.length === 0 && r.defaultAction === null && plain.events.includes('keydown'),
      'keys aimed at an unfocusable node reach it but edit nothing elsewhere');
  }
  {
    // A simulated Enter never submits: sendEnterKey and the editing contract
    // report that instead of guessing.
    const env = {};
    let submitted = 0;
    const form = { requestSubmit: () => { submitted += 1; } };
    const input = focusableEl(env, 'input', { type: 'search', form });
    Object.assign(env, buildEnv({ hit: input, active: input }));
    const r = await env.tools.keyPress({ key: 'Enter' });
    passAssert(submitted === 0 && env.calls.exec.length === 0 && r.defaultAction === null,
      'Enter in a form field does not submit the form');
    passAssertEqual(input.events.join(','), 'keydown,keyup', 'but the page still sees the key');
  }
  {
    const env = {};
    const area = focusableEl(env, 'textarea');
    Object.assign(env, buildEnv({ hit: area, active: area }));
    const r = await env.tools.keyPress({ key: 'Enter' });
    passAssert(env.calls.exec.length === 0 && r.defaultAction === null, 'Enter in a textarea inserts nothing');
  }
  {
    const env = {};
    const first = focusableEl(env, 'input', { type: 'text' });
    const second = focusableEl(env, 'button');
    Object.assign(env, buildEnv({ hit: first, active: first, tabbables: [first, second] }));
    const r = await env.tools.keyPress({ key: 'Tab' });
    passAssert(env.doc.activeElement === second, 'Tab focuses the next tabbable element');
    passAssertEqual(r.defaultAction, 'focus-next', 'reported');
    passAssert(first.events.includes('keydown') && !first.events.includes('keyup') && second.events.includes('keyup'),
      'the keyup lands on the newly focused element, as with a real press');
    const back = await env.tools.keyPress({ key: 'Tab', shiftKey: true });
    passAssert(env.doc.activeElement === first && back.defaultAction === 'focus-previous', 'Shift+Tab goes back');
  }
  // A field inside an open shadow root: document.activeElement reports the
  // host, and the host's shadow root reports the field.
  function shadowField(env, opts = {}) {
    const host = focusableEl(env, 'div', { tabIndex: opts.hostTabIndex !== undefined ? opts.hostTabIndex : -1 });
    const inner = focusableEl(env, 'input', { type: 'text' });
    host.shadowRoot = { activeElement: null };
    inner.parentNode = { nodeType: 11, host };
    inner.getRootNode = () => inner.parentNode;
    host.getRootNode = () => env.doc;
    inner.focus = function () {
      inner.focused += 1;
      host.shadowRoot.activeElement = inner;
      env.doc.activeElement = host;
    };
    return { host, inner };
  }
  // Gives page elements their document order, as compareDocumentPosition
  // reports it: a container comes before what it holds.
  function inDocumentOrder(nodes) {
    nodes.forEach((node, i) => {
      node.compareDocumentPosition = (other) => {
        const j = nodes.indexOf(other);
        if (j < 0) return 1; // DOCUMENT_POSITION_DISCONNECTED
        return j === i ? 0 : (j > i ? 4 : 2); // FOLLOWING : PRECEDING
      };
    });
  }
  {
    const env = {};
    const { host, inner } = shadowField(env);
    Object.assign(env, buildEnv({ hit: null }));
    inner.focus();
    const r = await env.tools.keyPress({ key: 'Backspace' });
    passAssertEqual(JSON.stringify(env.calls.exec), '[["delete",null]]', 'Backspace edits a field focused inside a shadow root');
    passAssert(inner.events.includes('keydown') && !host.events.includes('keydown') && r.defaultAction === 'delete',
      'the keydown is dispatched on that inner field');
  }
  {
    const env = {};
    const { host, inner } = shadowField(env, { hostTabIndex: 0 });
    const before = focusableEl(env, 'button');
    const after = focusableEl(env, 'button');
    Object.assign(env, buildEnv({ hit: null, tabbables: [before, host, after] }));
    inner.focus();
    const r = await env.tools.keyPress({ key: 'Tab' });
    passAssert(env.doc.activeElement === after && r.defaultAction === 'focus-next',
      'Tab from inside a shadow root moves past its host, not back to the start');
  }
  {
    // Most web-component hosts carry no tabindex, so the page's list holds
    // neither the host nor the field inside it.
    const env = {};
    const { host, inner } = shadowField(env);
    const skipLink = focusableEl(env, 'a');
    const before = focusableEl(env, 'button');
    const after = focusableEl(env, 'button');
    inDocumentOrder([skipLink, before, host, after]);
    Object.assign(env, buildEnv({ hit: null, tabbables: [skipLink, before, host, after] }));
    inner.focus();
    const r = await env.tools.keyPress({ key: 'Tab' });
    passAssert(env.doc.activeElement === after && r.defaultAction === 'focus-next',
      'Tab from a shadow-root field under an untabbable host goes to the next element, not the top of the page');
    inner.focus();
    const back = await env.tools.keyPress({ key: 'Tab', shiftKey: true });
    passAssert(env.doc.activeElement === before && back.defaultAction === 'focus-previous',
      'Shift+Tab from that field goes to the element before its host, not the end of the page');
  }
  {
    // A modal focuses its own tabindex="-1" container when it opens.
    const env = {};
    const behind = focusableEl(env, 'a');
    const dialog = focusableEl(env, 'div', { tabIndex: -1 });
    const close = focusableEl(env, 'button');
    const ok = focusableEl(env, 'button');
    inDocumentOrder([behind, dialog, close, ok]);
    Object.assign(env, buildEnv({ hit: null, tabbables: [behind, dialog, close, ok] }));
    dialog.focus();
    const r = await env.tools.keyPress({ key: 'Tab' });
    passAssert(env.doc.activeElement === close && r.defaultAction === 'focus-next',
      'Tab from a focused tabindex="-1" container goes to the first element inside it');
    dialog.focus();
    await env.tools.keyPress({ key: 'Tab', shiftKey: true });
    passAssert(env.doc.activeElement === behind, 'Shift+Tab from it goes to the element before it');
  }
  {
    const env = {};
    const first = focusableEl(env, 'input', { type: 'text' });
    const second = focusableEl(env, 'button');
    const note = focusableEl(env, 'p', { tabIndex: -1 });
    inDocumentOrder([first, second, note]);
    Object.assign(env, buildEnv({ hit: null, tabbables: [first, second, note] }));
    note.focus();
    await env.tools.keyPress({ key: 'Tab' });
    passAssert(env.doc.activeElement === first, 'Tab past the last listed element wraps to the first, as from a listed one');
  }
  {
    const env = {};
    const input = focusableEl(env, 'input', { type: 'text' });
    Object.assign(env, buildEnv({ hit: input, active: input }));
    const r = await env.tools.keyPress({ key: 'ArrowLeft' });
    passAssert(r.success === true && r.defaultAction === null && env.calls.exec.length === 0,
      'arrow keys reach page listeners but are not emulated');
  }
  // Pages that test e.keyCode === 13 or e.which === 27 ignore a synthetic key
  // that carries 0, so each press brings its legacy code.
  function keyRecorder(env) {
    const el = focusableEl(env, 'div');
    el.seen = [];
    const realDispatch = el.dispatchEvent;
    el.dispatchEvent = function (e) { el.seen.push(e); return realDispatch.call(el, e); };
    return el;
  }
  {
    const env = {};
    const el = keyRecorder(env);
    Object.assign(env, buildEnv({ hit: el, active: el }));
    const codes = {};
    for (const key of ['Enter', 'Escape', 'Tab', 'Backspace', 'ArrowDown', 'a', '7', 'F5', 'Dead']) {
      el.seen.length = 0;
      env.doc.activeElement = el;
      await env.tools.keyPress({ key });
      codes[key] = el.seen.map((e) => e.keyCode + '/' + e.which).join(' ');
    }
    passAssertEqual(codes.Enter, '13/13 13/13', 'Enter keydown and keyup carry keyCode and which 13');
    passAssertEqual(codes.Escape, '27/27 27/27', 'Escape carries 27');
    passAssertEqual(codes.Tab.split(' ')[0], '9/9', 'Tab carries 9');
    passAssertEqual(codes.Backspace, '8/8 8/8', 'Backspace carries 8');
    passAssertEqual(codes.ArrowDown, '40/40 40/40', 'ArrowDown carries 40');
    passAssertEqual(codes.a, '65/65 65/65', 'a letter carries its uppercase code');
    passAssertEqual(codes['7'], '55/55 55/55', 'a digit carries its code');
    passAssertEqual(codes.F5, '116/116 116/116', 'a function key carries its code');
    passAssertEqual(codes.Dead, '0/0 0/0', 'a key with no legacy code carries 0');
  }
  {
    // An engine whose constructor ignores the legacy init members.
    const env = {};
    const el = keyRecorder(env);
    Object.assign(env, buildEnv({ hit: el, active: el }));
    class StrictKeyboardEvent {
      constructor(type, init) { this.type = type; this.key = init.key; this.defaultPrevented = false; }
      get keyCode() { return 0; }
      get which() { return 0; }
      preventDefault() {}
    }
    env.win.KeyboardEvent = StrictKeyboardEvent;
    await env.tools.keyPress({ key: 'Enter' });
    passAssertEqual(el.seen.map((e) => e.keyCode + '/' + e.which).join(' '), '13/13 13/13',
      'the code is pinned on the event when the constructor drops it');
  }

  console.log('\n=== 8. every fallback reports untrusted ===');
  for (const name of ['pointerClickAt', 'pointerDoubleClickAt', 'pointerClickAndHoldAt',
                      'pointerDrag', 'pointerDragVariableSpeed', 'wheelScrollAt', 'domInsertTextAt']) {
    passAssert(BLOCK.includes('tools.' + name) || BLOCK.includes(name), `${name} present in shipped block`);
  }
  passAssert(!/trusted:\s*true/.test(BLOCK), 'no fallback ever claims trusted:true');

  console.log('\n---');
  console.log('passed:', passed, 'failed:', failed);
  if (failed > 0) process.exit(1);
})().catch((e) => { console.error('TEST HARNESS ERROR:', e); process.exit(1); });
