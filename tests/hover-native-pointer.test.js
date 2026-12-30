'use strict';

/**
 * hover moves the real pointer onto the element through the debugger, so the
 * page's CSS :hover state applies, and falls back to mouse events (with a
 * warning saying :hover did not apply) inside a frame or when native input is
 * unavailable.
 *
 * Node 20-safe: the hover action and the background handler run in vm
 * contexts with fakes; no browser, no ports.
 */

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');
const { readWorkerSource } = require('./helpers/worker-source.js');

const actions = fs.readFileSync(path.join(__dirname, '../extension/content/actions.js'), 'utf8');
const hoverStart = actions.indexOf('  hover: async (params) => {');
const hoverEnd = actions.indexOf('  // Select dropdown option with verification', hoverStart);
assert(hoverStart >= 0 && hoverEnd > hoverStart, 'hover action found in actions.js');
const hoverSource = actions.slice(hoverStart, hoverEnd);

const background = readWorkerSource();
const moveStart = background.indexOf('async function handleCDPMouseMoveUnlocked(');
const moveEnd = background.indexOf('/**\n * Handle CDP-based mouse click and hold', moveStart);
assert(moveStart >= 0 && moveEnd > moveStart, 'native pointer move handler found in background.js');
const moveSource = background.slice(moveStart, moveEnd);

// An element whose :hover state follows the fake pointer, like a page's.
function fixture({ inFrame = false, reply, pointerLandsOnIt = true } = {}) {
  const events = [];
  const messages = [];
  const element = {
    hovered: false,
    getBoundingClientRect: () => ({ left: 100, top: 40, width: 80, height: 20 }),
    dispatchEvent(event) { events.push(event.type); },
    matches(selector) { return selector === ':hover' && this.hovered; }
  };
  const win = {};
  win.top = inFrame ? {} : win;
  const context = {
    MouseEvent: class MouseEvent { constructor(type, init) { this.type = type; this.init = init; } },
    window: win,
    FSB: {
      querySelectorWithShadow: () => element,
      smartEnsureReady: async () => ({ ready: true, scrolled: false })
    },
    actionRecorder: { record() {} },
    generateDiagnostic: () => null,
    captureElementDetails: () => null,
    chrome: {
      runtime: {
        async sendMessage(message) {
          messages.push(message);
          if (typeof reply === 'function') return reply(message);
          if (reply && reply.success && pointerLandsOnIt) element.hovered = true;
          return reply;
        }
      }
    }
  };
  const tools = vm.runInNewContext(`({\n${hoverSource}})`, context);
  return { hover: tools.hover, element, events, messages, FSB: context.FSB };
}

test('hover moves the real pointer to the centre of the element', async () => {
  const { hover, events, messages } = fixture({ reply: { success: true } });
  const result = await hover({ selector: '#menu' });
  assert.equal(messages.length, 1);
  assert.equal(messages[0].action, 'cdpMouseMove');
  assert.equal(messages[0].x, 140);
  assert.equal(messages[0].y, 50);
  assert.equal(result.success, true);
  assert.equal(result.method, 'native_pointer');
  assert.equal(result.warning, undefined, 'no warning when :hover applies');
  assert.deepEqual(events, [], 'no synthetic events after a real pointer move');
});

test('when native input is refused, hover dispatches mouse events and says :hover did not apply', async () => {
  const refusal = 'Native keyboard and mouse input requires the tab in the foreground. Use switch_tab with active:true, then retry.';
  const { hover, events } = fixture({ reply: { success: false, error: refusal } });
  const result = await hover({ selector: '#menu' });
  assert.equal(result.success, true);
  assert.equal(result.method, 'synthetic_events');
  assert.deepEqual(events, ['mouseover', 'mouseenter']);
  assert.match(result.warning, /:hover/);
  assert.ok(result.warning.includes(refusal), 'the warning carries the reason native input was unavailable');
});

