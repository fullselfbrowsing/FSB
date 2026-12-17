'use strict';

// Element readiness in a hidden document.
//
// A tab that is not the active one in its window is hidden: it gets no
// animation frames and does not run smooth scrolls. open_tab opens tabs in
// the background by default, so an MCP host's action on an element outside
// the viewport used to wait for a frame that never came, until the action's
// deadline, and did nothing.
//
// Loads the real extension/content/accessibility.js into a vm context and
// checks that:
//   - the stability check finishes without an animation frame, in a hidden
//     document and in a visible one whose frames have stalled;
//   - it still uses the frame when frames arrive;
//   - scrolling an element into view is instant in a hidden document and
//     smooth in a visible one;
//   - the two scroll tools in actions.js take the same behaviour;
//   - a long smooth scroll is waited out before the element is used;
//   - an element the hidden page never rendered fails with a note that names
//     the hidden tab, and content/messaging.js gives that failure the
//     TAB_HIDDEN code the MCP server maps to "bring the tab forward".
//
// Node 20 compatible; binds no port.

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const repoRoot = path.resolve(__dirname, '..');
const accessibilitySource = fs.readFileSync(path.join(repoRoot, 'extension/content/accessibility.js'), 'utf8');
const actionsSource = fs.readFileSync(path.join(repoRoot, 'extension/content/actions.js'), 'utf8');
const messagingSource = fs.readFileSync(path.join(repoRoot, 'extension/content/messaging.js'), 'utf8');

function load({ hidden, frames }) {
  const calls = { frames: 0 };
  const logger = { debug() {}, info() {}, warn() {}, error() {}, log() {} };
  const FSB = { logger, _modules: {} };
  const document = { visibilityState: hidden ? 'hidden' : 'visible', querySelectorAll: () => [] };
  const window = { FSB, innerWidth: 1000, innerHeight: 700, scrollBy() {} };
  const sandbox = {
    window,
    document,
    console,
    setTimeout,
    clearTimeout,
    getComputedStyle: () => ({ position: 'static' }),
    requestAnimationFrame: (callback) => {
      calls.frames += 1;
      if (frames) setTimeout(callback, 5);
      return calls.frames;
    },
  };
  vm.createContext(sandbox);
  vm.runInContext(accessibilitySource, sandbox, { filename: 'accessibility.js' });
  return { FSB, calls, document };
}

function element(top) {
  const scrolls = [];
  return {
    scrolls,
    getBoundingClientRect: () => ({ top, left: 10, bottom: top + 20, right: 110, width: 100, height: 20 }),
    scrollIntoView: (options) => scrolls.push(options),
  };
}

async function timed(promise) {
  const started = Date.now();
  const value = await promise;
  return { value, ms: Date.now() - started };
}

test('the stability check finishes in a hidden document, which gets no animation frames', async () => {
  const { FSB, calls } = load({ hidden: true, frames: false });
  const { value, ms } = await timed(FSB.checkElementStable(element(1200), 300));
  assert.equal(value.passed, true);
  assert.ok(ms < 250, `took ${ms} ms`);
  assert.equal(calls.frames, 0, 'a hidden document is not asked for a frame');
});

test('the stability check finishes in a visible document whose frames have stalled', async () => {
  const { FSB, calls } = load({ hidden: false, frames: false });
  const { value, ms } = await timed(FSB.checkElementStable(element(100), 300));
  assert.equal(value.passed, true);
  assert.ok(ms < 600, `took ${ms} ms`);
  assert.equal(calls.frames, 1);
});

test('the stability check still uses the animation frame when frames arrive', async () => {
  const { FSB, calls } = load({ hidden: false, frames: true });
  const { value, ms } = await timed(FSB.checkElementStable(element(100), 300));
  assert.equal(value.passed, true);
  assert.equal(calls.frames, 1);
  assert.ok(ms < 90, `the frame, not the fallback timer, should settle it; took ${ms} ms`);
});

test('scrolling into view is instant in a hidden document and smooth in a visible one', async () => {
  const hidden = load({ hidden: true, frames: false });
  const below = element(1200);
  const scrolled = await hidden.FSB.scrollIntoViewIfNeeded(below);
  assert.equal(scrolled.scrolled, true);
  assert.equal(below.scrolls.length, 1);
  assert.equal(below.scrolls[0].behavior, 'instant');
  assert.equal(hidden.FSB.scrollBehavior(), 'instant');

  const visible = load({ hidden: false, frames: true });
  const belowVisible = element(1200);
  await visible.FSB.scrollIntoViewIfNeeded(belowVisible);
  assert.equal(belowVisible.scrolls[0].behavior, 'smooth');
  assert.equal(visible.FSB.scrollBehavior(), 'smooth');
});

