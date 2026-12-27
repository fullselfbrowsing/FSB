'use strict';

// Enter reaches the page as a person's key press, so plain HTML forms submit.
//
//   - The keyboard emulator gives Enter its character ('\r') on keyDown:
//     without it Chrome delivers the key but never submits a form implicitly.
//     A shortcut (Ctrl, Meta or Alt held) stays a bare key.
//   - sendEnterKey (content/actions.js) sends Enter through the debugger path,
//     and sends one simulated Enter, with a warning, wherever that path cannot
//     run. Every branch sends Enter exactly once.
//   - press_enter inside a form succeeds only on the form's own signs (a submit
//     event, a new URL, the field gone, its value cleared); a focus change no
//     longer passes for a submission.
//   - search uses the same helper.
//   - Safari has no trusted keys (no chrome.debugger), so there keyPress
//     carries out what Enter does when the page left the simulated keydown
//     alone: a field of one line submits its form as HTML's implicit
//     submission does, and a focused button, link or summary is clicked.
//     Chrome's simulated Enter stays a bare event.
//
// The real-browser half (a plain form submits on press_enter and on press_key
// Enter) is in tests/browser-editing-actions.test.mjs.
//
// Node 20 compatible; binds no port.

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const repoRoot = path.resolve(__dirname, '..');
const ACTIONS = fs.readFileSync(path.join(repoRoot, 'extension/content/actions.js'), 'utf8');

function slice(startMarker, endMarker) {
  const start = ACTIONS.indexOf(startMarker);
  const end = ACTIONS.indexOf(endMarker, start);
  assert.ok(start >= 0 && end > start, `${startMarker} found`);
  return ACTIONS.slice(start, end);
}

// ---------------------------------------------------------------------------
// The emulator

function loadEmulator() {
  const sent = [];
  const previous = global.chrome;
  global.chrome = {
    debugger: {
      async attach() {},
      async detach() {},
      async sendCommand(_target, method, params) { sent.push({ method, params }); return {}; },
    },
  };
  delete require.cache[require.resolve('../extension/utils/keyboard-emulator.js')];
  const { KeyboardEmulator } = require('../extension/utils/keyboard-emulator.js');
  const emulator = new KeyboardEmulator();
  return { emulator, sent, restore() { global.chrome = previous; } };
}

test('the emulator sends Enter with its character on keyDown only', async () => {
  const { emulator, sent, restore } = loadEmulator();
  try {
    for (const key of ['Enter', 'NumpadEnter']) {
      sent.length = 0;
      const result = await emulator.pressKey(1, key, {});
      assert.equal(result.success, true, result.error);
      const [down, up] = sent.map((entry) => entry.params);
      assert.equal(down.type, 'keyDown');
      assert.equal(down.key, 'Enter');
      assert.equal(down.text, '\r', `${key} keyDown carries \\r`);
      assert.equal(up.type, 'keyUp');
      assert.equal(up.text, undefined, 'keyUp carries no text');
    }
    // Shift+Enter is still a line break, so it keeps the character.
    sent.length = 0;
    await emulator.pressKey(1, 'Enter', { shift: true });
    assert.equal(sent[0].params.text, '\r');
  } finally { restore(); }
});

test('a shortcut with Enter stays a bare key', async () => {
  const { emulator, sent, restore } = loadEmulator();
  try {
    for (const modifiers of [{ ctrl: true }, { meta: true }, { alt: true }]) {
      sent.length = 0;
      await emulator.pressKey(1, 'Enter', modifiers);
      assert.equal(sent[0].params.type, 'keyDown');
      assert.equal(sent[0].params.text, undefined, JSON.stringify(modifiers));
    }
    // Other keys are as they were.
    sent.length = 0;
    await emulator.pressKey(1, 'Escape', {});
    assert.equal(sent[0].params.text, undefined);
    sent.length = 0;
    await emulator.pressKey(1, 'a', {});
    assert.equal(sent[0].params.text, 'a');
  } finally { restore(); }
});

