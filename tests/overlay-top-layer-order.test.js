'use strict';

// FSB's page overlays share the browser's top layer, which has no z-index: the
// host promoted last paints on top. The edge glow and the target highlight
// promote themselves whenever they appear, so the status pill and the replay
// controls must be raised again afterwards. Without that, an MCP action leaves
// the glow's orange wash over the pill until the next action, which is the
// read_page that usually follows.
//
// FSB's prompt for a login or a card (vault-pill.js) stays above them all: it
// takes no input while something covers it, and the overlay of the action
// before it may come a moment after it.

const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

let passed = 0;
let failed = 0;

function check(label, fn) {
  try {
    fn();
    passed++;
    console.log('  PASS:', label);
  } catch (err) {
    failed++;
    console.error('  FAIL:', label);
    console.error('    ', err && err.message ? err.message : err);
  }
}

// The top layer, bottom first. Like the browser, showPopover() on a popover
// that is already open does not move it; only hide then show does.
const topLayer = [];

function makeClassList() {
  const set = new Set();
  return {
    add(...names) { names.forEach((name) => set.add(name)); },
    remove(...names) { names.forEach((name) => set.delete(name)); },
    contains(name) { return set.has(name); },
    toggle(name, force) {
      const on = force === undefined ? !set.has(name) : !!force;
      if (on) set.add(name); else set.delete(name);
      return on;
    }
  };
}

function makeElement(tag, opts) {
  opts = opts || {};
  const attrs = {};
  const el = {
    tagName: String(tag || 'div').toUpperCase(),
    nodeType: 1,
    children: [],
    parentNode: null,
    parentElement: null,
    classList: makeClassList(),
    style: { cssText: '', setProperty(name, value) { this[name] = value; }, removeProperty(name) { delete this[name]; } },
    dataset: {},
    id: opts.id || '',
    innerText: '',
    textContent: '',
    _isConnected: false,
    appendChild(child) {
      if (child.parentNode && child.parentNode !== this) child.remove();
      this.children = this.children.filter((c) => c !== child);
      child.parentNode = this;
      child.parentElement = this;
      child._isConnected = true;
      this.children.push(child);
      return child;
    },
    remove() {
      if (this.parentNode) this.parentNode.children = this.parentNode.children.filter((c) => c !== this);
      this.parentNode = null;
      this.parentElement = null;
      this._isConnected = false;
    },
    setAttribute(name, value) { attrs[name] = String(value); },
    getAttribute(name) { return Object.prototype.hasOwnProperty.call(attrs, name) ? attrs[name] : null; },
    hasAttribute(name) { return Object.prototype.hasOwnProperty.call(attrs, name); },
    removeAttribute(name) { delete attrs[name]; },
    addEventListener() {},
    attachShadow() {
      const shadow = makeElement('shadow-root');
      shadow.host = this;
      this._shadow = shadow;
      return shadow;
    },
    querySelector() { return null; },
    querySelectorAll() { return []; },
    showPopover() {
      if (!this.hasAttribute('popover')) throw new Error('not a popover');
      if (!this._isConnected) throw new Error('not connected');
      if (!topLayer.includes(this)) topLayer.push(this);
    },
    hidePopover() {
      const index = topLayer.indexOf(this);
      if (index !== -1) topLayer.splice(index, 1);
    },
    get isConnected() { return this._isConnected; },
    contains(node) {
      for (let cur = node; cur; cur = cur.parentNode) if (cur === this) return true;
      return false;
    },
    getBoundingClientRect() {
      return { top: 20, left: 1100, width: 120, height: 44, right: 1220, bottom: 64 };
    },
    getClientRects() { return [this.getBoundingClientRect()]; }
  };
  return el;
}

const documentElement = makeElement('html');
documentElement._isConnected = true;
const documentBody = makeElement('body');
documentElement.appendChild(documentBody);

