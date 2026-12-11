'use strict';

// JavaScript dialogs in FSB-controlled tabs (extension/utils/dialog-watch.js).
//
// Part 1 drives the watch against a fake chrome.debugger. Chrome's
// Page.javascriptDialogOpening is kept per tab until the dialog closes or the
// tab navigates, crashes, detaches or closes. A call on a tab with an open
// dialog is refused at once and told how to answer it. press_key Enter or
// Escape and press_enter answer it with Page.handleJavaScriptDialog,
// insert_text gives a prompt its reply, and no result shows that reply back.
// An action that opens a dialog ends as soon as it opens. close_tab leaves a
// page that asks "Leave site?". A navigation a dialog holds is reported as
// one that has not happened.
//
// Part 2 checks that FSB turns the Page domain on as soon as it holds a tab:
// Chrome reports a dialog only to a session that had it on before.
//
// Part 3 drives the dispatcher. The change report leaves a blocked page alone
// and names the dialog the action opened. navigate, refresh and go_back
// report "Leave site?" instead of waiting it out. The screenshot, snapshot
// and capability routes refuse a blocked tab.
//
// Part 4 loads the real bridge client in a vm and routes mcp:execute-action
// through _handleMessage: refusals, answers and early returns reach the host,
// nothing is sent to a blocked page, and the read and vault tools refuse a
// blocked tab too.
//
// Node 20 compatible; binds no port.

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const repoRoot = path.resolve(__dirname, '..');
const read = (relative) => fs.readFileSync(path.join(repoRoot, relative), 'utf8');

const CART = 'https://shop.example/cart';
const ORDER = 'https://shop.example/orders/42';
const ALERT_HINT = 'press_key Enter or press_key Escape closes it.';
const CONFIRM_HINT = 'press_key Enter accepts it (OK), and press_key Escape dismisses it (Cancel).';
const PROMPT_HINT = 'insert_text sets the reply, press_key Enter accepts the prompt, and press_key Escape dismisses it.';
const LEAVE_HINT = 'press_key Enter leaves the page, losing changes it did not save, and press_key Escape stays on it.';

function event() {
  const listeners = new Set();
  return {
    addListener(fn) { listeners.add(fn); },
    removeListener(fn) { listeners.delete(fn); },
    hasListener(fn) { return listeners.has(fn); },
    emit(...args) { for (const fn of [...listeners]) fn(...args); },
    listeners,
  };
}

const tick = () => new Promise((resolve) => setImmediate(resolve));

// A browser with an FSB tab (7) that has a debugger session. cdp decides what
// a debugger command answers; by default every command succeeds. Each call
// loads a fresh watch on it, as the service worker does at startup.
function makeBrowser({ cdp } = {}) {
  const calls = { cdp: [], scripts: [], sent: [] };
  const page = { url: CART, title: 'Cart - Shop' };
  const chrome = {
    debugger: {
      onEvent: event(),
      onDetach: event(),
      async sendCommand(target, method, params) {
        calls.cdp.push({ tabId: target.tabId, method, params: params ? { ...params } : {} });
        return cdp ? cdp(method, params, target) : {};
      },
    },
    tabs: {
      onRemoved: event(),
      async get(id) { return { id, url: page.url, title: page.title, status: 'complete', active: false, windowId: 1 }; },
    },
    webNavigation: {
      onCommitted: event(),
      onReferenceFragmentUpdated: event(),
      onHistoryStateUpdated: event(),
      onErrorOccurred: event(),
    },
    scripting: {
      async executeScript({ func }) {
        calls.scripts.push(func.name);
        if (func.name === '_fsbHarvestStartInPage') return [{ result: { ok: true, beforeState: { url: page.url } } }];
        return [{ result: null }];
      },
    },
  };
  global.chrome = chrome;
  const file = require.resolve('../extension/utils/dialog-watch.js');
  delete require.cache[file];
  const watch = require(file);
  // Chrome's Page.javascriptDialogOpening on a tab.
  const openDialog = (type, message = '', { tabId = 7, defaultPrompt = '' } = {}) => {
    chrome.debugger.onEvent.emit({ tabId }, 'Page.javascriptDialogOpening',
      { url: page.url, message, type, hasBrowserHandler: true, defaultPrompt });
  };
  return { chrome, calls, page, watch, openDialog };
}

// The dispatcher reads chrome and the watch from the global at call time.
makeBrowser();
global.automationLogger = { debug() {}, info() {}, warn() {}, error() {}, logActionExecution() {} };
const dispatcher = require('../extension/ws/mcp-tool-dispatcher.js');
const toolRoutes = dispatcher.MCP_PHASE199_TOOL_ROUTES;
const messageRoutes = dispatcher.MCP_PHASE199_MESSAGE_ROUTES;

// As JSON carries it; also drops a vm realm's prototypes before a deepEqual.
function plain(value) {
  return JSON.parse(JSON.stringify(value));
}

// ---------------------------------------------------------------------------
// Part 1: the watch

test('a dialog Chrome reports is kept for its tab until it goes away', () => {
  const b = makeBrowser();
  const { watch, openDialog, chrome } = b;
  assert.equal(watch.current(7), null);

  openDialog('alert', 'Saved.');
  assert.deepEqual(watch.current(7), { type: 'alert', message: 'Saved.' });
  assert.equal(watch.current(8), null, 'only on its own tab');

  // Whitespace collapses and long text is cut; never the page URL.
  openDialog('confirm', `  Delete\n\n${'x'.repeat(300)}  `);
  const long = watch.current(7);
  assert.equal(long.type, 'confirm');
  assert.equal(long.message.length, 200);
  assert.ok(long.message.startsWith('Delete xxx'));
  assert.ok(long.message.endsWith('…'));
  assert.deepEqual(Object.keys(long), ['type', 'message']);

  openDialog('prompt', 'Name?', { defaultPrompt: 'Guest' });
  assert.deepEqual(watch.current(7), { type: 'prompt', message: 'Name?', defaultPrompt: 'Guest' });

  openDialog('something-new', 'Hi');
  assert.equal(watch.current(7).type, 'alert', 'an unknown type reads as an alert');

  chrome.debugger.onEvent.emit({ tabId: 7 }, 'Page.javascriptDialogClosed', { result: true, userInput: '' });
  assert.equal(watch.current(7), null, 'closed');

  openDialog('alert', 'Saved.');
  chrome.debugger.onEvent.emit({ tabId: 7 }, 'Page.frameNavigated', { frame: { id: 'child', parentId: 'main', url: ORDER } });
  assert.notEqual(watch.current(7), null, 'a frame inside the page navigating leaves it');
  chrome.debugger.onEvent.emit({ tabId: 7 }, 'Page.frameNavigated', { frame: { id: 'main', url: ORDER } });
  assert.equal(watch.current(7), null, 'a new document in the main frame takes it');

  openDialog('alert', 'Saved.');
  chrome.debugger.onEvent.emit({ tabId: 7 }, 'Inspector.targetCrashed', {});
  assert.equal(watch.current(7), null, 'crashed');

  openDialog('alert', 'Saved.');
  chrome.debugger.onDetach.emit({ tabId: 7 }, 'target_closed');
  assert.equal(watch.current(7), null, 'detached');

  openDialog('alert', 'Saved.');
  chrome.tabs.onRemoved.emit(7, { windowId: 1 });
  assert.equal(watch.current(7), null, 'tab closed');

  chrome.debugger.onEvent.emit({ extensionId: 'x' }, 'Page.javascriptDialogOpening', { type: 'alert', message: 'No tab' });
  chrome.debugger.onEvent.emit({ tabId: 7 }, 'Network.requestWillBeSent', {});
  assert.equal(watch.current(7), null, 'other events change nothing');
});