test('in Safari the emulator refuses with capability_unavailable, so the content script can stand in', async () => {
  const { emulator, restore } = loadEmulator();
  const previous = global.FsbPlatform;
  try {
    global.FsbPlatform = { caps: { cdp: false } };
    const result = await emulator.pressKey(1, 'Enter', {});
    assert.equal(result.success, false);
    assert.equal(result.code, 'capability_unavailable');
    assert.equal(result.keyDownDispatched, false);
    global.FsbPlatform = { caps: { cdp: false }, unavailable: (feature) => Object.assign(new Error(`capability_unavailable: ${feature}`), { code: 'capability_unavailable' }) };
    const typed = await emulator.pressKey(1, 'a', {});
    assert.equal(typed.code, 'capability_unavailable');
    assert.match(typed.error, /chrome\.debugger/);
  } finally {
    if (previous === undefined) delete global.FsbPlatform; else global.FsbPlatform = previous;
    restore();
  }
});

// ---------------------------------------------------------------------------
// Enter's default action where there are no trusted keys

const DEFAULT_ACTIONS = () => slice('  // What the browser would do for a key the page left alone',
  '  // Where Tab, or Shift+Tab, goes from');

// A form with the controls described; clicks and submissions land in events.
function fakeForm(controls, { images = [] } = {}) {
  const events = [];
  const form = { tagName: 'FORM', elements: [], requestSubmit() { events.push('requestSubmit'); } };
  const all = [];
  const make = ([tagName, type, id, extra = {}]) => {
    const el = { tagName, type, id, form, disabled: false, readOnly: false,
      click() { events.push(`click:${id}`); },
      hasAttribute: (name) => name === 'href' && !!extra.href,
      compareDocumentPosition: (other) => (all.indexOf(other) > all.indexOf(el) ? 4 : 2),
      ...extra };
    all.push(el);
    return el;
  };
  const els = controls.map(make);
  const imageEls = images.map(make);
  form.elements = els;
  form.querySelectorAll = (selector) => (selector === 'input[type="image"]' ? imageEls : []);
  const byId = Object.fromEntries([...els, ...imageEls].map((el) => [el.id, el]));
  return { form, events, byId };
}

function loadDefaults() {
  return vm.runInNewContext(`${DEFAULT_ACTIONS()}\n({ _fsbKeyDefaultAction, _fsbEnterDefaultAction })`, { document: {} });
}

test('Enter in a field clicks the form\'s first submit button, once', () => {
  const { _fsbKeyDefaultAction } = loadDefaults();
  const { events, byId } = fakeForm([['INPUT', 'text', 'q'], ['INPUT', 'email', 'mail'], ['BUTTON', 'button', 'help'],
    ['BUTTON', 'submit', 'go'], ['INPUT', 'submit', 'later']]);
  assert.equal(_fsbKeyDefaultAction('Enter', byId.q, { enter: true }), 'submit');
  assert.deepEqual(events, ['click:go']);
});

test('Enter in the only field of a form with no submit button submits the form', () => {
  const { _fsbKeyDefaultAction } = loadDefaults();
  const { events, byId } = fakeForm([['INPUT', 'search', 'q'], ['INPUT', 'checkbox', 'safe'], ['INPUT', 'hidden', 'token']]);
  assert.equal(_fsbKeyDefaultAction('Enter', byId.q, { enter: true }), 'submit');
  assert.deepEqual(events, ['requestSubmit']);
});

test('Enter with two fields and no submit button, or a disabled first button, does nothing', () => {
  const { _fsbKeyDefaultAction } = loadDefaults();
  const two = fakeForm([['INPUT', 'text', 'user'], ['INPUT', 'password', 'pass']]);
  assert.equal(_fsbKeyDefaultAction('Enter', two.byId.user, { enter: true }), null);
  assert.deepEqual(two.events, []);
  const disabled = fakeForm([['INPUT', 'text', 'q'], ['BUTTON', 'submit', 'go', { disabled: true }], ['BUTTON', 'submit', 'other']]);
  assert.equal(_fsbKeyDefaultAction('Enter', disabled.byId.q, { enter: true }), null);
  assert.deepEqual(disabled.events, [], 'as in a browser: the default button is the first, and it is disabled');
});

test('an image button outside form.elements is still the default button', () => {
  const { _fsbKeyDefaultAction } = loadDefaults();
  const { events, byId } = fakeForm([['INPUT', 'text', 'q']], { images: [['INPUT', 'image', 'map']] });
  assert.equal(_fsbKeyDefaultAction('Enter', byId.q, { enter: true }), 'submit');
  assert.deepEqual(events, ['click:map']);
});

