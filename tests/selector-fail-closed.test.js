'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const selectors = fs.readFileSync(path.join(__dirname, '../extension/content/selectors.js'), 'utf8');
const domState = fs.readFileSync(path.join(__dirname, '../extension/content/dom-state.js'), 'utf8');

test('selector handling preserves :has and does not broaden unsupported syntax', () => {
  const start = selectors.indexOf('  function sanitizeSelector(');
  const end = selectors.indexOf('  /**\n   * Resolve a compact ref', start);
  assert.ok(start >= 0 && end > start);
  const queried = [];
  const match = { id: 'matching-button' };
  const context = {
    FSB: { sessionId: 'test', elementCache: { get: () => null, set() {} } },
    logger: { warn() {}, debug() {} },
    document: { querySelector(selector) {
      queried.push(selector);
      if (selector.includes(':contains(')) throw new SyntaxError('unsupported');
      return selector === 'button:has(.ready)' ? match : null;
    } }
  };
  const helpers = vm.runInNewContext(`${selectors.slice(start, end)}\n({ sanitizeSelector, querySelectorWithShadow })`, context);
  assert.equal(helpers.querySelectorWithShadow('button:has(.ready)'), match);
  assert.equal(helpers.querySelectorWithShadow('button:contains("Send")'), null);
  assert.deepEqual(queried, ['button:has(.ready)', 'button:contains("Send")']);
});

test('a shadow-piercing selector reaches into a closed shadow root', () => {
  const start = selectors.indexOf('  function sanitizeSelector(');
  const end = selectors.indexOf('  /**\n   * Resolve a compact ref', start);
  const field = { id: 'inner' };
  const host = { shadowRoot: null };
  const closedRoot = { querySelector: (selector) => (selector === '#inner' ? field : null) };
  const context = {
    FSB: {
      sessionId: 'test',
      elementCache: { get: () => null, set() {} },
      openOrClosedShadowRoot: (element) => (element === host ? closedRoot : element.shadowRoot || null)
    },
    logger: { warn() {}, debug() {} },
    document: { querySelector: (selector) => (selector === 'closed-field' ? host : null) }
  };
  const helpers = vm.runInNewContext(`${selectors.slice(start, end)}\n({ querySelectorWithShadow })`, context);
  assert.equal(helpers.querySelectorWithShadow('closed-field >>> #inner'), field);
});

test('cached element is discarded when its selector condition changes', () => {
  const start = domState.indexOf('  class ElementCache {');
  const end = domState.indexOf('  const elementCache =', start);
  assert.ok(start >= 0 && end > start);
  const ElementCache = vm.runInNewContext(`${domState.slice(start, end)}\nElementCache`, { WeakRef });
  const cache = new ElementCache(5);
  let ready = true;
  const element = { isConnected: true, matches: () => ready };
  cache.set('button:has(.ready)', element);
  assert.equal(cache.get('button:has(.ready)'), element);
  ready = false;
  assert.equal(cache.get('button:has(.ready)'), null);
});

// The snapshot finds each element's ref while it writes the page out, and the
// focused element's ref for its header: one lookup each, not a scan of every
// ref (content/dom-analysis.js formatInlineRef, buildMarkdownSnapshot).
test('a compact ref is found from its element, for this generation only', () => {
  const start = domState.indexOf('  class RefMap {');
  const end = domState.indexOf('  const refMap = new RefMap();', start);
  assert.ok(start >= 0 && end > start);
  const RefMap = vm.runInNewContext(`${domState.slice(start, end)}\nRefMap`, { WeakRef, WeakMap });
  const refMap = new RefMap();
  const button = { isConnected: true };
  const field = { isConnected: true };
  const longName = 'Subscribe to the weekly newsletter about browsers, agents and the open web';

  assert.equal(refMap.register(button, '#go', 'button', longName.substring(0, 60), longName), 'e1');
  assert.equal(refMap.register(field, '#name', 'textbox', 'Your name'), 'e2');
  assert.equal(refMap.refFor(button), 'e1');
  assert.equal(refMap.refFor(field), 'e2');
  assert.equal(refMap.refFor({ isConnected: true }), null, 'an element the snapshot did not list');
  assert.equal(refMap.refFor(null), null);
  assert.equal(refMap.refFor('e1'), null);

  // The first ref stands, as the scan in registration order found it.
  assert.equal(refMap.register(button, '#go', 'button', 'Again'), 'e3');
  assert.equal(refMap.refFor(button), 'e1');

  // The entry keeps the whole name for the snapshot line; getInfo keeps the cut.
  assert.equal(refMap.map.get('e1').fullName, longName);
  assert.equal(refMap.getInfo('e1').name, longName.substring(0, 60));
  assert.equal(refMap.map.get('e2').fullName, 'Your name');

  const generation = refMap.generationId;
  refMap.reset();
  assert.equal(refMap.generationId, generation + 1);
  assert.equal(refMap.refFor(button), null, 'a reset forgets the old refs');
  // Numbers go on after a reset: a ref from an older snapshot must never name
  // another element.
  assert.equal(refMap.register(field, '#name', 'textbox', 'Your name'), 'e4');
  assert.equal(refMap.refFor(field), 'e4');
});