test('enable turns the Page domain on, and gives up after a second', async () => {
  const b = makeBrowser();
  assert.equal(await b.watch.enable(7), true);
  assert.deepEqual(b.calls.cdp, [{ tabId: 7, method: 'Page.enable', params: {} }]);

  const failing = makeBrowser({ cdp: async () => { throw new Error('No tab with given id 7.'); } });
  assert.equal(await failing.watch.enable(7), false);

  // A dialog that opened before FSB held the tab keeps Page.enable waiting.
  const held = makeBrowser({ cdp: () => new Promise(() => {}) });
  const started = Date.now();
  assert.equal(await held.watch.enable(7), false);
  const elapsed = Date.now() - started;
  assert.ok(elapsed >= 900 && elapsed < 2500, `gave up after about a second (${elapsed} ms)`);
});

test('a dialog kept from before a session is dropped once Page.enable answers', async () => {
  // FSB's own detach fires no onDetach, so a dialog that closed while FSB held
  // no session is still kept. Page.enable answers only while no dialog is open.
  const b = makeBrowser();
  b.openDialog('alert', 'Saved.');
  b.watch.refusal(7, 'click');
  assert.equal(await b.watch.enable(7), true);
  assert.equal(b.watch.current(7), null, 'the kept dialog is dropped');
  assert.deepEqual(b.watch.stepFor(7, 'press_key', { key: 'Escape' }), { alreadyClosed: { type: 'alert', message: 'Saved.' } },
    'the agent told about it presses nothing on the page');

  // One that opens while Page.enable is on its way is kept.
  let during = null;
  const opening = makeBrowser({ cdp: async () => { during(); return {}; } });
  during = () => opening.openDialog('confirm', 'Delete?');
  opening.openDialog('alert', 'Old.');
  assert.equal(await opening.watch.enable(7), true);
  assert.deepEqual(opening.watch.current(7), { type: 'confirm', message: 'Delete?' });

  // Page.enable that does not answer leaves the dialog where it is.
  const held = makeBrowser({ cdp: () => new Promise(() => {}) });
  held.openDialog('alert', 'Still here.');
  assert.equal(await held.watch.enable(7), false);
  assert.deepEqual(held.watch.current(7), { type: 'alert', message: 'Still here.' });
});

test('a call on a tab with an open dialog is refused at once, with how to answer it', () => {
  const { watch, openDialog } = makeBrowser();
  assert.equal(watch.refusal(7, 'click'), null, 'nothing to refuse');

  const cases = [
    ['alert', 'Saved.', 'A JavaScript alert ("Saved.")', ALERT_HINT],
    ['alert', '', 'A JavaScript alert', ALERT_HINT],
    ['confirm', 'Delete?', 'A JavaScript confirm dialog ("Delete?")', CONFIRM_HINT],
    ['prompt', 'Name?', 'A JavaScript prompt ("Name?")', PROMPT_HINT],
    ['beforeunload', '', 'A "Leave site?" dialog', LEAVE_HINT],
  ];
  for (const [type, message, named, hint] of cases) {
    openDialog(type, message);
    const refusal = watch.refusal(7, 'click');
    assert.equal(refusal.success, false);
    assert.equal(refusal.errorCode, 'DIALOG_OPEN');
    assert.equal(refusal.tool, 'click');
    assert.equal(refusal.tabId, 7);
    assert.equal(refusal.dialog.type, type);
    assert.equal(refusal.error, `${named} is open on this tab, and its page waits for the answer, so click cannot run until it is answered.`);
    assert.equal(refusal.recoveryHint, `Answer it first: ${hint} close_tab closes the tab instead.`);
  }
  assert.equal(watch.refusal(8, 'click'), null, 'another tab is not blocked');
});

test('the keyboard tools answer a dialog, close_tab closes the tab, and every other call is refused', () => {
  const { watch, openDialog } = makeBrowser();
  assert.equal(watch.stepFor(7, 'click', {}), null, 'no dialog: the call runs');

  openDialog('confirm', 'Delete?');
  assert.deepEqual(watch.stepFor(7, 'close_tab', {}), { close: true });
  assert.deepEqual(watch.stepFor(7, 'press_enter', {}), { answer: { accept: true } });
  for (const key of ['Enter', 'enter', ' Return ']) {
    assert.deepEqual(watch.stepFor(7, 'press_key', { key }), { answer: { accept: true } }, key);
  }
  assert.deepEqual(watch.stepFor(7, 'press_key', { key: 'Enter', ctrlKey: false, shiftKey: false, altKey: false, useDebuggerAPI: true }),
    { answer: { accept: true } }, 'the MCP server sends the modifiers it was not given as false');
  for (const key of ['Escape', 'Esc']) {
    assert.deepEqual(watch.stepFor(7, 'press_key', { key }), { answer: { accept: false } }, key);
  }
  // As the MCP server sends them (schema-bridge.ts), and as named in the tool schema.
  for (const params of [
    { key: 'Enter', ctrlKey: true, shiftKey: false, altKey: false, useDebuggerAPI: true },
    { key: 'Escape', shiftKey: true },
    { key: 'Enter', altKey: true },
    { key: 'Enter', metaKey: true },
    { key: 'Enter', ctrl: true },
    { key: 'a' },
    {},
  ]) {
    const step = watch.stepFor(7, 'press_key', params);
    assert.equal(step.refusal.errorCode, 'DIALOG_OPEN', JSON.stringify(params));
    assert.match(step.refusal.error, /so only press_key Enter or press_key Escape, without modifiers, reaches it\.$/);
  }
  const typed = watch.stepFor(7, 'insert_text', { text: 'Ada' });
  assert.match(typed.refusal.error, /so insert_text cannot type into the page, and only a prompt takes text\.$/);
  for (const tool of ['click', 'type_text', 'scroll', 'execute_js', 'navigate', 'get_text']) {
    assert.equal(watch.stepFor(7, tool, {}).refusal.errorCode, 'DIALOG_OPEN', tool);
  }

  openDialog('prompt', 'Name?');
  assert.deepEqual(watch.stepFor(7, 'insert_text', { text: 'Ada' }), { promptText: 'Ada' });
  assert.deepEqual(watch.stepFor(7, 'insert_text', { text: 42 }), { promptText: '42' });
});

test('press_key answers a confirm through the debugger', async () => {
  const b = makeBrowser();
  b.openDialog('confirm', 'Delete?');
  const accepted = await b.watch.carryOut(7, 'press_key', { answer: { accept: true } });
  assert.deepEqual(accepted, { success: true, tool: 'press_key', tabId: 7, dialog: { type: 'confirm', message: 'Delete?', answer: 'accepted' } });
  assert.deepEqual(b.calls.cdp, [{ tabId: 7, method: 'Page.handleJavaScriptDialog', params: { accept: true } }]);
  assert.equal(b.watch.current(7), null);

  b.openDialog('confirm', 'Delete?');
  const dismissed = await b.watch.carryOut(7, 'press_key', { answer: { accept: false } });
  assert.equal(dismissed.dialog.answer, 'dismissed');
  assert.deepEqual(b.calls.cdp[1].params, { accept: false });
});