test('Enter clicks a focused button, link or summary, and leaves text areas and editable text alone', () => {
  const { _fsbKeyDefaultAction } = loadDefaults();
  const { events, byId } = fakeForm([['BUTTON', 'button', 'menu'], ['A', undefined, 'link', { href: '/next' }],
    ['A', undefined, 'anchor'], ['SUMMARY', undefined, 'more'], ['TEXTAREA', 'textarea', 'notes'],
    ['DIV', undefined, 'editor', { isContentEditable: true }], ['INPUT', 'text', 'ro', { readOnly: true }],
    ['INPUT', 'submit', 'send']]);
  for (const id of ['menu', 'link', 'more', 'send']) assert.equal(_fsbKeyDefaultAction('Enter', byId[id], { enter: true }), 'click', id);
  for (const id of ['anchor', 'notes', 'editor', 'ro']) assert.equal(_fsbKeyDefaultAction('Enter', byId[id], { enter: true }), null, id);
  assert.deepEqual(events, ['click:menu', 'click:link', 'click:more', 'click:send']);
});

test('without the no-trusted-keys flag Enter has no default action, as in Chrome', () => {
  const { _fsbKeyDefaultAction } = loadDefaults();
  const { events, byId } = fakeForm([['INPUT', 'text', 'q'], ['BUTTON', 'submit', 'go']]);
  assert.equal(_fsbKeyDefaultAction('Enter', byId.q, {}), null);
  assert.equal(_fsbKeyDefaultAction('Enter', byId.q, { enter: false }), null);
  assert.deepEqual(events, []);
});

// keyPress's fallback: the trusted path answers `answer`.
const KEY_PRESS = () => slice('  keyPress: async (params) => {', '  // Press a sequence of keys');

function loadKeyPress({ answer, prevent = false }) {
  const { form, events, byId } = fakeForm([['INPUT', 'text', 'q'], ['BUTTON', 'submit', 'go']]);
  const field = byId.q;
  field.focus = () => {};
  field.dispatchEvent = (event) => {
    events.push(event.type);
    if (event.type === 'keydown' && prevent) event.defaultPrevented = true;
  };
  const context = {
    chrome: { runtime: { sendMessage: async () => answer } },
    document: { activeElement: field, querySelector: () => null },
    _fsbDeepActiveElement: () => field,
    _fsbComposedParent: () => null,
    _fsbKeyEvent: (type, init) => ({ ...init, type, defaultPrevented: false }),
    logger: { logRecovery() {}, warn() {} },
    FSB: { sessionId: null },
  };
  const tools = vm.runInNewContext(`${DEFAULT_ACTIONS()}\n({${KEY_PRESS()}})`, context);
  return { keyPress: tools.keyPress, events, form };
}

const SAFARI_REFUSAL = { success: false, code: 'capability_unavailable',
  error: 'capability_unavailable: chrome.debugger is not supported on this platform',
  result: { success: false, code: 'capability_unavailable', keyDownDispatched: false } };

test('in Safari press_key Enter in a form field submits through the default button, between keydown and keyup', async () => {
  const { keyPress, events } = loadKeyPress({ answer: SAFARI_REFUSAL });
  const result = await keyPress({ key: 'Enter', useDebuggerAPI: true });
  assert.equal(result.success, true);
  assert.equal(result.method, 'domEvents');
  assert.equal(result.defaultAction, 'submit');
  assert.deepEqual(events, ['keydown', 'click:go', 'keyup']);
});

test('in Safari a page that cancels the simulated keydown, or Shift held, keeps Enter to itself', async () => {
  const cancelled = loadKeyPress({ answer: SAFARI_REFUSAL, prevent: true });
  assert.equal((await cancelled.keyPress({ key: 'Enter' })).defaultAction, null);
  assert.deepEqual(cancelled.events, ['keydown', 'keyup']);
  const shifted = loadKeyPress({ answer: SAFARI_REFUSAL });
  assert.equal((await shifted.keyPress({ key: 'Enter', shiftKey: true })).defaultAction, null);
  assert.deepEqual(shifted.events, ['keydown', 'keyup']);
});