test('an element already in view is not scrolled, hidden or not', async () => {
  for (const hiddenState of [true, false]) {
    const { FSB } = load({ hidden: hiddenState, frames: !hiddenState });
    const inView = element(300);
    const result = await FSB.scrollIntoViewIfNeeded(inView);
    assert.equal(result.scrolled, false);
    assert.equal(inView.scrolls.length, 0);
  }
});

test('the behaviour follows the document when it becomes hidden later', () => {
  const { FSB, document } = load({ hidden: false, frames: true });
  assert.equal(FSB.scrollBehavior(), 'smooth');
  document.visibilityState = 'hidden';
  assert.equal(FSB.scrollBehavior(), 'instant');
});

test('the scroll tools in actions.js take the same behaviour', () => {
  const uses = actionsSource.match(/FSB\.scrollBehavior\(\)/g) || [];
  assert.equal(uses.length, 2, 'ensureCoordinatesVisible and scrollToElement');
  const literalSmooth = actionsSource.match(/behavior:\s*'smooth'/g) || [];
  assert.equal(literalSmooth.length, 0, "no scroll in actions.js is hard-coded to 'smooth'");
  assert.equal((accessibilitySource.match(/behavior:\s*'smooth'/g) || []).length, 0);
});

// Moves from below the viewport to its middle over durationMs once scrolled.
function movingElement(durationMs) {
  const scrolls = [];
  let startedAt = null;
  return {
    scrolls,
    getBoundingClientRect: () => {
      const progress = startedAt === null ? 0 : Math.min(1, (Date.now() - startedAt) / durationMs);
      const top = 1200 - (1200 - 340) * progress;
      return { top, left: 10, bottom: top + 20, right: 110, width: 100, height: 20 };
    },
    scrollIntoView: (options) => { scrolls.push(options); startedAt = Date.now(); },
  };
}

test('a long smooth scroll is waited out before the element is used', async () => {
  const { FSB } = load({ hidden: false, frames: true });
  const moving = movingElement(700);
  const { ms } = await timed(FSB.scrollIntoViewIfNeeded(moving));
  assert.equal(moving.scrolls[0].behavior, 'smooth');
  assert.ok(ms >= 700, `returned after ${ms} ms, while the element was still moving`);
  assert.ok(ms < 1900, `took ${ms} ms`);
});

function unrendered() {
  return {
    getBoundingClientRect: () => ({ top: 0, left: 0, bottom: 0, right: 0, width: 0, height: 0 }),
    hasAttribute: () => false,
    getAttribute: () => null,
    scrollIntoView() {},
  };
}

test('an element a hidden page never rendered fails with a note that names the hidden tab', async () => {
  const hidden = load({ hidden: true, frames: false });
  const note = hidden.FSB.HIDDEN_TAB_NOTE;
  assert.match(note, /background/);
  assert.match(note, /switch_tab active:true/);
  const result = await hidden.FSB.ensureElementReady(unrendered(), 'click');
  assert.equal(result.ready, false);
  assert.equal(result.tabHidden, true);
  assert.equal(result.failureReason, 'Element has zero dimensions. ' + note);

  const visible = load({ hidden: false, frames: true });
  const plain = await visible.FSB.ensureElementReady(unrendered(), 'click');
  assert.equal(plain.failureReason, 'Element has zero dimensions', 'a visible page gets no note');
  assert.equal(plain.tabHidden, false);
});

function loadHiddenTabCode(FSB) {
  const start = messagingSource.indexOf('  function hiddenTabCode(');
  const end = messagingSource.indexOf('\n  }\n', start);
  assert.ok(start !== -1 && end !== -1, 'messaging.js defines hiddenTabCode');
  return vm.runInNewContext(`${messagingSource.slice(start, end + 4)}\nhiddenTabCode`, { FSB, String });
}

test('a failed action carrying the note gets the TAB_HIDDEN code, and nothing else does', () => {
  const { FSB } = load({ hidden: true, frames: false });
  const code = loadHiddenTabCode(FSB);
  const error = `Element not ready: Element has zero dimensions. ${FSB.HIDDEN_TAB_NOTE}`;
  assert.deepEqual({ ...code({ success: false, error }) }, { errorCode: 'TAB_HIDDEN' });
  assert.equal(code({ success: false, error: 'Element not ready: Element has zero dimensions' }), null);
  assert.equal(code({ success: true, error }), null, 'a success is left alone');
  assert.equal(code({ success: false, error, errorCode: 'ACTION_RESPONSE_TIMEOUT' }), null, 'a code already set wins');
  assert.equal(code({ success: false, error, code: 'TAB_NOT_FOREGROUND' }), null);
  assert.equal(code(null), null);
  assert.ok(messagingSource.includes('...hiddenTabCode(result),'), 'the executeAction response carries the code');
});