test('a prompt takes the text insert_text gave it, and no result shows that text', async () => {
  const b = makeBrowser();
  b.openDialog('prompt', 'Name?', { defaultPrompt: 'Guest' });
  const typed = await b.watch.carryOut(7, 'insert_text', { promptText: 'Ada Lovelace' });
  assert.deepEqual(typed, {
    success: true, tool: 'insert_text', tabId: 7,
    dialog: { type: 'prompt', message: 'Name?', defaultPrompt: 'Guest' },
    note: 'The prompt takes this text when press_key Enter accepts it.',
  });
  assert.equal(b.calls.cdp.length, 0, 'nothing is sent until the prompt is accepted');
  assert.doesNotMatch(JSON.stringify(b.watch.current(7)), /Lovelace/);

  const accepted = await b.watch.carryOut(7, 'press_enter', { answer: { accept: true } });
  assert.deepEqual(b.calls.cdp, [{ tabId: 7, method: 'Page.handleJavaScriptDialog', params: { accept: true, promptText: 'Ada Lovelace' } }]);
  assert.deepEqual(accepted.dialog, { type: 'prompt', message: 'Name?', defaultPrompt: 'Guest', answer: 'accepted' });
  assert.doesNotMatch(JSON.stringify(accepted), /Lovelace/);

  // Accepted without a reply: the text it showed, as Enter in its field gives.
  b.openDialog('prompt', 'Name?', { defaultPrompt: 'Guest' });
  await b.watch.carryOut(7, 'press_key', { answer: { accept: true } });
  assert.deepEqual(b.calls.cdp[1].params, { accept: true, promptText: 'Guest' });

  // Dismissed: no reply at all.
  b.openDialog('prompt', 'Name?', { defaultPrompt: 'Guest' });
  await b.watch.carryOut(7, 'insert_text', { promptText: 'Ada' });
  await b.watch.carryOut(7, 'press_key', { answer: { accept: false } });
  assert.deepEqual(b.calls.cdp[2].params, { accept: false });

  // The text went nowhere when the prompt had closed.
  const late = await b.watch.carryOut(7, 'insert_text', { promptText: 'Ada' });
  assert.deepEqual(late, { success: true, tool: 'insert_text', tabId: 7, note: 'The prompt had already closed, so the text went nowhere.' });
});

test('a prompt accepted without a reply gets its default exactly as the page gave it', async () => {
  // Results show a shortened copy of the default; the page must get it whole,
  // its spacing, line breaks and length included, as Enter in its field gives.
  const b = makeBrowser();
  const whole = `Quarterly  report.pdf\nsecond line ${'x'.repeat(260)}`;
  b.openDialog('prompt', 'Rename?', { defaultPrompt: whole });
  const shown = b.watch.current(7).defaultPrompt;
  assert.equal(shown.length, 200, 'results show a shortened copy');
  assert.ok(shown.startsWith('Quarterly report.pdf second line ') && shown.endsWith('…'));
  const accepted = await b.watch.carryOut(7, 'press_key', { answer: { accept: true } });
  assert.deepEqual(b.calls.cdp, [{ tabId: 7, method: 'Page.handleJavaScriptDialog', params: { accept: true, promptText: whole } }]);
  assert.equal(accepted.dialog.defaultPrompt, shown, 'the result keeps the shortened copy');
});

test('an answered "Leave site?" says where the page went', async () => {
  const b = makeBrowser();
  b.openDialog('beforeunload');
  const left = await b.watch.carryOut(7, 'press_key', { answer: { accept: true } });
  assert.deepEqual(left, {
    success: true, tool: 'press_key', tabId: 7,
    dialog: { type: 'beforeunload', message: '', answer: 'accepted' },
    note: 'The page is leaving. Read it, or call list_tabs, to see where the tab is now.',
  });
  b.openDialog('beforeunload');
  const stayed = await b.watch.carryOut(7, 'press_key', { answer: { accept: false } });
  assert.equal(stayed.note, 'The page stays, and the navigation that asked was cancelled.');
});

test('a dialog that closed meanwhile is not pressed again, and a failed answer is refused', async () => {
  const gone = makeBrowser({ cdp: async () => { throw new Error('No dialog is showing'); } });
  gone.openDialog('alert', 'Saved.');
  const result = await gone.watch.carryOut(7, 'press_key', { answer: { accept: true } });
  assert.deepEqual(result, {
    success: true, tool: 'press_key', tabId: 7,
    dialog: { type: 'alert', message: 'Saved.' },
    note: 'The dialog had already closed, so nothing was pressed. Read the page before acting on it.',
  });
  assert.equal(gone.watch.current(7), null);

  const broken = makeBrowser({ cdp: async () => { throw new Error('Target closed'); } });
  broken.openDialog('alert', 'Saved.');
  const failed = await broken.watch.carryOut(7, 'press_key', { answer: { accept: true } });
  assert.equal(failed.errorCode, 'DIALOG_OPEN');
  assert.equal(failed.error, 'A JavaScript alert ("Saved.") is open on this tab, and its page waits for the answer, so FSB could not answer it (Target closed).');
  assert.notEqual(broken.watch.current(7), null, 'still open');
});

test('an answer to a dialog the user closed meanwhile presses nothing on the page, once', async () => {
  // Chrome reports FSB's own answer as closed before the command returns.
  const b = makeBrowser({
    cdp: (method, params, target) => {
      if (method === 'Page.handleJavaScriptDialog') {
        b.chrome.debugger.onEvent.emit({ tabId: target.tabId }, 'Page.javascriptDialogClosed', { result: params.accept, userInput: '' });
      }
      return {};
    },
  });
  const { watch, openDialog, chrome } = b;
  const closedByUser = () => chrome.debugger.onEvent.emit({ tabId: 7 }, 'Page.javascriptDialogClosed', { result: true, userInput: '' });
  const enter = { key: 'Enter', ctrlKey: false, shiftKey: false, altKey: false, useDebuggerAPI: true };

  // Told about it, then answered by the user: the next answer is held back.
  openDialog('confirm', 'Delete?');
  watch.refusal(7, 'click');
  closedByUser();
  assert.deepEqual(watch.stepFor(7, 'press_key', enter), { alreadyClosed: { type: 'confirm', message: 'Delete?' } });
  assert.equal(watch.stepFor(7, 'press_key', enter), null, 'only the next call');
  assert.deepEqual(await watch.carryOut(7, 'press_key', { alreadyClosed: { type: 'confirm', message: 'Delete?' } }), {
    success: true, tool: 'press_key', tabId: 7,
    dialog: { type: 'confirm', message: 'Delete?' },
    note: 'The dialog had already closed, so nothing was pressed. Read the page before acting on it.',
  });

  // Another call first: the answer after it reaches the page.
  openDialog('confirm', 'Delete?');
  watch.refusal(7, 'click');
  closedByUser();
  assert.equal(watch.stepFor(7, 'scroll', {}), null);
  assert.equal(watch.stepFor(7, 'press_key', enter), null);

  // A read in between counts too.
  openDialog('alert', 'Saved.');
  watch.refusal(7, 'click');
  closedByUser();
  assert.equal(watch.refusal(7, 'read_page'), null);
  assert.equal(watch.stepFor(7, 'press_enter', {}), null);

  // Never told: the answer reaches the page.
  openDialog('alert', 'Saved.');
  closedByUser();
  assert.equal(watch.stepFor(7, 'press_key', enter), null);

  // FSB's own answer is not one the user gave.
  openDialog('alert', 'Saved.');
  watch.refusal(7, 'click');
  await watch.carryOut(7, 'press_key', { answer: { accept: true } });
  assert.equal(watch.stepFor(7, 'press_key', enter), null);

  // A prompt the user answered takes no insert_text into the page; a
  // modified key or another tool is not an answer.
  openDialog('prompt', 'Name?');
  watch.refusal(7, 'click');
  closedByUser();
  assert.ok(watch.stepFor(7, 'insert_text', { text: 'Ada' }).alreadyClosed);
  openDialog('alert', 'Saved.');
  watch.refusal(7, 'click');
  closedByUser();
  assert.equal(watch.stepFor(7, 'press_key', { ...enter, ctrlKey: true }), null);

  // "Leave site?" the user answered with Leave: the tab moved on.
  openDialog('beforeunload');
  watch.blockedNavigation('navigate', 7, { type: 'beforeunload', message: '' });
  chrome.debugger.onEvent.emit({ tabId: 7 }, 'Page.frameNavigated', { frame: { id: 'main', url: ORDER } });
  assert.deepEqual(watch.stepFor(7, 'press_key', { key: 'Escape' }), { alreadyClosed: { type: 'beforeunload', message: '' } });

  // A dialog told about by an action that opened it.
  const raced = watch.race(7, 'click', () => new Promise(() => { setImmediate(() => openDialog('alert', 'Saved.')); }));
  await raced;
  closedByUser();
  assert.ok(watch.stepFor(7, 'press_enter', {}).alreadyClosed);
});