test('Chrome\'s fallback after any other refusal still sends a bare simulated Enter', async () => {
  const { keyPress, events } = loadKeyPress({ answer: { success: false, error: 'Failed to attach debugger' } });
  const result = await keyPress({ key: 'Enter' });
  assert.equal(result.defaultAction, null);
  assert.equal(result.degraded, true);
  assert.deepEqual(events, ['keydown', 'keyup']);
});

// ---------------------------------------------------------------------------
// sendEnterKey

const HELPER = () => slice('const SIMULATED_ENTER_WARNING', '// Google Sheets signed-in-tab UI transport');

class FakeKeyboardEvent {
  constructor(type, options) { this.type = type; Object.assign(this, options); }
}

// A page with one field. keyPress(params) answers tools.keyPress; it runs with
// the page so it can fire a submit event or change the field.
function makePage({ inForm = true, value = 'hello', focusable = true, topFrame = true, messaging = true, keyPress } = {}) {
  const listeners = [];
  const doc = {
    activeElement: null,
    addEventListener(type, fn) { listeners.push({ type, fn }); },
    removeEventListener(type, fn) { const i = listeners.findIndex((l) => l.type === type && l.fn === fn); if (i >= 0) listeners.splice(i, 1); },
    fire(type) { for (const l of listeners.slice()) if (l.type === type) l.fn({ type }); },
    listenerCount: () => listeners.length,
  };
  const body = { tagName: 'BODY' };
  doc.activeElement = body;
  const simulated = [];
  const form = { tagName: 'FORM' };
  const field = {
    tagName: 'INPUT',
    value,
    isConnected: true,
    closest(selector) { return selector === 'form' && inForm ? form : null; },
    focus() { if (focusable) doc.activeElement = field; },
    dispatchEvent(event) { simulated.push(event.type); },
  };
  const location = { href: 'https://shop.example/checkout' };
  const window = { location };
  window.top = topFrame ? window : {};
  const keyPresses = [];
  const tools = {
    async keyPress(params) {
      keyPresses.push(params);
      return keyPress ? keyPress({ doc, field, location, simulated }) : { success: true, method: 'debuggerAPI' };
    },
  };
  const chrome = messaging ? { runtime: { sendMessage() {} } } : {};
  return { doc, field, form, location, window, tools, chrome, simulated, keyPresses };
}

function loadHelper(page) {
  const context = {
    document: page.doc,
    window: page.window,
    chrome: page.chrome,
    tools: page.tools,
    KeyboardEvent: FakeKeyboardEvent,
  };
  return vm.runInNewContext(`${HELPER()}\n({ sendEnterKey, SIMULATED_ENTER_WARNING })`, context);
}

test('sendEnterKey sends a trusted Enter through the debugger path', async () => {
  const page = makePage();
  const { sendEnterKey } = loadHelper(page);
  page.field.focus();
  const sent = await sendEnterKey(page.field);
  assert.deepEqual({ ...sent }, { trusted: true });
  assert.deepEqual(page.keyPresses.map((p) => ({ ...p })), [{ key: 'Enter', useDebuggerAPI: true }]);
  assert.deepEqual(page.simulated, [], 'no simulated events on top');
});

test('sendEnterKey sends one simulated Enter, with a warning, where the debugger path cannot run', async () => {
  for (const [label, options] of [
    ['no extension messaging', { messaging: false }],
    ['a subframe', { topFrame: false }],
    ['an element that cannot take the focus', { focusable: false }],
  ]) {
    const page = makePage(options);
    const { sendEnterKey, SIMULATED_ENTER_WARNING } = loadHelper(page);
    page.field.focus();
    const sent = await sendEnterKey(page.field);
    assert.equal(sent.trusted, false, label);
    assert.equal(sent.warning, SIMULATED_ENTER_WARNING, label);
    assert.deepEqual(page.simulated, ['keydown', 'keyup'], `${label}: one simulated Enter`);
    assert.equal(page.keyPresses.length, 0, `${label}: the debugger path is not tried`);
  }
});

