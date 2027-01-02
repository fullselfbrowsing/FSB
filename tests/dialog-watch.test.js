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
// one that has not happened. Whoever waits for a dialog hears once that it is
// gone, and what it was answered.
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
// Part 5 covers Safari, which has no debugger: the page guard in
// background.js answers each dialog at once, Enter right after a dismissed
// one arms the next to be accepted, and the next action carries the arm.
// The guard is turned off once no agent owns the tab, and a capability that
// writes lets a dismissed dialog go as any other action does.
//
// Node 20 compatible; binds no port.

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');
const { readWorkerSource } = require('./helpers/worker-source.js');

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

test('each dialog that goes away is told once, with what it was answered', async () => {
  const b = makeBrowser();
  const { watch, openDialog, chrome } = b;
  const closed = [];
  const open = [];
  watch.onClosed.addListener(() => { throw new Error('listener bug'); });
  watch.onClosed.addListener((tabId, dialog, accepted) => {
    closed.push([tabId, dialog, accepted]);
    open.push(watch.current(tabId));
  });
  const told = () => closed.splice(0);
  const emit = (method, params) => chrome.debugger.onEvent.emit({ tabId: 7 }, method, params);

  // The user's own answer, as Chrome reports it.
  openDialog('beforeunload');
  emit('Page.javascriptDialogClosed', { result: true, userInput: '' });
  openDialog('beforeunload');
  emit('Page.javascriptDialogClosed', { result: false, userInput: '' });
  assert.deepEqual(told(), [[7, { type: 'beforeunload', message: '' }, true], [7, { type: 'beforeunload', message: '' }, false]]);

  // A prompt's reply is never passed on.
  openDialog('prompt', 'Name?', { defaultPrompt: 'Guest' });
  emit('Page.javascriptDialogClosed', { result: true, userInput: 'my own secret' });
  assert.deepEqual(told(), [[7, { type: 'prompt', message: 'Name?', defaultPrompt: 'Guest' }, true]]);

  // Gone without an answer: a new document, a crash, a lost debugger, a closed tab.
  const alert = { type: 'alert', message: 'Saved.' };
  const goes = [
    () => emit('Page.frameNavigated', { frame: { id: 'main', url: ORDER } }),
    () => emit('Inspector.targetCrashed', {}),
    () => chrome.debugger.onDetach.emit({ tabId: 7 }, 'canceled_by_user'),
    () => chrome.tabs.onRemoved.emit(7, { windowId: 1 }),
    () => emit('Page.javascriptDialogClosed', {}),
  ];
  for (const go of goes) {
    openDialog('alert', 'Saved.');
    go();
    go();
    assert.deepEqual(told(), [[7, alert, null]], 'told once');
  }

  // One that was replaced before its close was seen is gone too.
  openDialog('alert', 'Saved.');
  openDialog('confirm', 'Delete?');
  assert.deepEqual(told(), [[7, alert, null]]);
  assert.deepEqual(watch.current(7), { type: 'confirm', message: 'Delete?' }, 'the one on screen stays');
  open.pop();
  emit('Page.javascriptDialogClosed', { result: false });
  assert.deepEqual(told(), [[7, { type: 'confirm', message: 'Delete?' }, false]]);
  assert.deepEqual([...new Set(open)], [null], 'a listener that asks finds no dialog any more');

  // No dialog, nothing to tell.
  emit('Page.javascriptDialogClosed', { result: true });
  chrome.debugger.onDetach.emit({ tabId: 7 }, 'target_closed');
  assert.deepEqual(told(), []);
});