test('an action ends as soon as a dialog opens on its tab', async () => {
  const b = makeBrowser();
  const unhandled = [];
  const onUnhandled = (reason) => unhandled.push(reason);
  process.on('unhandledRejection', onUnhandled);
  try {
    let rejectLate;
    const started = Date.now();
    const raced = b.watch.race(7, 'click', () => new Promise((_, reject) => {
      rejectLate = reject;
      setImmediate(() => {
        b.openDialog('alert', 'Elsewhere.', { tabId: 8 });
        b.openDialog('alert', 'Saved.');
      });
    }));
    const result = await raced;
    assert.deepEqual(result, {
      success: true, tool: 'click', tabId: 7,
      dialog: { type: 'alert', message: 'Saved.' },
      note: `A JavaScript alert ("Saved.") opened during click, and the page waits for the answer before anything else runs there. ${ALERT_HINT}`,
    });
    assert.ok(Date.now() - started < 500, 'at once');
    // The action's own answer comes after the dialog closes; nobody waits.
    rejectLate(new Error('The message port closed before a response was received.'));
    await tick();
    await tick();
    assert.deepEqual(unhandled, []);
  } finally {
    process.off('unhandledRejection', onUnhandled);
  }

  // An action that finishes first keeps its own answer, untouched.
  b.chrome.debugger.onEvent.emit({ tabId: 7 }, 'Page.javascriptDialogClosed', { result: true, userInput: '' });
  const own = { success: true, clicked: '#save' };
  assert.equal(await b.watch.race(7, 'click', async () => own), own);

  // A dialog that opened after the call was checked: the action never runs.
  b.openDialog('confirm', 'Delete?');
  let ran = false;
  const refused = await b.watch.race(7, 'click', async () => { ran = true; });
  assert.equal(ran, false);
  assert.equal(refused.errorCode, 'DIALOG_OPEN');
});

test('close_tab closes a tab whose page asks "Leave site?", and lets Chrome close any other dialog', async () => {
  const b = makeBrowser();
  const order = [];
  const sendCommand = b.chrome.debugger.sendCommand;
  b.chrome.debugger.sendCommand = async (target, method, params) => {
    order.push(`${method}:${params && params.accept}`);
    return sendCommand(target, method, params);
  };

  // One already open asks about a navigation: Stay cancels it first, since a
  // tab closed while that navigation commits stays open.
  b.openDialog('beforeunload');
  assert.deepEqual(await b.watch.closing(7, async () => { order.push('close'); return { success: true }; }), { success: true });
  assert.deepEqual(order, ['Page.handleJavaScriptDialog:false', 'close']);

  // The close raises "Leave site?" for itself: Leave.
  order.length = 0;
  await b.watch.closing(7, async () => {
    order.push('close');
    b.openDialog('beforeunload');
    await tick();
    return { success: true };
  });
  assert.deepEqual(order, ['close', 'Page.handleJavaScriptDialog:true']);

  // Chrome closes a tab with an alert open by itself.
  order.length = 0;
  b.openDialog('alert', 'Saved.');
  await b.watch.closing(7, async () => { order.push('close'); return { success: true }; });
  assert.deepEqual(order, ['close']);
});

test('close_tab leaves "Leave site?" alone when the close would be refused', async () => {
  // Chrome brings a tab forward for "Leave site?", and close_tab refuses the
  // active tab without allow_active. Stay would cancel the navigation for a
  // close that never happens.
  const b = makeBrowser();
  const refusal = { success: false, errorCode: 'active_tab_close_rejected' };
  b.openDialog('beforeunload');
  let ran = false;
  const refused = await b.watch.closing(7, async () => { ran = true; return { success: true }; }, async () => refusal);
  assert.equal(refused, refusal);
  assert.equal(ran, false, 'the close does not run');
  assert.deepEqual(b.calls.cdp, [], 'nothing answers the dialog');
  assert.deepEqual(b.watch.current(7), { type: 'beforeunload', message: '' }, 'the dialog is still open');

  // A close that may go ahead: Stay, then the close.
  const order = [];
  const sendCommand = b.chrome.debugger.sendCommand;
  b.chrome.debugger.sendCommand = async (target, method, params) => {
    order.push(`${method}:${params && params.accept}`);
    return sendCommand(target, method, params);
  };
  await b.watch.closing(7, async () => { order.push('close'); return { success: true }; }, async () => null);
  assert.deepEqual(order, ['Page.handleJavaScriptDialog:false', 'close']);

  // A check that fails counts as none: the close route reports a tab that is gone.
  order.length = 0;
  b.openDialog('beforeunload');
  await b.watch.closing(7, async () => { order.push('close'); return { success: true }; }, async () => { throw new Error('No tab with id: 7'); });
  assert.deepEqual(order, ['Page.handleJavaScriptDialog:false', 'close']);

  // With no "Leave site?" open the check is never asked.
  order.length = 0;
  let asked = false;
  b.openDialog('alert', 'Saved.');
  await b.watch.closing(7, async () => { order.push('close'); return { success: true }; }, async () => { asked = true; return refusal; });
  assert.equal(asked, false);
  assert.deepEqual(order, ['close']);
});

test('a navigation a dialog holds is reported as one that has not happened', () => {
  const { watch } = makeBrowser();
  const leave = { type: 'beforeunload', message: '' };
  assert.deepEqual(watch.blockedNavigation('navigate', 7, leave), {
    success: false, errorCode: 'DIALOG_OPEN', tool: 'navigate', tabId: 7,
    dialog: leave,
    error: 'The page asks "Leave site?" before it leaves, and the navigation waits for the answer.',
    recoveryHint: `Answer it first: ${LEAVE_HINT}`,
  });
  assert.equal(watch.blockedNavigation('refresh', 7, leave).error,
    'The page asks "Leave site?" before it reloads, and the reload waits for the answer.');
  const alert = watch.blockedNavigation('go_back', 7, { type: 'alert', message: 'Saved.' });
  assert.equal(alert.error, 'A JavaScript alert ("Saved.") opened during go_back, and the navigation waits until it is answered.');
  assert.equal(alert.recoveryHint, `Answer it first: ${ALERT_HINT}`);
});