test('sendEnterKey adds nothing when keyPress already fell back to simulated events', async () => {
  const page = makePage({
    keyPress: ({ simulated }) => { simulated.push('keydown', 'keyup'); return { success: true, method: 'domEvents', trusted: false, degraded: true }; },
  });
  const { sendEnterKey, SIMULATED_ENTER_WARNING } = loadHelper(page);
  page.field.focus();
  const sent = await sendEnterKey(page.field);
  assert.equal(sent.trusted, false);
  assert.equal(sent.warning, SIMULATED_ENTER_WARNING);
  assert.deepEqual(page.simulated, ['keydown', 'keyup'], 'only the events keyPress sent');
});

test('sendEnterKey gives no warning when keyPress carried out Enter itself', async () => {
  for (const defaultAction of ['submit', 'click']) {
    const page = makePage({ keyPress: () => ({ success: true, method: 'domEvents', trusted: false, degraded: true, defaultAction }) });
    const { sendEnterKey } = loadHelper(page);
    page.field.focus();
    const sent = await sendEnterKey(page.field);
    assert.deepEqual({ ...sent }, { trusted: false, defaultAction });
    assert.equal(page.keyPresses.length, 1, 'one Enter');
    assert.deepEqual(page.simulated, []);
  }
});

test('sendEnterKey hands back an unknown outcome untouched and sends nothing more', async () => {
  const unknown = { success: false, outcome: 'unknown', mayHaveExecuted: true, key: 'Enter', error: 'The key may have reached the page. Inspect its effect before retrying.' };
  const page = makePage({ keyPress: () => unknown });
  const { sendEnterKey } = loadHelper(page);
  page.field.focus();
  const sent = await sendEnterKey(page.field);
  assert.equal(sent.unknown, unknown);
  assert.deepEqual(page.simulated, []);
});

test('sendEnterKey simulates once in a background tab the debugger may not reach, as before', async () => {
  const refusal = { success: false, code: 'TAB_NOT_FOREGROUND', outcome: 'failed', mayHaveExecuted: false,
    error: 'Native keyboard and mouse input requires the tab in the foreground. Use switch_tab with active:true, then retry.' };
  const page = makePage({ keyPress: () => refusal });
  const { sendEnterKey, SIMULATED_ENTER_WARNING } = loadHelper(page);
  page.field.focus();
  const sent = await sendEnterKey(page.field);
  assert.equal(sent.trusted, false);
  assert.ok(sent.warning.startsWith(SIMULATED_ENTER_WARNING));
  assert.match(sent.warning, /switch_tab with active:true/);
  assert.deepEqual(page.simulated, ['keydown', 'keyup']);

  // Any other refusal that sent nothing also simulates once.
  const other = makePage({ keyPress: () => ({ success: false, error: 'No target element' }) });
  const helper = loadHelper(other);
  other.field.focus();
  assert.equal((await helper.sendEnterKey(other.field)).trusted, false);
  assert.deepEqual(other.simulated, ['keydown', 'keyup']);
});

// ---------------------------------------------------------------------------
// press_enter

const PRESS_ENTER = () => slice('  pressEnter: async (params) => {', '  // Move mouse to coordinates (simulated)');

// lateEffect stands for the rest of the settle window an action gets with
// adaptive waits (content/actions.js fsbAwaitLateEffect): each call is one
// more look at the page; false means there is nothing left to wait for, as
// it always is without adaptive waits.
// onPage says whether the Enter's effect shows on the page (fsbEffectReached,
// tests/mcp-action-settle.test.js); without it, only its own signs do.
function loadPressEnter(page, { verified = true, lateEffect = async () => false, onPage = () => true } = {}) {
  const recorded = [];
  const context = {
    document: page.doc,
    window: page.window,
    chrome: page.chrome,
    tools: page.tools,
    KeyboardEvent: FakeKeyboardEvent,
    FSB: {
      querySelectorWithShadow: (selector) => (selector === '#field' ? page.field : null),
      smartEnsureReady: async () => ({ ready: true, scrolled: false }),
    },
    captureActionState: () => ({}),
    // The pinned rule table counts a focus change, which every press_enter makes.
    verifyActionEffect: () => ({ verified, reason: verified ? 'focusChanged' : 'none', changes: { focusChanged: verified } }),
    waitForPageStability: async () => {},
    fsbAwaitLateEffect: lateEffect,
    fsbEffectReached: () => onPage(),
    actionRecorder: { record(...args) { recorded.push(args); } },
    captureElementDetails: () => ({}),
    diagnoseElementFailure: () => null,
    buildFailureReport: (action, selector, element, error) => ({ success: false, error }),
  };
  const tools = vm.runInNewContext(`${HELPER()}\n({${PRESS_ENTER()}})`, context);
  return { pressEnter: tools.pressEnter, recorded };
}