const sandbox = {
  window: {
    FSB: { _modules: {}, logger: { log() {}, info() {}, warn() {}, error() {}, debug() {} } },
    __FSB_SKIP_INIT__: false,
    innerWidth: 1280,
    innerHeight: 800,
    getComputedStyle() { return { display: 'block', borderTopLeftRadius: '8px', position: 'static' }; },
    addEventListener() {},
    removeEventListener() {}
  },
  document: {
    documentElement,
    body: documentBody,
    createElement(tag) { return makeElement(tag); },
    getElementById(id) { return documentElement.children.find((el) => el.id === id) || null; },
    createRange() { return { selectNodeContents() {}, getClientRects() { return []; } }; },
    addEventListener() {},
    removeEventListener() {}
  },
  module: { exports: {} },
  requestAnimationFrame() { return 1; },
  cancelAnimationFrame() {},
  setTimeout() { return 1; },
  clearTimeout() {},
  performance: { now() { return 1000; } },
  console
};
sandbox.globalThis = sandbox;
sandbox.self = sandbox;

const vfPath = path.join(__dirname, '..', 'extension', 'content', 'visual-feedback.js');
vm.runInContext(fs.readFileSync(vfPath, 'utf8'), vm.createContext(sandbox), { filename: 'visual-feedback.js' });

const FSB = sandbox.window.FSB;
const { progressOverlay, replayPlayerOverlay, viewportGlow, actionGlowOverlay } = FSB;

// The pill and the replay controls need a real DOM to build their markup, so
// stand their hosts up as promoteToTopLayer leaves them.
function standUp(overlay, id) {
  const host = makeElement('div', { id });
  host.setAttribute('popover', 'manual');
  documentElement.appendChild(host);
  host.showPopover();
  overlay.host = host;
  overlay._inTopLayer = true;
  return host;
}

function reset() {
  viewportGlow.destroy();
  actionGlowOverlay.destroy();
  for (const overlay of [progressOverlay, replayPlayerOverlay]) {
    if (overlay.host) overlay.host.remove();
    overlay.host = null;
    overlay._inTopLayer = false;
  }
  topLayer.length = 0;
}

// Host ids in the top layer, bottom first.
function order() {
  return topLayer.map((el) => el.id || el.tagName);
}

function topId() {
  return order()[order().length - 1];
}

function below(lower, upper) {
  const ids = order();
  assert.ok(ids.includes(lower) && ids.includes(upper), `both ${lower} and ${upper} are in the top layer: ${ids.join(', ')}`);
  assert.ok(ids.indexOf(lower) < ids.indexOf(upper), `${lower} sits under ${upper}: ${ids.join(', ')}`);
}

const PILL = 'fsb-progress-host';
const REPLAY = 'fsb-replay-host';
const GLOW = 'fsb-viewport-glow-host';
const HIGHLIGHT = 'fsb-action-glow-host';

console.log('--- FSB overlays: order in the top layer ---');

check('an MCP action re-showing the glow leaves the pill above it', () => {
  reset();
  // sessionStatus from the visual-session tick: the glow, then the pill.
  viewportGlow.show('thinking');
  standUp(progressOverlay, PILL);
  progressOverlay.show();
  assert.equal(topId(), PILL);
  // executeAction with source 'mcp-manual' then shows the glow again.
  viewportGlow.show('acting');
  assert.equal(topId(), PILL, `the pill is top-most after the glow re-promotes: ${order().join(', ')}`);
  below(GLOW, PILL);
});

check('the watchdog order (pill, then glow) still ends with the pill on top', () => {
  reset();
  standUp(progressOverlay, PILL);
  progressOverlay.show();
  viewportGlow.show('thinking');
  assert.equal(topId(), PILL, order().join(', '));
  viewportGlow.show('thinking');
  assert.equal(topId(), PILL, order().join(', '));
});