test('every listener hears each dialog, even after one throws', () => {
  const { watch, openDialog } = makeBrowser();
  const heard = [];
  const throwing = () => { throw new Error('listener bug'); };
  const listening = (tabId, dialog) => heard.push([tabId, dialog]);
  watch.onOpened.addListener(throwing);
  watch.onOpened.addListener(listening);
  openDialog('prompt', 'Name?', { defaultPrompt: 'Guest' });
  assert.deepEqual(heard, [[7, { type: 'prompt', message: 'Name?', defaultPrompt: 'Guest' }]]);
  assert.equal(watch.onOpened.hasListener(listening), true);
  watch.onOpened.removeListener(listening);
  watch.onOpened.removeListener(throwing);
  openDialog('alert', 'Saved.');
  assert.equal(heard.length, 1);
});

// ---------------------------------------------------------------------------
// Part 2: the Page domain is on before any dialog can open

function sessionContext(sendCommand, { fastInit = false } = {}) {
  const events = [];
  const context = {
    setTimeout, clearTimeout, console,
    fsbAgentRegistryInstance: { getOwner: () => 'agent-a' },
    chrome: {
      debugger: {
        attach: async (target) => { events.push(['attach', target.tabId]); },
        detach: async (target) => { events.push(['detach', target.tabId]); },
        sendCommand: async (target, method) => {
          events.push([method, target.tabId]);
          return sendCommand ? sendCommand(method) : {};
        },
        onEvent: event(),
        onDetach: event(),
      },
      tabs: { onRemoved: event() },
    },
  };
  vm.createContext(context);
  vm.runInContext(read('extension/utils/cdp-lease.js'), context);
  // fastInit cuts the two-second Runtime.enable deadline to 20 ms, as
  // hung-page-recovery.test.js does.
  const sessionsSource = read('extension/utils/debugger-sessions.js');
  vm.runInContext(fastInit ? sessionsSource.replace('2000);', '20);') : sessionsSource, context);
  vm.runInContext(read('extension/utils/dialog-watch.js'), context);
  return { context, events, sessions: context.FsbDebuggerSessions };
}

test('FSB turns the Page domain on as soon as it holds a tab, once', async () => {
  const { sessions, events } = sessionContext();
  await sessions.retain(11);
  assert.deepEqual(events, [['attach', 11], ['Runtime.enable', 11], ['Page.enable', 11]]);
  await sessions.retain(11);
  assert.equal(events.filter(([method]) => method === 'Page.enable').length, 1, 'a held session keeps it on');
});

test('a tab whose page already shows a dialog is still held', async () => {
  // Page.enable does not answer while a dialog is open.
  const { sessions, events } = sessionContext((method) => (method === 'Page.enable' ? new Promise(() => {}) : {}));
  const started = Date.now();
  await sessions.retain(11);
  assert.equal(sessions.isReady(11), true);
  assert.ok(Date.now() - started < 2500, 'waited about a second at most');
  assert.equal(events.filter(([method]) => method === 'detach').length, 0);
});

test('a dialog that closed while FSB held no session stops nothing once the tab is held again', async () => {
  const { context, sessions } = sessionContext();
  const watch = context.FsbDialogWatch;
  await sessions.retain(11);
  context.chrome.debugger.onEvent.emit({ tabId: 11 }, 'Page.javascriptDialogOpening', { type: 'alert', message: 'Saved.' });
  watch.refusal(11, 'click');
  // FSB detaches on its own (the agent's ownership ended). Chrome fires no
  // onDetach for that, and the dialog may still be open, so it is kept.
  await sessions.detach({ tabId: 11 }, true);
  assert.deepEqual(plain(watch.current(11)), { type: 'alert', message: 'Saved.' });
  // The user answered it meanwhile. Holding the tab again finds the page answering.
  await sessions.retain(11);
  assert.equal(watch.current(11), null);
  assert.equal(watch.stepFor(11, 'read_page', {}), null, 'read_page is no longer refused');
});

test('a dialog still open when FSB holds the tab again stays', async () => {
  // While a dialog is open Runtime.enable does not answer, so retain gives up
  // and detaches; the dialog is kept and calls on the tab stay refused.
  let blocked = false;
  const { context, sessions } = sessionContext(
    (method) => (blocked && method === 'Runtime.enable' ? new Promise(() => {}) : {}), { fastInit: true });
  const watch = context.FsbDialogWatch;
  await sessions.retain(11);
  context.chrome.debugger.onEvent.emit({ tabId: 11 }, 'Page.javascriptDialogOpening', { type: 'alert', message: 'Saved.' });
  blocked = true;
  await sessions.detach({ tabId: 11 }, true);
  await assert.rejects(sessions.retain(11), /timed out/);
  assert.deepEqual(plain(watch.current(11)), { type: 'alert', message: 'Saved.' });
  assert.equal(watch.stepFor(11, 'read_page', {}).refusal.errorCode, 'DIALOG_OPEN');
});

// ---------------------------------------------------------------------------
// Part 3: the dispatcher

global.FsbDebuggerSessions = { isReady: () => true, async retain() {}, async releaseUnowned() {} };

function listenerTotal(chrome) {
  return Object.values(chrome.webNavigation).reduce((sum, e) => sum + e.listeners.size, 0)
    + chrome.tabs.onRemoved.listeners.size;
}

test('the change report leaves a blocked page alone and names the dialog the action opened', async () => {
  dispatcher._setChangeReportsEnabledForTest(true);
  const b = makeBrowser();

  // Already open: the call goes straight through, and nothing is injected.
  b.openDialog('alert', 'Saved.');
  const answered = { success: true, tool: 'press_key', tabId: 7, dialog: { type: 'alert', message: 'Saved.', answer: 'accepted' } };
  const straight = await dispatcher.wrapWithChangeReport({ toolName: 'keyPress', tabId: 7, params: { key: 'Enter' }, execute: async () => answered });
  assert.equal(straight, answered);
  assert.equal(straight.change_report, undefined);
  assert.deepEqual(b.calls.scripts, []);
  b.watch.forget(7);

  // Opened by the action: a report with the dialog, and the harvest stopped
  // without waiting for the page to settle.
  const result = await dispatcher.wrapWithChangeReport({
    toolName: 'click', tabId: 7, params: { selector: '#delete' },
    execute: async () => { b.openDialog('confirm', 'Delete?'); return { success: true, tool: 'click', tabId: 7 }; },
  });
  assert.deepEqual(result.change_report, {
    url: { before: CART, after: CART, changed: false },
    title_changed: false,
    dialogs_opened: [{ type: 'confirm', text: 'Delete?' }],
    nodes_added: [],
    nodes_removed: [],
    attrs_changed: [],
    inputs_changed: {},
    focus_shift: null,
    mutation_count: 0,
    settle_ms: 0,
    truncated: false,
    partial: true,
  });
  await tick();
  assert.deepEqual(b.calls.scripts, ['_fsbHarvestStartInPage', '_fsbHarvestStopInPage']);
});

test('navigate held by "Leave site?" comes back at once as a navigation that has not happened', async () => {
  const b = makeBrowser();
  b.chrome.tabs.update = async (tabId, { url }) => {
    b.page.pendingUrl = url;
    setTimeout(() => b.openDialog('beforeunload'), 5);
    return { id: tabId, url: b.page.url };
  };
  const get = b.chrome.tabs.get;
  b.chrome.tabs.get = async (id) => ({ ...(await get(id)), pendingUrl: b.page.pendingUrl });
  const baseline = listenerTotal(b.chrome);
  const started = Date.now();
  const result = await toolRoutes.navigate.handler({ tool: 'navigate', params: { tabId: 7, url: ORDER }, client: null });
  assert.ok(Date.now() - started < 1000, `without waiting out the navigation deadline (${Date.now() - started} ms)`);
  assert.deepEqual(plain(result), {
    success: false,
    errorCode: 'DIALOG_OPEN',
    tool: 'navigate',
    tabId: 7,
    dialog: { type: 'beforeunload', message: '' },
    error: 'The page asks "Leave site?" before it leaves, and the navigation waits for the answer.',
    recoveryHint: `Answer it first: ${LEAVE_HINT}`,
    currentUrl: CART,
    pendingUrl: ORDER,
  });
  assert.equal(listenerTotal(b.chrome), baseline, 'every listener removed');
});