test('press_enter in a form succeeds on a submit event', async () => {
  const page = makePage({ keyPress: ({ doc }) => { doc.fire('submit'); return { success: true, method: 'debuggerAPI' }; } });
  const { pressEnter } = loadPressEnter(page);
  const result = await pressEnter({ selector: '#field' });
  assert.equal(result.success, true, result.error);
  assert.equal(result.hadEffect, true);
  assert.equal(result.isInsideForm, true);
  assert.equal(result.warning, undefined, 'a trusted Enter carries no warning');
  assert.equal(page.doc.listenerCount(), 0, 'the submit listener is removed');
});

test('in Safari press_enter in a form succeeds on the submit Enter carried out, with no warning', async () => {
  const page = makePage({ keyPress: ({ doc }) => {
    doc.fire('submit');
    return { success: true, method: 'domEvents', trusted: false, degraded: true, defaultAction: 'submit' };
  } });
  const { pressEnter } = loadPressEnter(page, { verified: false });
  const result = await pressEnter({ selector: '#field' });
  assert.equal(result.success, true, result.error);
  assert.equal(result.hadEffect, true);
  assert.equal(result.warning, undefined);
});

test('press_enter in a form succeeds on a new URL, a removed field or a cleared value', async () => {
  const signs = {
    'a new URL': ({ location }) => { location.href = 'https://shop.example/thanks'; },
    'a removed field': ({ field }) => { field.isConnected = false; },
    'a cleared value': ({ field }) => { field.value = ''; },
  };
  for (const [label, act] of Object.entries(signs)) {
    const page = makePage({ keyPress: (ctx) => { act(ctx); return { success: true, method: 'debuggerAPI' }; } });
    const { pressEnter } = loadPressEnter(page, { verified: false });
    const result = await pressEnter({ selector: '#field' });
    assert.equal(result.success, true, `${label}: ${result.error}`);
    assert.equal(result.hadEffect, true, label);
  }
});

test('press_enter in a form that did not submit is not reported as verified', async () => {
  const page = makePage();
  const { pressEnter } = loadPressEnter(page, { verified: true });
  const result = await pressEnter({ selector: '#field' });
  assert.equal(result.success, false);
  assert.equal(result.outcome, 'unknown');
  assert.equal(result.mayHaveExecuted, true);
  assert.equal(result.error, 'Enter was dispatched but submission could not be confirmed. Inspect the page before retrying.');
  assert.equal(page.keyPresses.length, 1, 'Enter was sent once');
  assert.equal(page.doc.listenerCount(), 0);
});

test('with adaptive waits press_enter in a form looks again, and succeeds on a sign that came late', async () => {
  const page = makePage();
  let looks = 0;
  // The form's answer clears the field after the action's short wait.
  const lateEffect = async () => { looks++; page.field.value = ''; return true; };
  const { pressEnter } = loadPressEnter(page, { verified: false, lateEffect });
  const result = await pressEnter({ selector: '#field' });
  assert.equal(result.success, true, result.error);
  assert.equal(result.hadEffect, true);
  assert.equal(looks, 1, 'it stops looking once the sign is there');
  assert.equal(page.keyPresses.length, 1, 'Enter was sent once');
});

test('with adaptive waits press_enter in a form succeeds on a submit event that came late', async () => {
  const page = makePage();
  let looks = 0;
  // The form checks its fields with the server first, then submits by fetch:
  // the page stays, and the field keeps its text.
  const lateEffect = async () => { looks++; page.doc.fire('submit'); return looks <= 2; };
  const { pressEnter } = loadPressEnter(page, { verified: false, lateEffect });
  const result = await pressEnter({ selector: '#field' });
  assert.equal(result.success, true, result.error);
  assert.equal(looks, 1);
  assert.equal(page.keyPresses.length, 1, 'Enter was sent once');
  assert.equal(page.doc.listenerCount(), 0, 'the submit listener is removed');
});