test('an answer FSB gave itself is told once too, whichever of its reply and its close comes first', async () => {
  for (const closeFirst of [true, false]) {
    let during = null;
    const b = makeBrowser({ cdp: async (method) => { if (method === 'Page.handleJavaScriptDialog' && closeFirst) during(); return {}; } });
    const closed = [];
    const listener = (tabId, dialog, accepted) => closed.push([tabId, dialog.type, accepted]);
    b.watch.onClosed.addListener(listener);
    during = () => b.chrome.debugger.onEvent.emit({ tabId: 7 }, 'Page.javascriptDialogClosed', { result: false, userInput: '' });
    b.openDialog('confirm', 'Delete?');
    assert.equal((await b.watch.answer(7, { accept: false })).answered, true);
    if (!closeFirst) during();
    assert.deepEqual(closed, [[7, 'confirm', false]]);

    assert.equal(b.watch.onClosed.hasListener(listener), true);
    b.watch.onClosed.removeListener(listener);
    b.openDialog('confirm', 'Delete?');
    during();
    assert.equal(closed.length, 1, 'a listener that was taken away hears nothing');
  }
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

// With adaptive waits an action answers once its first effect shows, and the
// wrapper then waits for the requests it started. Here one request starts with
// the action; onAnswer runs in the page as its answer arrives. A page a dialog
// blocks runs no script until the dialog is answered, as in Chrome.
async function actionWithRequest({ tool = 'click', params = { selector: '#save' }, answer, watched = true, request = true, onStop, onAnswer }) {
  const b = makeBrowser();
  b.page.blocked = 0;
  const file = require.resolve('../extension/utils/net-quiet.js');
  delete require.cache[file];
  const sessions = global.FsbDebuggerSessions;
  global.FsbDebuggerSessions = { isReady: () => watched };
  const netQuiet = require(file);
  const network = (method, more) => b.chrome.debugger.onEvent.emit({ tabId: 7 }, method, { requestId: 'r1', ...more });
  const before = { url: CART, title: 'Cart', inputValues: { email: 'a@b.c', qty: '2' }, activeElementSelector: 'button#save' };
  b.chrome.scripting.executeScript = ({ func, args }) => {
    b.calls.scripts.push(func.name);
    if (func.name === '_fsbHarvestStartInPage') return Promise.resolve([{ result: { ok: true, beforeState: before } }]);
    if (b.watch.current(7)) { b.page.blocked++; return new Promise(() => {}); }
    // The stop waits in the page for it to settle, and a dialog opens meanwhile.
    if (onStop && args[1]) { setTimeout(() => onStop(b), 20); return new Promise(() => {}); }
    return Promise.resolve([{ result: { ok: true, mutations: [], afterState: before, settle_ms: 1, mutation_count: 0 } }]);
  };
  dispatcher._setChangeReportsEnabledForTest(true);
  const started = Date.now();
  try {
    const result = await dispatcher.wrapWithChangeReport({
      toolName: tool, tabId: 7, params, settle: { window: null },
      execute: async () => {
        if (request) {
          network('Network.requestWillBeSent', { type: 'Fetch', loaderId: 'l1', frameId: 'f1', request: { url: 'https://shop.example/api' } });
          setTimeout(() => { if (onAnswer) onAnswer(b); network('Network.loadingFinished'); }, 40);
        }
        return answer || { success: true, tool, tabId: 7, hadEffect: true, _fsbSettled: true, _fsbSettledMs: 130 };
      },
    });
    const ms = Date.now() - started;
    await tick();
    return { b, result, ms, watching: netQuiet.watching(7) };
  } finally {
    delete global.FsbNetQuiet;
    global.FsbDebuggerSessions = sessions;
  }
}

const dialogReport = (type, text, url = { before: CART, after: CART, changed: false }) => ({
  url,
  title_changed: false,
  dialogs_opened: [{ type, text }],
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

test('a dialog that opens while an action waits for its request ends the wait and is reported', async () => {
  const { b, result, ms, watching } = await actionWithRequest({ onAnswer: (browser) => browser.openDialog('alert', 'Order saved.') });
  assert.ok(ms < 400, `at once, not after the injection limits: ${ms} ms`);
  assert.deepEqual(result, {
    success: true, tool: 'click', tabId: 7, hadEffect: true,
    dialog: { type: 'alert', message: 'Order saved.' },
    note: `A JavaScript alert ("Order saved.") opened during click, and the page waits for the answer before anything else runs there. ${ALERT_HINT}`,
    change_report: dialogReport('alert', 'Order saved.'),
  });
  assert.equal(watching, false, 'the watch on the requests is closed');
  assert.deepEqual(b.calls.scripts, ['_fsbHarvestStartInPage', '_fsbHarvestStopInPage'], 'the harvest stops once the dialog is answered');

  // The agent was told of the dialog. Once the user has closed it, the call
  // that would have answered it presses nothing on the page.
  b.chrome.debugger.onEvent.emit({ tabId: 7 }, 'Page.javascriptDialogClosed', { result: true });
  assert.deepEqual(b.watch.stepFor(7, 'press_key', { key: 'Enter' }), { alreadyClosed: { type: 'alert', message: 'Order saved.' } });
});

test('a dialog that opens as the page settles after an action is reported too', async () => {
  const openConfirm = (browser) => browser.openDialog('confirm', 'Leave the queue?');
  // With a watch on the requests, in the quiet time after the answer.
  const adaptive = await actionWithRequest({ onStop: openConfirm });
  // In the fixed wait of a tab whose requests cannot be watched.
  const fixed = await actionWithRequest({
    tool: 'press_key', params: { key: 'q' }, watched: false, request: false, onStop: openConfirm,
    answer: { success: true, tool: 'press_key', tabId: 7, method: 'cdp', note: 'Sent to the page.' },
  });
  for (const [name, { b, result, ms, watching }] of Object.entries({ adaptive, fixed })) {
    assert.ok(ms < 400, `${name}: ${ms} ms`);
    assert.deepEqual(result.dialog, { type: 'confirm', message: 'Leave the queue?' }, name);
    assert.deepEqual(result.change_report, dialogReport('confirm', 'Leave the queue?'), name);
    assert.equal(watching, false, name);
    assert.equal(b.page.blocked, 1, `${name}: only the stop that waits for the answer reaches the blocked page`);
  }
  assert.equal(fixed.result.method, 'cdp');
  assert.equal(fixed.result.note, 'Sent to the page. A JavaScript confirm dialog ("Leave the queue?") opened during press_key, '
    + `and the page waits for the answer before anything else runs there. ${CONFIRM_HINT}`, 'the action\'s own note stays in front');
});

test('a late dialog confirms an action whose effect was unknown, and leaves any other failure as it is', async () => {
  const onAnswer = (browser) => browser.openDialog('alert', 'Saved.');
  const unknown = await actionWithRequest({
    onAnswer,
    answer: {
      success: false, tool: 'click', outcome: 'unknown', mayHaveExecuted: true, hadEffect: false,
      error: 'Click was dispatched but its effect could not be confirmed.', _fsbSettled: true, _fsbSettledMs: 130,
    },
  });
  assert.equal(unknown.result.success, true);
  assert.equal(unknown.result.hadEffect, true);
  for (const field of ['error', 'outcome', 'mayHaveExecuted', 'requests_pending']) assert.equal(field in unknown.result, false, field);
  assert.deepEqual(unknown.result.dialog, { type: 'alert', message: 'Saved.' });
  assert.deepEqual(unknown.result.change_report, dialogReport('alert', 'Saved.'));

  const failed = await actionWithRequest({ onAnswer, answer: { success: false, tool: 'click', error: 'Element not found' } });
  assert.equal(failed.result.success, false);
  assert.equal(failed.result.error, 'Element not found');
  assert.deepEqual(failed.result.dialog, { type: 'alert', message: 'Saved.' });
});

test('the report of an action that opened a dialog names the address the page moved to', async () => {
  const { result } = await actionWithRequest({
    onAnswer: (browser) => { browser.page.url = ORDER; browser.openDialog('alert', 'Order placed.'); },
  });
  assert.deepEqual(result.change_report, dialogReport('alert', 'Order placed.', { before: CART, after: ORDER, changed: true }));
});

test('an action that opens no dialog gets the report it always got', async () => {
  const { result, watching } = await actionWithRequest({});
  assert.equal('dialog' in result, false);
  assert.equal('note' in result, false);
  assert.deepEqual(result.change_report.inputs_changed, {});
  assert.deepEqual(result.change_report.dialogs_opened, []);
  assert.equal(result.change_report.partial, undefined);
  assert.equal(watching, false);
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

// ---------------------------------------------------------------------------
// Part 5: Safari, where no debugger holds a dialog open. A guard in the page
// (background.js fsbDialogGuardInPage) answers each at once, confirm and
// prompt with Cancel, and the action's answer reports them. press_key Enter
// or press_enter right after arms the next dialog to be accepted, and the
// next action carries that to the page as its dialogPolicy.

const SAFARI_CONFIRM = { type: 'confirm', message: 'Delete?', answer: 'dismissed' };
const ENTER = { key: 'Enter', ctrlKey: false, shiftKey: false, altKey: false, useDebuggerAPI: true };

function withNow(start, run) {
  const realNow = Date.now;
  const clock = { now: start };
  Date.now = () => clock.now;
  try { return run(clock); } finally { Date.now = realNow; }
}

test('Safari: Enter right after a dismissed confirm arms the next dialog, once', async () => {
  const { watch } = makeBrowser();
  watch.noteAnswered(7, [SAFARI_CONFIRM]);
  const step = watch.stepFor(7, 'press_key', ENTER);
  assert.deepEqual(plain(step), { arm: { accept: true, dialog: { type: 'confirm', message: 'Delete?' } } });
  const answer = await watch.carryOut(7, 'press_key', step);
  assert.deepEqual(plain(answer.dialog), { type: 'confirm', message: 'Delete?', answer: 'accept next' });
  assert.equal(answer.success, true);
  assert.match(answer.note, /Nothing was pressed on the page/);
  assert.match(answer.note, /repeat the action that opened it within a minute/);
  assert.deepEqual(plain(watch.takeArmed(7)), { accept: true });
  assert.equal(watch.takeArmed(7), null, 'taken once');
  assert.equal(watch.stepFor(7, 'press_key', ENTER), null, 'a second Enter is pressed on the page');
});

test('Safari: any other call lets a dismissed dialog go', () => {
  for (const [tool, params] of [['click', { selector: '#go' }], ['press_key', { key: 'Escape' }], ['insert_text', { text: 'x' }]]) {
    const { watch } = makeBrowser();
    watch.noteAnswered(7, [SAFARI_CONFIRM]);
    assert.equal(watch.stepFor(7, tool, params), null, tool);
    assert.equal(watch.stepFor(7, 'press_key', ENTER), null, `${tool}: Enter after it arms nothing`);
    assert.equal(watch.takeArmed(7), null);
  }
});

test('Safari: an accepted dialog or an alert leaves nothing to answer, and other tabs are apart', () => {
  const { watch } = makeBrowser();
  watch.noteAnswered(7, [SAFARI_CONFIRM, { type: 'confirm', message: 'Sure?', answer: 'accepted' }]);
  assert.equal(watch.stepFor(7, 'press_key', ENTER), null, 'the last one was accepted');
  watch.noteAnswered(7, [{ type: 'alert', message: 'Saved.', answer: 'closed' }]);
  assert.equal(watch.stepFor(7, 'press_key', ENTER), null, 'an alert needs no answer');
  watch.noteAnswered(8, [SAFARI_CONFIRM]);
  assert.equal(watch.stepFor(7, 'press_key', ENTER), null, 'tab 8 dialog is not tab 7');
  watch.forget(8);
  assert.equal(watch.stepFor(8, 'press_key', ENTER), null, 'forgotten with its tab');
});

test('Safari: an armed accept lapses after a minute', () => {
  withNow(1000, (clock) => {
    const { watch } = makeBrowser();
    watch.noteAnswered(7, [SAFARI_CONFIRM]);
    watch.carryOut(7, 'press_key', watch.stepFor(7, 'press_key', ENTER));
    clock.now += 60000;
    assert.equal(watch.takeArmed(7), null);
  });
});

test('Safari: insert_text keeps a dismissed prompt\'s reply for the accept', async () => {
  const { watch } = makeBrowser();
  watch.noteAnswered(7, [{ type: 'prompt', message: 'Name?', defaultPrompt: 'Guest', answer: 'dismissed' }]);
  const typed = watch.stepFor(7, 'insert_text', { text: 'Ada' });
  assert.deepEqual(plain(typed), { arm: { accept: false, dialog: { type: 'prompt', message: 'Name?', defaultPrompt: 'Guest' }, promptText: 'Ada' } });
  const kept = await watch.carryOut(7, 'insert_text', typed);
  assert.equal(kept.success, true);
  assert.match(kept.note, /Nothing was typed on the page/);
  assert.equal(watch.takeArmed(7), null, 'typing alone arms nothing');
  const accept = watch.stepFor(7, 'press_enter', {});
  assert.equal(accept.arm.promptText, 'Ada');
  await watch.carryOut(7, 'press_enter', accept);
  assert.deepEqual(plain(watch.takeArmed(7)), { accept: true, promptText: 'Ada' });
});

test('Chrome: with no page guard, Enter on a tab without a dialog is pressed on the page', () => {
  const { watch } = makeBrowser();
  assert.equal(watch.stepFor(7, 'press_key', ENTER), null);
  assert.equal(watch.stepFor(7, 'press_enter', {}), null);
  assert.equal(watch.takeArmed(7), null);
});

test('Safari bridge: the accept rides on the next action only, and Enter never reaches the page', async () => {
  dispatcher._setChangeReportsEnabledForTest(false);
  const b = makeBrowser();
  const bridge = loadBridge(b);
  const messages = [];
  let page = { success: true, dialogs: [SAFARI_CONFIRM], note: 'A JavaScript confirm dialog ("Delete?") opened and was answered with Cancel.' };
  bridge.delivery.answer = async (message) => {
    messages.push(plain(message));
    const answer = page;
    page = { success: true };
    return answer;
  };
  const clicked = await bridge.call('click', { selector: '#delete' });
  assert.deepEqual(clicked.dialogs, [SAFARI_CONFIRM]);
  assert.equal('dialogPolicy' in messages[0], false);

  const armed = await bridge.call('keyPress', ENTER);
  assert.equal(armed.dialog.answer, 'accept next');
  assert.equal(messages.length, 1, 'Enter was not pressed on the page');

  await bridge.call('click', { selector: '#delete' });
  assert.deepEqual(messages[1].dialogPolicy, { accept: true });
  await bridge.call('click', { selector: '#delete' });
  assert.equal('dialogPolicy' in messages[2], false, 'only the next action');
  assert.deepEqual(b.calls.sent.map((s) => s.tool), ['click', 'click', 'click']);
});

// The guard and its installer, cut from background.js.
const BACKGROUND = readWorkerSource();
const GUARD_SOURCE = (() => {
  const start = BACKGROUND.indexOf('// Tabs whose current document holds the dialog guard.');
  const end = BACKGROUND.indexOf('\n// Domain keyword map: ordered array', start);
  assert.ok(start > 0 && end > start, 'the dialog guard is in background.js');
  return BACKGROUND.slice(start, end);
})();

function guardPage({ href = CART } = {}) {
  const clock = { now: 1000 };
  const document = new EventTarget();
  const answered = [];
  document.addEventListener('fsb-dialog-answered', (e) => answered.push(JSON.parse(e.detail)));
  // The page's own dialogs, as the user would answer them: OK and "typed".
  const shown = [];
  const window = {
    alert(message) { shown.push(['alert', message, this === window]); },
    confirm(message) { shown.push(['confirm', message, this === window]); return true; },
    prompt(message, defaultValue) { shown.push(['prompt', message, defaultValue, this === window]); return 'typed'; },
  };
  const context = vm.createContext({
    window, document, location: { href }, CustomEvent, JSON, Object, String, Number, Math,
    Date: { now: () => clock.now },
  });
  const { install, off } = vm.runInContext(
    `${GUARD_SOURCE}\n({ install: fsbDialogGuardInPage, off: fsbDialogGuardOffInPage })`, context);
  const arm = (policy) => document.dispatchEvent(new CustomEvent('fsb-dialog-arm', { detail: JSON.stringify(policy) }));
  return { window, install, off, answered, shown, arm, clock };
}

test('the page guard answers alert, confirm and prompt at once, and reports each', () => {
  const page = guardPage();
  assert.deepEqual(plain(page.install()), { installed: true, url: CART });
  assert.deepEqual(plain(page.install()), { installed: false, url: CART }, 'installs once per document');
  assert.equal(page.window.alert('Saved.'), undefined);
  assert.equal(page.window.confirm('Delete?'), false);
  assert.equal(page.window.prompt('Name?', 'Guest'), null);
  assert.deepEqual(page.answered, [
    { type: 'alert', message: 'Saved.', answer: 'closed' },
    { type: 'confirm', message: 'Delete?', answer: 'dismissed' },
    { type: 'prompt', message: 'Name?', answer: 'dismissed', defaultPrompt: 'Guest' },
  ]);
  page.window.confirm(`  ${'x'.repeat(300)}\n\n end `);
  assert.equal(page.answered[3].message.length, 200, 'a long message is clipped');
});

test('the page guard accepts the next dialog once when armed, with the armed reply', () => {
  const page = guardPage();
  page.install();
  page.arm({ ttlMs: 60000 });
  assert.equal(page.window.confirm('Delete?'), true);
  assert.equal(page.window.confirm('Delete?'), false, 'armed once');
  page.arm({ ttlMs: 60000, promptText: 'Ada' });
  assert.equal(page.window.prompt('Name?', 'Guest'), 'Ada');
  page.arm({ ttlMs: 60000 });
  assert.equal(page.window.prompt('Name?', 'Guest'), 'Guest', 'no reply takes the default');
  page.arm({ ttlMs: 60000 });
  assert.equal(page.window.prompt('Name?'), '', 'and no default is empty');
  page.arm({ ttlMs: 60000 });
  page.window.alert('Saved.');
  assert.equal(page.window.confirm('Delete?'), true, 'an alert leaves the arm for the confirm after it');
  page.arm({ ttlMs: 60000 });
  page.clock.now += 60000;
  assert.equal(page.window.confirm('Delete?'), false, 'an arm lapses after a minute');
  assert.equal(page.answered.filter((d) => d.answer === 'accepted').length, 5);
});

// The user's own runs (design-system/decisions/0062): the answer is the
// user's, and FSB only says what it was.
test('in ask mode the page guard lets the user answer, and reports which button', () => {
  const page = guardPage();
  assert.deepEqual(plain(page.install('ask')), { installed: true, url: CART });
  page.arm({ ttlMs: 60000, promptText: 'Ada' });
  assert.equal(page.window.alert('Saved.'), undefined);
  assert.equal(page.window.confirm('Delete?'), true, 'the answer the user gave');
  assert.equal(page.window.prompt('Name?', 'Guest'), 'typed', 'the user\'s text, never an armed reply');
  assert.deepEqual(page.shown, [
    ['alert', 'Saved.', true],
    ['confirm', 'Delete?', true],
    ['prompt', 'Name?', 'Guest', true],
  ], 'Safari shows each');
  assert.deepEqual(page.answered, [
    { type: 'alert', message: 'Saved.', answer: 'closed', by: 'user' },
    { type: 'confirm', message: 'Delete?', answer: 'accepted', by: 'user' },
    { type: 'prompt', message: 'Name?', answer: 'accepted', by: 'user', defaultPrompt: 'Guest' },
  ], 'what was typed is not in it');

  const cancelling = guardPage();
  cancelling.window.confirm = () => false;
  cancelling.window.prompt = () => null;
  cancelling.install('ask');
  assert.equal(cancelling.window.confirm('Delete?'), false);
  assert.equal(cancelling.window.prompt('Name?'), null);
  assert.deepEqual(cancelling.answered.map((d) => [d.answer, d.by]), [['dismissed', 'user'], ['dismissed', 'user']]);
});

test('a document with a guard takes the mode of its new owner', () => {
  const page = guardPage();
  page.install();
  page.arm({ ttlMs: 60000 });
  page.install('ask');
  page.window.confirm('Delete?');
  assert.equal(page.shown.length, 1, 'the user answers now');
  page.install('on');
  assert.equal(page.window.confirm('Delete?'), false, 'an agent again: Cancel at once, and the old accept is gone');
  assert.equal(page.shown.length, 1);
  assert.equal('by' in page.answered[1], false);
});

// stored is what chrome.storage.session holds from an earlier worker. owners
// sets a tab's owner (null for none); other tabs follow owned. hooks.inject
// runs as each script reaches the page, and pending[i]() answers the i-th
// install that hangs.
function guardInstaller({
  safari = true, owned = true, url = CART, installed = true, fail = false, hang = false,
  stored = null, registry = true,
} = {}) {
  const injections = [];
  const timers = [];
  const owners = new Map();
  const hooks = {};
  const pending = [];
  const session = { data: stored ? { fsbDialogGuardTabs: stored } : {}, reads: 0, writes: 0 };
  const getOwner = (tabId) => (owners.has(tabId) ? owners.get(tabId) : (owned ? `agent-for-${tabId}` : null));
  const context = vm.createContext({
    Set, Array, Number, Error, Promise,
    // The install bound fires at once, as if the page took that long.
    setTimeout: (fn, ms) => { timers.push(ms); if (hang) fn(); return timers.length; },
    clearTimeout() {},
    FsbPlatform: safari ? { id: 'safari', caps: { cdp: false } } : { id: 'chrome', caps: { cdp: true } },
    fsbAgentRegistryInstance: registry ? { getOwner } : undefined,
    chrome: {
      storage: {
        session: {
          async get(key) {
            session.reads++;
            return key in session.data ? { [key]: plain(session.data[key]) } : {};
          },
          async set(values) { session.writes++; Object.assign(session.data, plain(values)); },
        },
      },
      scripting: {
        async executeScript(options) {
          const func = options.func.name;
          injections.push({ ...options, func });
          if (hooks.inject) hooks.inject(func, options.target.tabId);
          if (fail) throw new Error('Cannot access contents of the page');
          if (func === 'fsbDialogGuardOffInPage') return [{ result: true }];
          if (hang) return new Promise((resolve) => { pending.push(() => resolve([{ result: { installed, url } }])); });
          return [{ result: { installed, url } }];
        },
      },
    },
  });
  context.globalThis = context;
  const { ensure, sweep } = vm.runInContext(
    `${GUARD_SOURCE}\n({ ensure: fsbEnsureDialogGuard, sweep: fsbReleaseUnownedDialogGuards })`, context);
  const injected = () => injections.map((i) => [i.target.tabId, i.func]);
  return { ensure, sweep, injections, injected, timers, owners, hooks, pending, session, context };
}

test('Safari puts the guard in the main frame of an agent tab, once per document', async () => {
  const safari = guardInstaller();
  assert.equal(await safari.ensure(7), true);
  assert.equal(await safari.ensure(7), true);
  assert.deepEqual(plain(safari.injections), [
    { target: { tabId: 7, frameIds: [0] }, world: 'MAIN', injectImmediately: true, func: 'fsbDialogGuardInPage', args: ['on'] },
  ]);

  const stale = guardInstaller({ url: CART });
  assert.equal(await stale.ensure(7, ORDER), false, 'the injection reached the old document');
  assert.equal(await stale.ensure(7), true, 'so the next action installs it again');
  assert.equal(stale.injections.length, 2);
  const reloaded = guardInstaller({ installed: false });
  assert.equal(await reloaded.ensure(7, CART), false, 'a reload whose injection found the old guard');
  const committed = guardInstaller();
  assert.equal(await committed.ensure(7, CART), true, 'a fresh install at the committed URL counts');

  const hung = guardInstaller({ hang: true });
  assert.equal(await hung.ensure(7), false, 'a page that does not answer is left to the action deadline');
  assert.deepEqual(hung.timers, [2000]);

  for (const [name, options] of [['Chrome', { safari: false }], ['a tab no agent owns', { owned: false }]]) {
    const other = guardInstaller(options);
    assert.equal(await other.ensure(7), false, name);
    assert.deepEqual(other.injections, [], name);
    await tick();
    assert.equal(other.session.reads + other.session.writes, 0, `${name}: storage untouched`);
  }
  const refused = guardInstaller({ fail: true });
  assert.equal(await refused.ensure(7), false, 'a page that refuses scripts');
});

test('the user answers in a tab of their own run, and FSB in any other agent\'s', async () => {
  const safari = guardInstaller();
  const modes = () => plain(safari.injections.map((i) => i.args));
  safari.owners.set(7, 'legacy:headsup');
  safari.owners.set(8, 'legacy:autopilot');
  safari.owners.set(9, 'agent_1');
  for (const tabId of [7, 8, 9, 7, 8, 9]) assert.equal(await safari.ensure(tabId), true);
  assert.deepEqual(modes(), [['ask'], ['ask'], ['on']], 'once per document');
  // The tab goes from the user's run to an agent, with no release in between.
  safari.owners.set(7, 'agent_1');
  assert.equal(await safari.ensure(7), true);
  assert.deepEqual(modes().slice(3), [['on']]);
  safari.owners.set(7, 'legacy:headsup');
  assert.equal(await safari.ensure(7), true);
  assert.deepEqual(modes().slice(4), [['ask']]);
});

// The review of e01cb63bc: nothing switched the guard off when the agent let
// the tab go, so the user's own confirm() there kept answering Cancel until
// the page reloaded.
test('turned off, the page guard hands each dialog to the page and reports nothing', () => {
  const page = guardPage();
  page.install();
  assert.equal(page.off(), true);
  assert.equal(page.window.alert('Saved.'), undefined);
  assert.equal(page.window.confirm('Delete?'), true, 'the answer the user gave');
  assert.equal(page.window.prompt('Name?', 'Guest'), 'typed');
  assert.deepEqual(page.shown, [
    ['alert', 'Saved.', true],
    ['confirm', 'Delete?', true],
    ['prompt', 'Name?', 'Guest', true],
  ], 'each with the page as this and its own arguments');
  assert.deepEqual(page.answered, [], 'nothing reported');
});

test('a second install switches a guard that was turned off back on', () => {
  const page = guardPage();
  page.install();
  page.off();
  assert.deepEqual(plain(page.install()), { installed: false, url: CART });
  assert.equal(page.window.confirm('Delete?'), false, 'answered at once again');
  assert.deepEqual(page.shown, []);
  assert.deepEqual(page.answered, [{ type: 'confirm', message: 'Delete?', answer: 'dismissed' }]);
});

test('turning the guard off drops an armed accept', () => {
  const page = guardPage();
  page.install();
  page.arm({ ttlMs: 60000 });
  page.off();
  page.install();
  assert.equal(page.window.confirm('Delete?'), false, 'the accept did not outlive the agent');
});

test('Safari notes each guarded tab in storage and turns the guard off where no agent owns the tab', async () => {
  const safari = guardInstaller();
  assert.equal(await safari.ensure(7), true);
  assert.equal(await safari.ensure(8), true);
  await tick();
  assert.deepEqual(safari.session.data, { fsbDialogGuardTabs: [7, 8] });

  await safari.sweep();
  assert.equal(safari.injections.length, 2, 'both tabs still owned: nothing turned off');

  safari.owners.set(7, null);
  await safari.sweep();
  assert.deepEqual(safari.injected(), [[7, 'fsbDialogGuardInPage'], [8, 'fsbDialogGuardInPage'], [7, 'fsbDialogGuardOffInPage']]);
  assert.deepEqual(plain(safari.injections[2]),
    { target: { tabId: 7, frameIds: [0] }, world: 'MAIN', injectImmediately: true, func: 'fsbDialogGuardOffInPage' });
  assert.deepEqual(safari.session.data, { fsbDialogGuardTabs: [8] });
  await safari.sweep();
  assert.equal(safari.injections.length, 3, 'turned off once');

  safari.owners.set(7, 'agent-2');
  assert.equal(await safari.ensure(7), true);
  assert.deepEqual(safari.injected()[3], [7, 'fsbDialogGuardInPage'], 'a new owner installs it again');
  await tick();
  assert.deepEqual(safari.session.data, { fsbDialogGuardTabs: [8, 7] });
  assert.equal(safari.session.reads, 1, 'storage is read once per worker life');
});

test('a restarted worker finds the guarded tabs in storage', async () => {
  const restarted = guardInstaller({ stored: [7, 9] });
  restarted.owners.set(7, null);
  await restarted.sweep();
  assert.deepEqual(restarted.injected(), [[7, 'fsbDialogGuardOffInPage']]);
  assert.deepEqual(restarted.session.data, { fsbDialogGuardTabs: [9] });
});

test('the guard sweep does nothing on Chrome or without the agent registry', async () => {
  for (const [name, options] of [['Chrome', { safari: false, stored: [7] }], ['no registry', { registry: false, stored: [7] }]]) {
    const other = guardInstaller(options);
    other.owners.set(7, null);
    await other.sweep();
    assert.deepEqual(other.injections, [], name);
    assert.equal(other.session.reads + other.session.writes, 0, name);
  }
});

test('an install that lands after the agent let the tab go turns itself off', async () => {
  const late = guardInstaller();
  late.hooks.inject = (func, tabId) => { if (func === 'fsbDialogGuardInPage') late.owners.set(tabId, null); };
  assert.equal(await late.ensure(7), false);
  await tick();
  assert.deepEqual(late.injected(), [[7, 'fsbDialogGuardInPage'], [7, 'fsbDialogGuardOffInPage']]);
  assert.deepEqual(late.session.data, { fsbDialogGuardTabs: [] });

  // One that lands after the install bound too.
  const slow = guardInstaller({ hang: true });
  assert.equal(await slow.ensure(7), false, 'the page took too long');
  slow.owners.set(7, null);
  slow.pending[0]();
  await tick();
  assert.deepEqual(slow.injected(), [[7, 'fsbDialogGuardInPage'], [7, 'fsbDialogGuardOffInPage']]);
});

// On device (1000000.3) the agent read the page between the dismissed confirm
// and press_key Enter, and the read's dialog check let the confirm go, so
// Enter armed nothing. Reads keep it; only another action lets it go.
test('Safari: reading the page before press_key Enter keeps the dismissed dialog', async () => {
  const { watch } = makeBrowser();
  watch.noteAnswered(7, [SAFARI_CONFIRM]);
  for (const tool of ['get_text', 'read_page', 'get_dom_snapshot', 'capture_screenshot']) {
    assert.equal(watch.refusal(7, tool), null, `${tool} is not refused`);
  }
  const step = watch.stepFor(7, 'press_key', ENTER);
  assert.equal(step && step.arm && step.arm.accept, true, 'Enter after the reads still arms');
  await watch.carryOut(7, 'press_key', step);
  assert.deepEqual(plain(watch.takeArmed(7)), { accept: true });
});

// The review of a1b80902b: refusal() stopped letting a dismissed dialog go,
// since only reads were thought to call it, but invoke_capability does too.
test('Safari: forgetDismissed lets a dismissed dialog go', () => {
  const { watch } = makeBrowser();
  watch.noteAnswered(7, [SAFARI_CONFIRM]);
  watch.forgetDismissed(7);
  assert.equal(watch.stepFor(7, 'press_key', ENTER), null, 'Enter is pressed on the page');
  assert.equal(watch.takeArmed(7), null);
});

test('Safari: a capability that writes lets a dismissed dialog go, one that reads keeps it', async () => {
  const type = 'mcp:capabilities-invoke';
  let invoked = 0;
  global.resolveAgentTabOrError = async () => ({ success: true, tabId: 7, skipGate: true });
  global.FsbCapabilityRouter = { async invoke() { invoked++; return { success: true, data: [] }; } };
  try {
    for (const [name, entry, kept] of [
      ['write', { tier: 'T1a', descriptor: { sideEffectClass: 'write', service: 'shop' } }, false],
      ['unknown', null, false],
      ['read', { tier: 'T1a', descriptor: { sideEffectClass: 'read', service: 'shop' } }, true],
    ]) {
      const b = makeBrowser();
      global.FsbCapabilityCatalog = { resolve: () => entry };
      b.watch.noteAnswered(7, [SAFARI_CONFIRM]);
      const payload = { agentId: 'agent-1', slug: 'shop.orders.cancel', params: {} };
      const result = await messageRoutes[type].handler({ type, payload, client: null });
      assert.equal(result.success, true, name);
      const step = b.watch.stepFor(7, 'press_key', ENTER);
      assert.equal(!!(step && step.arm && step.arm.accept), kept, `${name}: Enter ${kept ? 'arms the accept' : 'is pressed on the page'}`);
    }
    assert.equal(invoked, 3);
  } finally {
    delete global.resolveAgentTabOrError;
    delete global.FsbCapabilityRouter;
    delete global.FsbCapabilityCatalog;
  }
});