test('refresh and go_back held by "Leave site?" come back at once', async () => {
  const b = makeBrowser({
    cdp: (method) => {
      if (method === 'Page.getNavigationHistory') {
        return { currentIndex: 1, entries: [{ id: 100, url: CART }, { id: 101, url: ORDER }] };
      }
      if (method === 'Page.navigateToHistoryEntry') {
        setTimeout(() => b.openDialog('beforeunload'), 5);
        return new Promise(() => {});
      }
      return {};
    },
  });
  b.chrome.tabs.reload = async () => { setTimeout(() => b.openDialog('beforeunload'), 5); };
  b.chrome.tabs.query = async () => [await b.chrome.tabs.get(7)];
  const baseline = listenerTotal(b.chrome);

  for (const [tool, lead] of [
    ['refresh', 'The page asks "Leave site?" before it reloads, and the reload waits for the answer.'],
    ['go_back', 'The page asks "Leave site?" before it leaves, and the navigation waits for the answer.'],
  ]) {
    b.watch.forget(7);
    const started = Date.now();
    const result = await toolRoutes[tool].handler({ tool, params: { tabId: 7 }, client: null });
    assert.ok(Date.now() - started < 1000, `${tool} at once (${Date.now() - started} ms)`);
    assert.deepEqual(plain(result), {
      success: false, errorCode: 'DIALOG_OPEN', tool, tabId: 7,
      dialog: { type: 'beforeunload', message: '' },
      error: lead,
      recoveryHint: `Answer it first: ${LEAVE_HINT}`,
    });
    assert.equal(listenerTotal(b.chrome), baseline, `${tool} removed its listeners`);
  }
});

test('close_tab refuses the active tab without allow_active, by one check the bridge shares', async () => {
  const refused = dispatcher.closeTabRefusal(7, { id: 7, active: true }, {});
  assert.deepEqual(refused, {
    success: false,
    errorCode: 'active_tab_close_rejected',
    tool: 'close_tab',
    routeFamily: 'browser',
    recoveryHint: 'Pass allow_active:true only if you intentionally want to close the active tab.',
    error: 'close_tab refused to close the active tab without allow_active:true',
    tabId: 7,
  });
  assert.equal(dispatcher.closeTabRefusal(7, { id: 7, active: true }, { allow_active: true }), null);
  assert.equal(dispatcher.closeTabRefusal(7, { id: 7, active: false }, {}), null);
  assert.equal(dispatcher.closeTabRefusal(7, null, {}), null);

  // The route uses the same check.
  const b = makeBrowser();
  const removed = [];
  b.chrome.tabs.get = async (id) => ({ id, url: CART, title: 'Cart - Shop', status: 'complete', active: true, windowId: 1 });
  b.chrome.tabs.remove = async (id) => { removed.push(id); };
  assert.deepEqual(await toolRoutes.close_tab.handler({ params: { tabId: 7 } }), refused);
  assert.deepEqual(removed, []);
  const closed = await toolRoutes.close_tab.handler({ params: { tabId: 7, allow_active: true } });
  assert.equal(closed.success, true);
  assert.deepEqual(removed, [7]);
});

test('a screenshot, a page snapshot or a capability call on a blocked tab is refused', async () => {
  const b = makeBrowser();
  let reached = 0;
  global.resolveAgentTabOrError = async () => ({ success: true, tabId: 7, skipGate: true });
  global.FsbScreenshotCapture = { async capture() { reached++; return { success: true }; } };
  global.FsbCapabilityRouter = { async invoke() { reached++; return { success: true }; } };
  try {
    b.openDialog('alert', 'Saved.');
    for (const [type, tool, payload] of [
      ['mcp:capture-screenshot', 'capture_screenshot', { agentId: 'agent-1' }],
      ['mcp:get-page-snapshot', 'get_page_snapshot', { agentId: 'agent-1' }],
      ['mcp:capabilities-invoke', 'invoke_capability', { agentId: 'agent-1', slug: 'shop.orders.list', args: {} }],
    ]) {
      const result = await messageRoutes[type].handler({ type, payload, client: null });
      assert.equal(result.errorCode, 'DIALOG_OPEN', type);
      assert.equal(result.tool, tool);
      assert.equal(result.error, `A JavaScript alert ("Saved.") is open on this tab, and its page waits for the answer, so ${tool} cannot run until it is answered.`);
    }
    assert.equal(reached, 0, 'nothing reached the page');
  } finally {
    delete global.resolveAgentTabOrError;
    delete global.FsbScreenshotCapture;
    delete global.FsbCapabilityRouter;
  }
});

// ---------------------------------------------------------------------------
// Part 4: the bridge, from the socket

function loadBridge(b) {
  const definitions = require('../extension/ai/tool-definitions.js');
  const av = require('../extension/utils/action-verification.js');
  const storageArea = () => ({ async get() { return {}; }, async set() {}, async remove() {} });
  class FakeWebSocket {
    constructor() { this.readyState = FakeWebSocket.OPEN; }
    send() {}
    close() {}
  }
  FakeWebSocket.OPEN = 1;
  FakeWebSocket.CLOSED = 3;
  // What the page does with a delivered action.
  const delivery = { answer: async () => ({ success: true }) };
  Object.assign(b.chrome, {
    runtime: { id: 'dialog-watch-test', onMessage: { addListener() {}, removeListener() {} }, sendMessage() {} },
    storage: { session: storageArea(), local: storageArea() },
    alarms: { async create() {}, async clear() { return true; }, async getAll() { return []; } },
  });
  b.chrome.tabs.sendMessage = (tabId, message, options, callback) => {
    b.calls.sent.push({ tabId, tool: message.tool || message.action });
    const answered = Promise.resolve().then(() => delivery.answer(message));
    if (typeof callback !== 'function') return answered;
    answered.then((response) => callback(response), (error) => {
      b.chrome.runtime.lastError = { message: error.message };
      try { callback(undefined); } finally { delete b.chrome.runtime.lastError; }
    });
    return undefined;
  };
  const context = {
    chrome: b.chrome,
    WebSocket: FakeWebSocket,
    console, Math, Date, URL, EventTarget, CustomEvent,
    setTimeout: () => ({}),
    clearTimeout() {},
    setInterval: () => ({}),
    clearInterval() {},
    getToolByNameOrVerb: definitions.getToolByNameOrVerb,
    isEmptyChangeReport: av.isEmptyChangeReport,
    wrapWithChangeReport: dispatcher.wrapWithChangeReport,
    runActionAcrossNavigation: dispatcher.runActionAcrossNavigation,
    closeTabRefusal: dispatcher.closeTabRefusal,
    // The same watch the dispatcher reads.
    FsbDialogWatch: b.watch,
    automationLogger: { logComm() {}, logRecovery() {}, logNavigation() {}, logTiming() {}, debug() {} },
  };
  context.globalThis = context;
  vm.createContext(context);
  vm.runInContext(`${read('extension/ws/mcp-bridge-client.js')}\nthis.__bridge = mcpBridgeClient;`, context, { filename: 'ws/mcp-bridge-client.js' });
  const client = context.__bridge;
  client.setInboundAuthorityReady(true);
  client.setDelegationAuthorityReady(true);
  context.resolveAgentTabOrError = async () => ({ success: true, tabId: 7 });
  client._resolveMcpSessionRecordTarget = async () => ({ targetOriginResolved: true, targetUrl: CART, targetOrigin: 'https://shop.example' });
  client._recordVisualSessionTickIfPresent = async () => {};
  client._clearVisualSessionIfFinal = async () => {};
  const background = [];
  client._handleExecuteBackground = async (tab, payload) => {
    background.push(payload.tool);
    return { success: true, tool: payload.tool, tabId: tab.id };
  };
  const recorded = [];
  context.fsbMcpSessionRecorder = { recordAction(entry) { recorded.push({ tool: entry.tool, success: entry.success }); } };
  const frames = [];
  client._send = (frame) => frames.push(frame);
  let calls = 0;
  // The result frame's payload as the MCP server parses it off the socket.
  const call = async (tool, params = {}) => {
    const id = `call-${++calls}`;
    await client._handleMessage(JSON.stringify({ id, type: 'mcp:execute-action', payload: { tool, params, agentId: 'agent-1' } }));
    const frame = frames.find((f) => f && f.id === id && f.type === 'mcp:result');
    assert.ok(frame, 'an mcp:result frame was sent');
    return plain(frame.payload);
  };
  return { context, client, delivery, recorded, background, call };
}