test('with adaptive waits press_enter in a form that never submits looks until the window ends', async () => {
  const page = makePage();
  let looks = 0;
  const lateEffect = async () => ++looks <= 2;
  const { pressEnter } = loadPressEnter(page, { verified: true, lateEffect });
  const result = await pressEnter({ selector: '#field' });
  assert.equal(result.outcome, 'unknown');
  assert.equal(result.mayHaveExecuted, true);
  assert.equal(looks, 3, 'two more looks, then the window had ended');
  assert.equal(page.keyPresses.length, 1, 'Enter was sent once');
  assert.equal(page.doc.listenerCount(), 0);
});

test('press_enter that already saw its sign and its effect on the page does not look again', async () => {
  let looks = 0;
  const lateEffect = async () => { looks++; return true; };
  const submitted = makePage({ keyPress: ({ doc }) => { doc.fire('submit'); return { success: true, method: 'debuggerAPI' }; } });
  assert.equal((await loadPressEnter(submitted, { lateEffect }).pressEnter({ selector: '#field' })).success, true);
  const outside = makePage({ inForm: false });
  assert.equal((await loadPressEnter(outside, { verified: false, lateEffect }).pressEnter({ selector: '#field' })).success, true);
  assert.equal(looks, 0);
});

test('with adaptive waits press_enter looks on until its effect is on the page, in a form or not', async () => {
  // A chat box that shows the message once its server has taken it: the focus
  // the Enter brought, or the submit, is no news of that.
  for (const inForm of [true, false]) {
    let looks = 0;
    const page = makePage({ inForm, keyPress: ({ doc }) => { if (inForm) doc.fire('submit'); return { success: true, method: 'debuggerAPI' }; } });
    const { pressEnter } = loadPressEnter(page, { lateEffect: async () => ++looks <= 5, onPage: () => looks >= 2 });
    assert.equal((await pressEnter({ selector: '#field' })).success, true);
    assert.equal(looks, 2, 'it stops looking once the page shows it');
    // One that never shows there is looked for until the window ends, and
    // judged as it was.
    let more = 0;
    const silent = makePage({ inForm, keyPress: ({ doc }) => { if (inForm) doc.fire('submit'); return { success: true, method: 'debuggerAPI' }; } });
    const result = await loadPressEnter(silent, { lateEffect: async () => ++more <= 2, onPage: () => false }).pressEnter({ selector: '#field' });
    assert.equal(result.success, true);
    assert.equal(more, 3);
    assert.equal(silent.keyPresses.length, 1, 'Enter was sent once');
  }
});

test('press_enter outside a form keeps the verification it had', async () => {
  for (const verified of [true, false]) {
    const page = makePage({ inForm: false });
    const { pressEnter } = loadPressEnter(page, { verified });
    const result = await pressEnter({ selector: '#field' });
    assert.equal(result.success, true);
    assert.equal(result.hadEffect, verified);
    assert.equal(result.isInsideForm, false);
  }
});

test('press_enter carries the warning of a simulated Enter and returns an unknown outcome as it is', async () => {
  const simulated = makePage({ inForm: false, messaging: false });
  const first = await loadPressEnter(simulated).pressEnter({ selector: '#field' });
  assert.equal(first.success, true);
  assert.match(first.warning, /simulated key event/);
  assert.deepEqual(simulated.simulated, ['keydown', 'keyup']);

  const unknown = { success: false, outcome: 'unknown', mayHaveExecuted: true, key: 'Enter', error: 'The key dispatch lost its response. Inspect the page before retrying.' };
  const lost = makePage({ keyPress: () => unknown });
  const { pressEnter, recorded } = loadPressEnter(lost);
  const second = await pressEnter({ selector: '#field' });
  assert.equal(second, unknown, 'the same result object');
  assert.equal(lost.keyPresses.length, 1, 'and no second Enter from another selector');
  assert.equal(recorded.length, 0);
  assert.equal(lost.doc.listenerCount(), 0);
});

// ---------------------------------------------------------------------------
// search

const SITE_SEARCH = () => slice('  siteSearch: async (params) => {', '  // Wait for element to appear');