test('when the message itself fails, hover still falls back to mouse events', async () => {
  const { hover, events } = fixture({ reply: () => { throw new Error('Extension context invalidated.'); } });
  const result = await hover({ selector: '#menu' });
  assert.equal(result.method, 'synthetic_events');
  assert.deepEqual(events, ['mouseover', 'mouseenter']);
  assert.ok(result.warning.includes('Extension context invalidated.'));
});

test('inside a frame, hover does not send top-frame coordinates', async () => {
  const { hover, events, messages } = fixture({ inFrame: true, reply: { success: true } });
  const result = await hover({ selector: '#menu' });
  assert.equal(messages.length, 0, 'no native move from a frame');
  assert.equal(result.method, 'synthetic_events');
  assert.deepEqual(events, ['mouseover', 'mouseenter']);
  assert.match(result.warning, /inside a frame/);
});

test('a real pointer move that leaves no :hover state is reported', async () => {
  const { hover } = fixture({ reply: { success: true }, pointerLandsOnIt: false });
  const result = await hover({ selector: '#menu' });
  assert.equal(result.method, 'native_pointer');
  assert.match(result.warning, /no :hover state/);
});

function backgroundContext({ failSend = false } = {}) {
  const calls = { attach: [], send: [], detach: [] };
  const context = {
    chrome: {
      debugger: {
        async sendCommand(target, method, params) {
          calls.send.push({ target, method, params });
          if (failSend) throw new Error('Cannot access a chrome:// URL');
        }
      }
    },
    attachFsbDebugger: async (tabId, operation) => { calls.attach.push({ tabId, operation }); },
    globalThis: {},
    cdpFailureResult: (error) => ({ success: false, error: error.message })
  };
  context.globalThis.FsbDebuggerSessions = { async detach(target) { calls.detach.push(target); } };
  const handler = vm.runInNewContext(`${moveSource}\nhandleCDPMouseMoveUnlocked`, context);
  return { handler, calls };
}

test('the background moves the pointer with one mouseMoved event and no button', async () => {
  const { handler, calls } = backgroundContext();
  let response;
  await handler({ action: 'cdpMouseMove', x: 140, y: 50 }, { tab: { id: 7 } }, (r) => { response = r; });
  assert.deepEqual(calls.attach, [{ tabId: 7, operation: 'cdpMouseMove' }]);
  assert.equal(calls.send.length, 1);
  assert.equal(calls.send[0].method, 'Input.dispatchMouseEvent');
  assert.deepEqual({ ...calls.send[0].params }, { type: 'mouseMoved', x: 140, y: 50, button: 'none' });
  assert.equal(calls.detach.length, 1, 'releases its use of the session (a retained session stays attached)');
  assert.deepEqual({ ...response }, { success: true, x: 140, y: 50 });
});

test('the background refuses coordinates that are not finite numbers', async () => {
  const { handler, calls } = backgroundContext();
  let response;
  await handler({ action: 'cdpMouseMove', x: '140', y: 50 }, { tab: { id: 7 } }, (r) => { response = r; });
  assert.equal(response.success, false);
  assert.equal(calls.attach.length, 0);
  assert.equal(calls.send.length, 0);
});