test('a click on a tab with an open dialog is refused, and nothing reaches the page', async () => {
  const b = makeBrowser();
  const bridge = loadBridge(b);
  b.openDialog('alert', 'Saved.');
  const modified = await bridge.call('keyPress', { key: 'Enter', ctrlKey: true, shiftKey: false, altKey: false, useDebuggerAPI: true });
  assert.equal(modified.errorCode, 'DIALOG_OPEN', 'Ctrl+Enter does not answer it');
  const payload = await bridge.call('click', { selector: '#save' });
  assert.deepEqual(payload, {
    success: false, errorCode: 'DIALOG_OPEN', tool: 'click', tabId: 7,
    dialog: { type: 'alert', message: 'Saved.' },
    error: 'A JavaScript alert ("Saved.") is open on this tab, and its page waits for the answer, so click cannot run until it is answered.',
    recoveryHint: `Answer it first: ${ALERT_HINT} close_tab closes the tab instead.`,
  });
  assert.deepEqual(b.calls.sent, []);
  assert.deepEqual(b.calls.scripts, []);
  assert.deepEqual(bridge.recorded, [], 'nothing ran, so nothing is recorded');
});

test('set_attribute refuses an open dialog before probing vault fields and preserves protection afterward', async () => {
  const b = makeBrowser();
  const bridge = loadBridge(b);
  const probes = [];
  const protectedField = { success: false, errorCode: 'vault_field_protected' };
  bridge.context.fsbSecretRegistry = {
    scrub: (_tabId, value) => value,
    async attributeWriteRefusal(tabId, selector, attribute) {
      probes.push({ tabId, selector, attribute });
      // The real probe injects a script, which cannot answer while a dialog
      // blocks the page. Throw here so a regression fails without hanging.
      assert.equal(b.watch.current(tabId), null, 'do not probe a dialog-blocked page');
      return protectedField;
    },
  };
  b.openDialog('alert', 'Saved.');
  for (const attribute of ['type', 'style', 'value']) {
    const result = await bridge.call('set_attribute', { selector: '#field', attribute, value: 'changed' });
    assert.equal(result.success, false);
    assert.equal(result.errorCode, 'DIALOG_OPEN');
  }
  assert.deepEqual(probes, []);
  assert.deepEqual(b.calls.sent, []);
  assert.deepEqual(b.calls.scripts, []);

  b.chrome.debugger.onEvent.emit({ tabId: 7 }, 'Page.javascriptDialogClosed', { result: true });
  const result = await bridge.call('set_attribute', { selector: '#field', attribute: 'value', value: 'changed' });
  assert.deepEqual(result, protectedField);
  assert.deepEqual(probes, [{ tabId: 7, selector: '#field', attribute: 'value' }]);
  assert.deepEqual(b.calls.sent, [], 'a protected field still cannot be changed');
});

test('press_key Enter answers a confirm, and nothing reaches the page', async () => {
  const b = makeBrowser();
  const bridge = loadBridge(b);
  b.openDialog('confirm', 'Delete?');
  const payload = await bridge.call('keyPress', { key: 'Enter', ctrlKey: false, shiftKey: false, altKey: false, useDebuggerAPI: true });
  assert.deepEqual(payload, { success: true, tool: 'press_key', tabId: 7, dialog: { type: 'confirm', message: 'Delete?', answer: 'accepted' } });
  assert.deepEqual(b.calls.cdp, [{ tabId: 7, method: 'Page.handleJavaScriptDialog', params: { accept: true } }]);
  assert.deepEqual(b.calls.sent, []);
  assert.deepEqual(b.calls.scripts, []);
  assert.deepEqual(bridge.recorded, [{ tool: 'keyPress', success: true }]);
});

test('an answer to a dialog the user closed meanwhile reaches neither the page nor the debugger', async () => {
  const b = makeBrowser();
  const bridge = loadBridge(b);
  b.openDialog('alert', 'Saved.');
  assert.equal((await bridge.call('click', { selector: '#save' })).errorCode, 'DIALOG_OPEN');
  b.chrome.debugger.onEvent.emit({ tabId: 7 }, 'Page.javascriptDialogClosed', { result: true, userInput: '' });
  const payload = await bridge.call('keyPress', { key: 'Enter', ctrlKey: false, shiftKey: false, altKey: false, useDebuggerAPI: true });
  assert.deepEqual(payload, {
    success: true, tool: 'press_key', tabId: 7,
    dialog: { type: 'alert', message: 'Saved.' },
    note: 'The dialog had already closed, so nothing was pressed. Read the page before acting on it.',
  });
  assert.deepEqual(b.calls.sent, []);
  assert.deepEqual(b.calls.cdp, []);
  assert.deepEqual(b.calls.scripts, [], 'no change report harvest on a page nothing was pressed on');
  // The next one is pressed on the page.
  await bridge.call('keyPress', { key: 'Enter', ctrlKey: false, shiftKey: false, altKey: false, useDebuggerAPI: true });
  assert.deepEqual(b.calls.sent, [{ tabId: 7, tool: 'keyPress' }]);
});

test('insert_text gives a prompt its reply, and press_enter accepts it', async () => {
  const b = makeBrowser();
  const bridge = loadBridge(b);
  b.openDialog('prompt', 'Name?', { defaultPrompt: 'Guest' });
  const typed = await bridge.call('cdpInsertText', { text: 'Ada' });
  assert.equal(typed.success, true);
  assert.equal(typed.note, 'The prompt takes this text when press_key Enter accepts it.');
  const accepted = await bridge.call('pressEnter', {});
  assert.deepEqual(accepted.dialog, { type: 'prompt', message: 'Name?', defaultPrompt: 'Guest', answer: 'accepted' });
  assert.deepEqual(b.calls.cdp, [{ tabId: 7, method: 'Page.handleJavaScriptDialog', params: { accept: true, promptText: 'Ada' } }]);
  assert.deepEqual(b.calls.sent, []);
});