test('search submits with the same Enter helper', async () => {
  for (const trusted of [true, false]) {
    const page = makePage({
      messaging: trusted,
      keyPress: ({ location }) => { location.href = 'https://shop.example/search?q=mug'; return { success: true, method: 'debuggerAPI' }; },
    });
    page.field.click = () => {};
    const context = {
      document: page.doc,
      window: page.window,
      chrome: page.chrome,
      tools: page.tools,
      KeyboardEvent: FakeKeyboardEvent,
      Event: class { constructor(type) { this.type = type; } },
      FSB: { smartEnsureReady: async () => ({ ready: true }) },
      detectSiteSearchInput: () => ({ element: page.field, tier: 1, selector: '#field' }),
      setTimeout: (callback) => { callback(); return 0; },
      waitForPageStability: async () => {},
    };
    const tools = vm.runInNewContext(`${HELPER()}\n({${SITE_SEARCH()}})`, context);
    const result = await tools.siteSearch({ query: 'mug' });
    if (trusted) {
      assert.equal(result.success, true, result.error);
      assert.equal(result.url, 'https://shop.example/search?q=mug');
      assert.equal(result.warning, undefined);
      assert.deepEqual(page.simulated.filter((type) => type.startsWith('key')), [], 'no simulated Enter');
      assert.equal(page.keyPresses.length, 1);
    } else {
      // Simulated Enter on a plain form: the URL stays, so the outcome is unknown, with the warning.
      assert.equal(result.outcome, 'unknown');
      assert.match(result.warning, /simulated key event/);
      assert.deepEqual(page.simulated.filter((type) => type.startsWith('key')), ['keydown', 'keyup']);
    }
  }
});

test('search finds its box again when the page swaps it after the focus', async () => {
  for (const carried of [false, true]) {
    const replacement = {
      tagName: 'INPUT',
      value: carried ? 'mug' : '',
      isConnected: true,
      events: [],
      closest: () => null,
      focus() { page.doc.activeElement = replacement; },
      dispatchEvent(event) { replacement.events.push(event.type); },
    };
    const page = makePage({
      // The trusted Enter reaches whatever holds the focus.
      keyPress: ({ doc, location }) => {
        if (doc.activeElement === replacement && replacement.value === 'mug') location.href = 'https://shop.example/search?q=mug';
        return { success: true, method: 'debuggerAPI' };
      },
    });
    // Focusing the first box makes the page replace it, as Wikipedia's search box does.
    page.field.focus = () => { page.field.isConnected = false; page.doc.activeElement = replacement; };
    page.field.click = () => {};
    const context = {
      document: page.doc,
      window: page.window,
      chrome: page.chrome,
      tools: page.tools,
      KeyboardEvent: FakeKeyboardEvent,
      Event: class { constructor(type) { this.type = type; } },
      FSB: { smartEnsureReady: async () => ({ ready: true }) },
      detectSiteSearchInput: () => ({ element: page.field.isConnected ? page.field : replacement, tier: 1, selector: 'input[type="search"]' }),
      setTimeout: (callback) => { callback(); return 0; },
      waitForPageStability: async () => {},
    };
    const tools = vm.runInNewContext(`${HELPER()}\n({${SITE_SEARCH()}})`, context);
    const result = await tools.siteSearch({ query: 'mug' });
    const label = carried ? 'query carried over' : 'query lost';
    assert.equal(result.success, true, `${label}: ${result.error}`);
    assert.equal(result.url, 'https://shop.example/search?q=mug', label);
    assert.deepEqual(replacement.events, carried ? [] : ['input'], `${label}: the query is in the new box`);
    assert.equal(page.keyPresses.length, 1, label);
    assert.deepEqual(page.simulated.filter((type) => type.startsWith('key')), [], `${label}: no simulated Enter on the old box`);
  }
});

test('the suite runs once in the npm test chain and the refinements command list', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(repoRoot, 'package.json'), 'utf8'));
  const command = 'node tests/enter-submits-forms.test.js';
  assert.equal(pkg.scripts.test.split(' && ').filter((cmd) => cmd === command).length, 1);
  const contract = fs.readFileSync(path.join(repoRoot, 'tests/delegation-phase-contract.test.js'), 'utf8');
  assert.equal(contract.split(`'${command}',`).length - 1, 1);
});
