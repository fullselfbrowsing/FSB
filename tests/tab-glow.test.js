'use strict';

/**
 * The glow on a tab the autopilot works in while the user is on another one
 * (extension/content/tab-glow.js), run in a small DOM (tests/helpers/mini-dom.js).
 * That the bar's state names the glow is in tests/heads-up-controller.test.js,
 * and which icon a real Chrome shows is in tests/tab-glow-browser.test.mjs.
 *
 * Run: node tests/tab-glow.test.js
 */

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { createDocument } = require('./helpers/mini-dom');

const ROOT = path.resolve(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(ROOT, file), 'utf8');
const SOURCE = read('extension/content/tab-glow.js');
const ORIGIN = 'chrome-extension://x';
const flush = async () => { for (let i = 0; i < 6; i += 1) await new Promise((resolve) => setImmediate(resolve)); };

const tests = [];
const test = (name, fn) => tests.push([name, fn]);

// A page with these tags in its head, hidden or not. Pictures are drawn as
// text, so a test can read what a frame was made of. `unreadable` is the
// browser refusing an icon the page may not read (another site's, without CORS).
function makePage(head, options = {}) {
  const document = createDocument('');
  const headEl = document.createElement('head');
  document.documentElement.insertBefore(headEl, document.body);
  headEl.innerHTML = head || '';
  document.head = headEl;
  document.baseURI = 'https://shop.test/cart';
  document.readyState = 'complete';
  document.visibilityState = options.hidden === false ? 'visible' : 'hidden';
  const w = { document, asked: [], told: [], alive: true, reduced: options.reduced === true, ticks: [] };
  const create = document.createElement;
  document.createElement = (tag) => {
    const el = create(tag);
    if (tag === 'canvas') {
      const drawn = [];
      const c = { globalAlpha: 1, beginPath() {}, arc() {}, fill() { drawn.push('dot@' + c.globalAlpha); }, roundRect() {}, stroke() { drawn.push('ring@' + c.globalAlpha + '/' + c.strokeStyle); },
        drawImage(image) { if (options.tainted) w.tainted = true; drawn.push('icon:' + image.src); } };
      el.getContext = () => c;
      el.toDataURL = () => {
        if (w.tainted) { w.tainted = false; throw new Error('tainted'); }
        return 'data:image/png;base64,' + drawn.join('+');
      };
    }
    return el;
  };
  const context = {
    document, console, Promise, URL,
    location: { protocol: options.protocol || 'https:', origin: 'https://shop.test', href: 'https://shop.test/cart' },
    chrome: {
      runtime: {
        get id() { return w.alive ? 'x' : undefined; },
        getURL: (file) => ORIGIN + '/' + file,
        sendMessage: async (message) => { w.told.push(message); }
      }
    },
    Image: class {
      set src(value) {
        this.address = value;
        w.asked.push({ url: value, rules: this.crossOrigin || 'none' });
        setImmediate(() => (options.unreadable && this.crossOrigin ? this.onerror() : this.onload()));
      }
      get src() { return this.address; }
    },
    matchMedia: () => ({ matches: w.reduced }),
    setInterval: (fn) => { w.ticks.push(fn); return w.ticks.length; },
    clearInterval: (id) => { if (id) w.ticks[id - 1] = null; },
    FSB: {}
  };
  context.window = context.top = context.globalThis = context;
  vm.createContext(context);
  vm.runInContext(SOURCE, context, { filename: 'content/tab-glow.js' });
  const glow = context.FSB.tabGlow;
  return Object.assign(w, {
    glow, context,
    links: () => Array.from(document.querySelectorAll('link')).map((el) => [el.getAttribute('rel'), el.getAttribute('href')]),
    ours: () => document.querySelectorAll('link').filter((el) => el.getAttribute('data-fsb-overlay') === 'tab-glow' && el.getAttribute('rel') === 'icon')[0] || null,
    async set(kind, id, behind) { glow.set(kind, id, behind); await flush(); },
    async show(visible) {
      document.visibilityState = visible ? 'visible' : 'hidden';
      document.dispatchEvent({ type: 'visibilitychange', target: document });
      await flush();
    },
    tick() { const fn = w.ticks.filter(Boolean).pop(); if (fn) fn(); },
    timers: () => w.ticks.filter(Boolean).length
  });
}