check('a glow created while the pill is up is placed under it', () => {
  reset();
  standUp(progressOverlay, PILL);
  viewportGlow.show('watching');
  below(GLOW, PILL);
});

check('the target highlight is placed under the pill', () => {
  reset();
  standUp(progressOverlay, PILL);
  const target = makeElement('button');
  documentBody.appendChild(target);
  actionGlowOverlay.show(target);
  below(HIGHLIGHT, PILL);
});

check('the replay controls also stay above the glow', () => {
  reset();
  standUp(progressOverlay, PILL);
  standUp(replayPlayerOverlay, REPLAY);
  viewportGlow.show('thinking');
  viewportGlow.show('acting');
  below(GLOW, PILL);
  below(GLOW, REPLAY);
});

check('with no pill up, the glow still promotes and nothing throws', () => {
  reset();
  viewportGlow.show('acting');
  assert.equal(topId(), GLOW);
  viewportGlow.show('thinking');
  assert.deepEqual(order(), [GLOW]);
});

// The prompt itself, as the service worker's 'ask' puts it on the page.
const SHEET = 'chrome-extension://abc/ui/credential-sheet.html';
sandbox.URL = URL;
sandbox.chrome = { runtime: { getURL: (file) => 'chrome-extension://abc/' + file } };
sandbox.setInterval = () => 1;
sandbox.clearInterval = () => {};
FSB.PillPlacement = class { destroy() {} finish() {} };
vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'extension', 'content', 'vault-pill.js'), 'utf8'), sandbox, { filename: 'vault-pill.js' });

const PROMPT = 'FSB-VAULT-PILL';
let promptMoves = 0;
const append = documentElement.appendChild;
documentElement.appendChild = function (child) {
  if (child.tagName === PROMPT) promptMoves++;
  return append.call(this, child);
};

function ask() {
  // With reduced motion the prompt is there at once, without its intro.
  sandbox.window.matchMedia = () => ({ matches: true });
  assert.equal(FSB.vaultPill.apply({ phase: 'ask', frameUrl: SHEET, requestId: 'r1', nonce: 'n1' }).shown, true);
  delete sandbox.window.matchMedia;
  assert.equal(topId(), PROMPT, order().join(', '));
}

check('the overlay of the action before it comes after the prompt, and goes under it', () => {
  reset();
  ask();
  // sessionStatus from open_tab's tick, once the prompt is up.
  viewportGlow.show('thinking');
  assert.equal(topId(), PROMPT, order().join(', '));
  const card = standUp(progressOverlay, PILL);
  progressOverlay.show();
  assert.equal(topId(), PROMPT, order().join(', '));
  below(GLOW, PROMPT);
  below(PILL, PROMPT);
  assert.equal(card.style.visibility, 'hidden', 'the status pill would stand in the same place, so it stays hidden');
  viewportGlow.show('acting');
  assert.equal(topId(), PROMPT, 'and so does every later one: ' + order().join(', '));
});

check('the target highlight and the replay controls go under the prompt too', () => {
  const target = makeElement('button');
  documentBody.appendChild(target);
  actionGlowOverlay.show(target);
  below(HIGHLIGHT, PROMPT);
  standUp(replayPlayerOverlay, REPLAY);
  replayPlayerOverlay.show();
  below(REPLAY, PROMPT);
  assert.equal(topId(), PROMPT, order().join(', '));
  assert.equal(promptMoves, 1, 'the prompt is not put into the page again, which would load its frame anew');
});

check('without popovers the prompt stays where it is, for the same reason', () => {
  const host = topLayer[topLayer.length - 1];
  host.removeAttribute('popover');
  const before = order();
  FSB.vaultPill.raise();
  assert.deepEqual(order(), before);
  assert.equal(promptMoves, 1);
});

reset();
console.log('\n--- top-layer order summary ---');
console.log('  passed:', passed);
console.log('  failed:', failed);
process.exit(failed > 0 ? 1 : 0);