test('a click that opens a dialog comes back as soon as it opens, with the dialog in its report', async () => {
  dispatcher._setChangeReportsEnabledForTest(true);
  const b = makeBrowser();
  const bridge = loadBridge(b);
  // The page runs the click handler, which calls alert(): no answer until
  // the alert closes.
  bridge.delivery.answer = () => new Promise(() => { setImmediate(() => b.openDialog('alert', 'Saved.')); });
  const started = Date.now();
  const payload = await bridge.call('click', { selector: '#save' });
  assert.ok(Date.now() - started < 500, 'at once');
  assert.deepEqual(payload, {
    success: true, tool: 'click', tabId: 7,
    dialog: { type: 'alert', message: 'Saved.' },
    note: `A JavaScript alert ("Saved.") opened during click, and the page waits for the answer before anything else runs there. ${ALERT_HINT}`,
    change_report: {
      url: { before: CART, after: CART, changed: false },
      title_changed: false,
      dialogs_opened: [{ type: 'alert', text: 'Saved.' }],
      nodes_added: [],
      nodes_removed: [],
      attrs_changed: [],
      inputs_changed: {},
      focus_shift: null,
      mutation_count: 0,
      settle_ms: 0,
      truncated: false,
      partial: true,
    },
  });
  assert.deepEqual(b.calls.sent, [{ tabId: 7, tool: 'click' }], 'the click was sent once');
  assert.deepEqual(bridge.recorded, [{ tool: 'click', success: true }]);

  // The next call answers it.
  const answered = await bridge.call('keyPress', { key: 'Escape', ctrlKey: false, shiftKey: false, altKey: false, useDebuggerAPI: true });
  assert.equal(answered.dialog.answer, 'dismissed');
});

test('close_tab cancels the navigation "Leave site?" asks about before it closes the tab', async () => {
  const b = makeBrowser();
  const bridge = loadBridge(b);
  const order = [];
  const sendCommand = b.chrome.debugger.sendCommand;
  b.chrome.debugger.sendCommand = async (target, method, params) => { order.push(method); return sendCommand(target, method, params); };
  bridge.client._handleExecuteBackground = async (tab, payload) => { order.push(payload.tool); return { success: true, tool: 'close_tab', tabId: tab.id }; };
  b.openDialog('beforeunload');
  const payload = await bridge.call('close_tab', {});
  assert.equal(payload.success, true);
  assert.deepEqual(order, ['Page.handleJavaScriptDialog', 'close_tab']);
  assert.deepEqual(b.calls.cdp[0].params, { accept: false }, 'Stay');
});

test('close_tab on the active tab leaves "Leave site?" alone without allow_active', async () => {
  // Chrome brought the tab forward for the dialog; the guard refuses the
  // close, and the dialog and the navigation it asks about stay as they were.
  const b = makeBrowser();
  const bridge = loadBridge(b);
  b.chrome.tabs.get = async (id) => ({ id, url: CART, title: 'Cart - Shop', status: 'complete', active: true, windowId: 1 });
  b.openDialog('beforeunload');
  const refused = await bridge.call('close_tab', {});
  assert.equal(refused.success, false);
  assert.equal(refused.errorCode, 'active_tab_close_rejected');
  assert.deepEqual(b.calls.cdp, [], 'nothing answers the dialog');
  assert.deepEqual(bridge.background, [], 'the close route never runs');
  assert.notEqual(b.watch.current(7), null, 'the dialog is still open');

  const closed = await bridge.call('close_tab', { allow_active: true });
  assert.equal(closed.success, true);
  assert.deepEqual(bridge.background, ['close_tab']);
  assert.deepEqual(b.calls.cdp[0].params, { accept: false }, 'Stay, then the close');
});

test('a side-panel or popup close_tab answers and checks the tab it closes, not the active one', async () => {
  // agent-tab-resolver.js resolves a legacy:* call to the active tab, while
  // the close route closes the tab the call names.
  const b = makeBrowser();
  const bridge = loadBridge(b);
  bridge.context.resolveAgentTabOrError = async () => ({ tabId: 7, skipGate: true, ownershipToken: null });
  const closed = [];
  bridge.client._handleExecuteBackground = async (tab, payload, toolDef, routeParams) => {
    closed.push(routeParams.tabId);
    return { success: true, tool: 'close_tab', tabId: routeParams.tabId };
  };
  let activeTabId = 7;
  b.chrome.tabs.get = async (id) => ({ id, url: CART, title: 'Cart - Shop', status: 'complete', active: id === activeTabId, windowId: 1 });

  // The active tab asks "Leave site?"; a background tab is closed.
  b.openDialog('beforeunload');
  const background = await bridge.call('close_tab', { tabId: 9 });
  assert.equal(background.success, true, JSON.stringify(background));
  assert.deepEqual(closed, [9]);
  assert.deepEqual(b.calls.cdp, [], 'nothing answers the active tab\'s dialog');
  assert.notEqual(b.watch.current(7), null, 'its dialog is still open');

  // The tab being closed asks "Leave site?", and Chrome brought it forward.
  activeTabId = 9;
  b.openDialog('beforeunload', '', { tabId: 9 });
  const refused = await bridge.call('close_tab', { tabId: 9 });
  assert.equal(refused.errorCode, 'active_tab_close_rejected');
  assert.equal(refused.tabId, 9);
  assert.deepEqual(closed, [9], 'the close route never runs');
  assert.deepEqual(b.calls.cdp, [], 'nothing answers either dialog');

  const allowed = await bridge.call('close_tab', { tabId: 9, allow_active: true });
  assert.equal(allowed.success, true);
  assert.deepEqual(closed, [9, 9]);
  assert.deepEqual(b.calls.cdp, [{ tabId: 9, method: 'Page.handleJavaScriptDialog', params: { accept: false } }],
    'Stay on the tab closed, then the close');

  // With no tab named, the route refuses the call and no dialog is answered.
  const unnamed = await bridge.call('close_tab', {});
  assert.equal(unnamed.success, true, 'the stubbed route answers');
  assert.deepEqual(closed, [9, 9, undefined]);
  assert.equal(b.calls.cdp.length, 1, 'still only the one Stay');
  assert.notEqual(b.watch.current(7), null, 'the active tab\'s dialog is still open');
});

test('navigate keeps the route\'s own answer when "Leave site?" holds it', async () => {
  const b = makeBrowser();
  const bridge = loadBridge(b);
  bridge.client._handleExecuteBackground = async () => {
    b.openDialog('beforeunload');
    await tick();
    return b.watch.blockedNavigation('navigate', 7, b.watch.current(7));
  };
  const payload = await bridge.call('navigate', { url: ORDER });
  assert.equal(payload.success, false);
  assert.equal(payload.errorCode, 'DIALOG_OPEN');
  assert.equal(payload.error, 'The page asks "Leave site?" before it leaves, and the navigation waits for the answer.');
});

test('the read and vault tools refuse a blocked tab', async () => {
  const b = makeBrowser();
  const bridge = loadBridge(b);
  bridge.client._vaultFill = () => ({});
  b.openDialog('confirm', 'Delete?');
  for (const [tool, run] of [
    ['read_page', () => bridge.client._handleReadPage({ agentId: 'agent-1', params: {} })],
    ['get_dom_snapshot', () => bridge.client._handleGetDOM({ agentId: 'agent-1', params: {} })],
    ['fill_credential', () => bridge.client._handleFillCredential({ agentId: 'agent-1', params: {} })],
    ['use_payment_method', () => bridge.client._handleUsePaymentMethod({ agentId: 'agent-1', vaultProtocol: 2, params: { paymentMethodId: 'card-1' } })],
  ]) {
    const result = plain(await run());
    assert.equal(result.errorCode, 'DIALOG_OPEN', tool);
    assert.equal(result.tool, tool);
    assert.match(result.recoveryHint, /press_key Enter accepts it \(OK\)/);
  }
  assert.deepEqual(b.calls.sent, [], 'nothing reached the page');
});