const SHOP = '<link rel="stylesheet" href="/a.css"><link rel="icon" sizes="16x16" href="/i16.png"><link rel="shortcut icon" sizes="32x32" href="https://cdn.test/i32.png">';

test('a hidden tab the autopilot works in gets the ring around the site\'s icon', async () => {
  const p = makePage(SHOP);
  await p.set('working');
  assert.deepStrictEqual(p.asked, [{ url: 'https://cdn.test/i32.png', rules: 'anonymous' }], 'the icon that fills the picture');
  assert.strictEqual(p.ours().getAttribute('href'), 'data:image/png;base64,icon:https://cdn.test/i32.png+ring@1/#ff8c00');
  assert.deepStrictEqual(p.links().map(([rel]) => rel), ['stylesheet', 'icon-aside', 'icon-aside', 'icon'], 'the page\'s icons are set aside and ours is last');
});

test('it breathes: the two pictures take turns', async () => {
  const p = makePage(SHOP);
  await p.set('working');
  assert.strictEqual(p.timers(), 1);
  p.tick();
  assert.ok(/ring@0\.45/.test(p.ours().getAttribute('href')), 'the dim one');
  p.tick();
  assert.ok(/ring@1\//.test(p.ours().getAttribute('href')), 'the bright one again');
});

test('a tab the user is on has no ring, and it goes when they come', async () => {
  const p = makePage(SHOP, { hidden: false });
  await p.set('working');
  assert.deepStrictEqual([p.ours(), p.asked.length], [null, 0], 'nothing is drawn or asked for a tab in front');
  await p.show(false);
  assert.ok(p.ours());
  await p.show(true);
  assert.deepStrictEqual(p.links(), [['stylesheet', '/a.css'], ['icon', '/i16.png'], ['shortcut icon', 'https://cdn.test/i32.png']], 'the head is as the page made it');
  assert.strictEqual(p.timers(), 0);
});

test('the ring goes when the run leaves the tab', async () => {
  const p = makePage(SHOP);
  await p.set('working');
  await p.set(null);
  assert.deepStrictEqual([p.ours(), p.links().length, p.timers()], [null, 3, 0]);
});

test('an answer is marked, steady, until the user has had the page before them', async () => {
  const p = makePage(SHOP);
  await p.set('working');
  await p.set('answer', 'session_1');
  const steady = p.ours().getAttribute('href');
  assert.ok(/ring@1\//.test(steady));
  p.tick();
  p.tick();
  p.tick();
  assert.strictEqual(p.ours().getAttribute('href'), steady, 'it does not breathe');
  // A page that changes its icon meanwhile (a mail count) does not take the ring's place.
  const count = p.document.createElement('link');
  count.setAttribute('rel', 'icon');
  count.setAttribute('sizes', '32x32');
  count.setAttribute('href', '/unread-3.png');
  p.document.head.appendChild(count);
  p.tick();
  await flush();
  assert.deepStrictEqual([p.links().pop()[0], count.getAttribute('rel'), /unread-3\.png/.test(p.asked.pop().url)], ['icon', 'icon-aside', true]);
  assert.ok(/ring@1\//.test(p.ours().getAttribute('href')));
  await p.show(true);
  assert.strictEqual(p.ours(), null);
  await p.show(false);
  assert.strictEqual(p.ours(), null, 'an answer the user has seen is not marked again');
  await p.set('answer', 'session_2');
  assert.ok(p.ours(), 'the next one is');
});

// Found in review: while an agent works in a tab, Chrome tells its page that it
// is visible (utils/visibility-lease.js), wherever the tab is. Only the worker knows.
test('a page that is told it is visible goes by what the worker says', async () => {
  const p = makePage(SHOP, { hidden: false });
  await p.set('working', '', true);
  assert.ok(p.ours(), 'the user is on another tab');
  await p.set('answer', 'session_1', true);
  assert.ok(p.ours(), 'the answer is not taken for seen');
  await p.show(false);   // the page is let go, and knows that it is hidden
  assert.ok(p.ours());
  await p.show(true);
  await p.set('answer', 'session_1', false);
  assert.strictEqual(p.ours(), null, 'the user has come');
  await p.set('answer', 'session_1', true);
  assert.strictEqual(p.ours(), null, 'and has seen it');
});

test('with reduced motion the ring is steady', async () => {
  const p = makePage(SHOP, { reduced: true });
  await p.set('working');
  const steady = p.ours().getAttribute('href');
  p.tick();
  assert.deepStrictEqual([/ring@1\//.test(steady), p.ours().getAttribute('href')], [true, steady]);
});

test('a page that names no icon gets the site\'s favicon.ico, and keeps a link to it after', async () => {
  const p = makePage('');
  await p.set('working');
  assert.strictEqual(p.asked[0].url, 'https://shop.test/favicon.ico');
  await p.set(null);
  assert.deepStrictEqual(p.links(), [['icon', 'https://shop.test/favicon.ico']], 'so the tab does not keep our picture');
  // The next time that link is the page's: it is set aside and put back.
  await p.set('working');
  assert.deepStrictEqual(p.links().map(([rel]) => rel), ['icon-aside', 'icon']);
  await p.set(null);
  assert.deepStrictEqual(p.links(), [['icon', 'https://shop.test/favicon.ico']]);
});

// The page can read the picture in our link. An icon it may not read itself
// (another site's, an address on the user's network) must not get into it.
test('an icon the page may not read itself leaves a dot in the ring', async () => {
  const p = makePage(SHOP, { unreadable: true });
  await p.set('working');
  assert.deepStrictEqual(p.asked, [{ url: 'https://cdn.test/i32.png', rules: 'anonymous' }], 'asked by the page\'s own rules');
  assert.strictEqual(p.ours().getAttribute('href'), 'data:image/png;base64,dot@1+ring@1/#ff8c00');
  assert.deepStrictEqual(p.told, [], 'and the worker, which could fetch it, is not asked');
  assert.ok(!/sendMessage|fetch\(|XMLHttpRequest/.test(SOURCE), 'the script has no other way to an icon');
});

test('an icon the canvas cannot be read with is left out', async () => {
  const p = makePage(SHOP, { tainted: true });
  await p.set('working');
  assert.strictEqual(p.ours().getAttribute('href'), 'data:image/png;base64,dot@1+ring@1/#ff8c00');
});

test('an icon written into the page is drawn as it is', async () => {
  const p = makePage('<link rel="icon" href="data:image/svg+xml,OWN">');
  await p.set('working');
  assert.strictEqual(p.ours().getAttribute('href'), 'data:image/png;base64,icon:data:image/svg+xml,OWN+ring@1/#ff8c00');
});

test('an icon the page adds or changes meanwhile is set aside and drawn', async () => {
  const p = makePage(SHOP);
  await p.set('working');
  const added = p.document.createElement('link');
  added.setAttribute('rel', 'icon');
  added.setAttribute('sizes', '32x32');
  added.setAttribute('href', '/ci-failed.png');
  p.document.head.appendChild(added);
  p.tick();
  await flush();
  assert.strictEqual(p.asked[p.asked.length - 1].url, 'https://shop.test/ci-failed.png');
  assert.deepStrictEqual(p.links().map(([rel]) => rel), ['stylesheet', 'icon-aside', 'icon-aside', 'icon-aside', 'icon'], 'ours is last again');
  // A rel the page sets back itself is the page's to keep.
  added.setAttribute('rel', 'icon alternate');
  await p.set(null);
  assert.deepStrictEqual(p.links().map(([rel]) => rel), ['stylesheet', 'icon', 'shortcut icon', 'icon alternate']);
});

// Found in review: with its own links set aside, a page that looks for its icon
// link finds ours, and what it wrote there was drawn over and lost.
test('an icon the page writes to our link becomes its own', async () => {
  const find = (p) => p.document.querySelectorAll('link').find((el) => (el.getAttribute('rel') || '').split(/\s+/).includes('icon'));
  const p = makePage(SHOP);
  await p.set('working');
  Object.entries({ href: '/unread-3.png', sizes: '32x32', type: 'image/png' }).forEach(([name, value]) => find(p).setAttribute(name, value));
  p.tick();
  await flush();
  assert.deepStrictEqual(p.links().slice(0, 3), [['stylesheet', '/a.css'], ['icon-aside', '/unread-3.png'], ['icon-aside', 'https://cdn.test/i32.png']], 'its first icon link has it');
  assert.ok(/ring@/.test(p.ours().getAttribute('href')) && !p.ours().hasAttribute('sizes') && !p.ours().hasAttribute('type'), 'and ours the ring');
  find(p).setAttribute('href', '/unread-4.png');
  await p.show(true);   // before the next beat
  assert.deepStrictEqual(p.links().slice(1), [['icon', '/unread-4.png'], ['shortcut icon', 'https://cdn.test/i32.png']]);
  const [icon] = p.document.querySelectorAll('link').slice(1);
  assert.deepStrictEqual([icon.getAttribute('sizes'), icon.getAttribute('type')], ['32x32', 'image/png']);

  // A page that named no icon: the link it found is its own from then on.
  const q = makePage('');
  await q.set('working');
  const kept = find(q);
  kept.setAttribute('href', '/unread-1.png');
  q.tick();
  await flush();
  assert.strictEqual(q.asked.at(-1).url, 'https://shop.test/unread-1.png', 'the ring is drawn round it');
  assert.deepStrictEqual([q.links().map(([rel]) => rel), kept.hasAttribute('data-fsb-overlay')], [['icon-aside', 'icon'], false]);
  await q.set(null);
  assert.deepStrictEqual(q.links(), [['icon', '/unread-1.png']]);
  await q.set('working');
  find(q).setAttribute('href', '/unread-2.png');
  await q.set(null);
  assert.deepStrictEqual(q.links(), [['icon', '/unread-2.png']]);

  const r = makePage('');
  await r.set('working');
  find(r).setAttribute('href', '/unread-1.png');
  await r.set(null);   // before the next beat
  assert.deepStrictEqual(r.links(), [['icon', '/unread-1.png']]);
});

test('a page whose CSP takes no data: pictures gets FSB\'s own icon, steady', async () => {
  const p = makePage(SHOP);
  await p.set('working');
  p.document.dispatchEvent({ type: 'securitypolicyviolation', target: p.document, blockedURI: 'data', effectiveDirective: 'img-src' });
  await flush();
  p.tick();
  p.tick();
  assert.deepStrictEqual([p.ours().getAttribute('href'), p.asked.length], [ORIGIN + '/assets/icon48.png', 1], 'and it stays that one');
  // Another page's violation, or one of another kind, changes nothing.
  const q = makePage(SHOP);
  await q.set('working');
  q.document.dispatchEvent({ type: 'securitypolicyviolation', target: q.document, blockedURI: 'https://ads.test/x.js', effectiveDirective: 'script-src' });
  await flush();
  assert.ok(/^data:image\/png/.test(q.ours().getAttribute('href')));
});

test('a script the extension left behind takes its ring away', async () => {
  const p = makePage(SHOP);
  await p.set('working');
  p.alive = false;   // the extension was reloaded
  p.tick();
  assert.deepStrictEqual([p.ours(), p.links().map(([rel]) => rel)], [null, ['stylesheet', 'icon', 'shortcut icon']]);
});

test('the link is one a session recording leaves out', async () => {
  const p = makePage(SHOP);
  await p.set('working');
  assert.strictEqual(p.ours().getAttribute('data-fsb-overlay'), 'tab-glow');
  assert.ok(/skipElement: isFsbOverlay/.test(read('extension/content/page-recorder.js')) && /closest\('\[data-fsb-overlay\]'\)/.test(read('extension/content/page-recorder.js')), 'the recorder skips what carries data-fsb-overlay');
});

test('the ring is the overlay accent, and the script is injected before the bar\'s', () => {
  const token = /--fsb-ov-accent:\s*(#[0-9a-f]{6})/i.exec(read('design-system/tokens/overlay.css'));
  assert.ok(token && SOURCE.includes("const ACCENT = '" + token[1] + "';"), 'ACCENT is --fsb-ov-accent');
  const background = read('extension/background.js');
  const list = background.slice(background.indexOf('const CONTENT_SCRIPT_FILES = ['), background.indexOf('];', background.indexOf('const CONTENT_SCRIPT_FILES = [')));
  assert.ok(list.indexOf("'content/tab-glow.js'") > list.indexOf("'content/init.js'") && list.indexOf("'content/tab-glow.js'") < list.indexOf("'content/heads-up.js'"));
});

(async () => {
  let failed = 0;
  for (const [name, fn] of tests) {
    try {
      await fn();
      console.log('  PASS ' + name);
    } catch (error) {
      failed += 1;
      console.error('  FAIL ' + name + '\n' + (error && error.stack || error));
    }
  }
  console.log(`tab-glow: ${tests.length - failed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})();