test('a failed move reports the failure and releases the session', async () => {
  const { handler, calls } = backgroundContext({ failSend: true });
  let response;
  await handler({ action: 'cdpMouseMove', x: 1, y: 2 }, { tab: { id: 7 } }, (r) => { response = r; });
  assert.equal(response.success, false);
  assert.match(response.error, /chrome:\/\//);
  assert.equal(calls.detach.length, 1);
});

test('the move is routed, serialized and treated as pointer input like the other mouse gestures', () => {
  assert.match(background, /case 'cdpMouseMove':\n\s+handleCDPMouseMove\(request, sender, sendResponse\);\n\s+return true;/);
  assert.match(background, /async function handleCDPMouseMove\(request, sender, sendResponse\) \{\n\s+return runLegacyCdpMessageWithLease\(handleCDPMouseMoveUnlocked, request, sender, sendResponse\);/);
  const gestures = background.slice(background.indexOf('async function withPagePointerInput('), background.indexOf('if (!tabId || !gestures.includes(verb))'));
  assert.ok(gestures.includes("'cdpMouseMove'"), 'the status pill steps aside for the move, as for a click');
});

// ---- the pointer a hover leaves behind ----

const releaseStart = actions.indexOf('async function releaseParkedPointer()');
const releaseEnd = actions.indexOf('  tools.cdpClickAt = async (params) => {', releaseStart);
assert(releaseStart >= 0 && releaseEnd > releaseStart, 'releaseParkedPointer found in actions.js');
const releaseSource = actions.slice(releaseStart, releaseEnd);

function domNode(name, children = []) {
  return {
    name,
    children,
    contains(other) { return other === this || this.children.some((child) => child.contains(other)); },
    closest: () => null
  };
}

function releaseFixture({ parked, hitAt, reply = { success: true } }) {
  const messages = [];
  const FSB = { hoverParkedOn: parked, pageElementFromPoint: (x, y) => hitAt(x, y) };
  const context = {
    FSB,
    window: { innerWidth: 1000, innerHeight: 700 },
    setTimeout,
    chrome: {
      runtime: {
        async sendMessage(message) {
          messages.push(message);
          if (reply instanceof Error) throw reply;
          return reply;
        }
      }
    }
  };
  const release = vm.runInNewContext(`${releaseSource}\nreleaseParkedPointer`, context);
  return { release, messages, FSB };
}

test('a native hover records the element the pointer now rests on', async () => {
  const native = fixture({ reply: { success: true } });
  await native.hover({ selector: '#menu' });
  assert.equal(native.FSB.hoverParkedOn, native.element);

  const synthetic = fixture({ reply: { success: false, error: 'refused' } });
  await synthetic.hover({ selector: '#menu' });
  assert.equal(synthetic.FSB.hoverParkedOn, undefined, 'mouse events leave the pointer where it was');

  const framed = fixture({ inFrame: true, reply: { success: true } });
  await framed.hover({ selector: '#menu' });
  assert.equal(framed.FSB.hoverParkedOn, undefined);
});

test('with nothing parked, release does nothing', async () => {
  const { release, messages } = releaseFixture({ parked: null, hitAt: () => null });
  assert.equal(await release(), false);
  assert.equal(messages.length, 0);
});

test('release moves the pointer to a corner outside the hovered element and forgets it', async () => {
  const item = domNode('menuitem');
  const panel = domNode('panel', [item]);
  const menu = domNode('menu', [panel]);
  const page = domNode('body');
  // The open panel fills the left half of the viewport.
  const { release, messages, FSB } = releaseFixture({ parked: menu, hitAt: (x) => (x < 500 ? panel : page) });
  assert.equal(await release(), true);
  assert.equal(messages.length, 1);
  assert.equal(messages[0].action, 'cdpMouseMove');
  assert.deepEqual([messages[0].x, messages[0].y], [998, 698], 'the first corner outside the menu');
  assert.equal(FSB.hoverParkedOn, null);
});

test('release never rests the pointer on an FSB overlay', async () => {
  const menu = domNode('menu');
  const page = domNode('body');
  const pill = { ...domNode('pill'), closest: (selector) => (selector === '[data-fsb-overlay]' ? {} : null) };
  const { release, messages } = releaseFixture({ parked: menu, hitAt: (x, y) => (y < 350 && x > 500 ? pill : (x < 500 && y > 350 ? menu : page)) });
  assert.equal(await release(), true);
  assert.deepEqual([messages[0].x, messages[0].y], [2, 2]);
});

test('release gives up when every corner is inside the hovered element, or the move is refused', async () => {
  const menu = domNode('menu');
  const everywhere = releaseFixture({ parked: menu, hitAt: () => menu });
  assert.equal(await everywhere.release(), false);
  assert.equal(everywhere.messages.length, 0);
  assert.equal(everywhere.FSB.hoverParkedOn, null, 'forgotten either way');

  const refused = releaseFixture({ parked: menu, hitAt: () => null, reply: { success: false, error: 'Native keyboard and mouse input requires the tab in the foreground.' } });
  assert.equal(await refused.release(), false);
  const thrown = releaseFixture({ parked: menu, hitAt: () => null, reply: new Error('Extension context invalidated.') });
  assert.equal(await thrown.release(), false);
});

// Readiness, with the real accessibility.js: a target that an open hover menu
// covers becomes ready once the pointer is moved off.
const accessibility = fs.readFileSync(path.join(__dirname, '../extension/content/accessibility.js'), 'utf8');

function readinessFixture({ release }) {
  const logger = { debug() {}, info() {}, warn() {}, error() {}, log() {} };
  const FSB = { logger, _modules: {} };
  const sandbox = {
    window: { FSB, innerWidth: 1000, innerHeight: 700, scrollBy() {} },
    document: { visibilityState: 'visible', querySelectorAll: () => [], body: {} },
    console,
    setTimeout,
    clearTimeout,
    getComputedStyle: () => ({ display: 'block', visibility: 'visible', opacity: '1', position: 'static', pointerEvents: 'auto' }),
    requestAnimationFrame: (callback) => setTimeout(callback, 5)
  };
  sandbox.window.getComputedStyle = sandbox.getComputedStyle;
  vm.createContext(sandbox);
  vm.runInContext(accessibility, sandbox, { filename: 'accessibility.js' });
  const target = {
    tagName: 'INPUT',
    id: 'field',
    className: '',
    disabled: false,
    readOnly: false,
    contentEditable: 'inherit',
    isContentEditable: false,
    type: 'text',
    parentElement: null,
    classList: { contains: () => false },
    getBoundingClientRect: () => ({ top: 110, left: 10, bottom: 134, right: 210, width: 200, height: 24 }),
    checkVisibility: () => true,
    getAttribute: () => null,
    hasAttribute: () => false,
    closest: () => null,
    matches: () => false,
    scrollIntoView() {}
  };
  const panel = { tagName: 'DIV', id: '', className: 'panel', parentElement: null, getRootNode: () => ({}) };
  const state = { released: false, releases: 0 };
  FSB.deepElementFromPoint = () => (state.released ? target : panel);
  FSB.composedContains = (a, b) => a === b;
  FSB.isFsbElement = () => false;
  if (release) {
    FSB.releaseParkedPointer = async () => { state.releases += 1; state.released = release === 'moves'; return release === 'moves'; };
  }
  return { FSB, target, state };
}

test('a target covered by an open hover menu is ready once the pointer moves off', async () => {
  const { FSB, target, state } = readinessFixture({ release: 'moves' });
  const result = await FSB.ensureElementReady(target, 'click');
  assert.equal(state.releases, 1);
  assert.equal(result.ready, true, JSON.stringify(result.failureReason));
});

test('without a parked pointer, or when hovering, a covered target fails as before', async () => {
  const none = readinessFixture({ release: null });
  const plain = await none.FSB.ensureElementReady(none.target, 'click');
  assert.equal(plain.ready, false);
  assert.match(plain.failureReason, /obscured/);

  const stays = readinessFixture({ release: 'stays' });
  const still = await stays.FSB.ensureElementReady(stays.target, 'click');
  assert.equal(stays.state.releases, 1);
  assert.equal(still.ready, false, 'a pointer that could not move changes nothing');

  const hovering = readinessFixture({ release: 'moves' });
  const hoverResult = await hovering.FSB.ensureElementReady(hovering.target, 'hover');
  assert.equal(hovering.state.releases, 0, 'a hover never moves the pointer away first');
  assert.equal(hoverResult.ready, false);
});
