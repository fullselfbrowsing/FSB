'use strict';

/**
 * The glow on a tab the autopilot or an agent works in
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
const { readWorkerSource } = require('./helpers/worker-source.js');

const ROOT = path.resolve(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(ROOT, file), 'utf8');
const SOURCE = read('extension/content/tab-glow.js');
const ORIGIN = 'chrome-extension://x';
const flush = async () => { for (let i = 0; i < 6; i += 1) await new Promise((resolve) => setImmediate(resolve)); };

const tests = [];
const test = (name, fn) => tests.push([name, fn]);

// A page with these tags in its head, hidden or not. Pictures are drawn as
// text, so a test can read what a frame was made of: `icon:` the site's icon as
// it is, `orange:` the same after its pixels were rewritten, `halo@` one pass of
// the glow with its strength, `dot@` the dot with its alpha, `dim@` a whole
// picture drawn fainter. `unreadable` is the
// browser refusing an icon the page may not read (another site's, without CORS),
// `tainted` a canvas that may not be read once the icon is on it, and `pixels`
// what the canvas hands the script to recolour. `clock` is the time of day, which
// pages may share; it stands still until pass() moves it on. Without one a page
// starts on a beat the orange icon has. `minute` is a page Chrome slows once `slowed`
// is set: its timers run once a minute, this many ms after the full one, and as they
// were set for three seconds after the page has changed its icon.
const NOON = 1_800_000_000_000;
const SWAP = 1200;
const LATER = 100;
const MINUTE = 60000;
function makePage(head, options = {}) {
  const document = createDocument('');
  const headEl = document.createElement('head');
  document.documentElement.insertBefore(headEl, document.body);
  headEl.innerHTML = head || '';
  document.head = headEl;
  document.baseURI = 'https://shop.test/cart';
  document.readyState = 'complete';
  document.visibilityState = options.hidden === false ? 'visible' : 'hidden';
  const clock = options.clock || { now: NOON };
  const w = { document, asked: [], told: [], alive: true, reduced: options.reduced === true, clock, due: new Map(), shadows: [], put: null, icons: [], slowed: false };
  const create = document.createElement;
  document.createElement = (tag) => {
    const el = create(tag);
    if (tag === 'link') {
      const write = el.setAttribute;
      el.setAttribute = (name, value) => {
        // Chrome takes no notice of an address that is set again.
        if (name === 'href' && el.getAttribute('href') !== value) w.icons.push({ at: clock.now, href: value });
        write.call(el, name, value);
      };
    }
    if (tag === 'canvas') {
      const drawn = [];
      let sealed = false;   // the site's icon is on it, and `tainted` forbids reading it then
      let orange = false;   // its pixels were rewritten
      const saved = [];
      const c = {
        globalAlpha: 1, fillStyle: '', shadowColor: '', shadowBlur: 0, shadowOffsetX: 0,
        save() { saved.push([c.globalAlpha, c.fillStyle, c.shadowColor, c.shadowBlur, c.shadowOffsetX]); },
        restore() { [c.globalAlpha, c.fillStyle, c.shadowColor, c.shadowBlur, c.shadowOffsetX] = saved.pop(); },
        translate() {}, beginPath() {}, arc() {},
        // Only the shadow of what is drawn falls on the picture: a pass of the glow.
        glow() {
          if (!c.shadowOffsetX) return false;
          w.shadows.push(c.shadowColor);
          const strength = Number(/([\d.]+)\)$/.exec(c.shadowColor)[1]) * c.globalAlpha;
          drawn.push('halo@' + Number(strength.toFixed(3)));
          return true;
        },
        fill() { if (!c.glow()) drawn.push('dot@' + c.globalAlpha + '/' + c.fillStyle); },
        drawImage(image) {
          if (c.glow()) return;
          if (image.drawn) { drawn.push(c.globalAlpha === 1 ? image.drawn() : 'dim@' + c.globalAlpha + '(' + image.drawn() + ')'); return; }
          if (options.tainted) sealed = true;
          drawn.push('icon:' + image.src);
        },
        getImageData(_x, _y, width, height) {
          if (sealed) throw new Error('tainted');
          const data = new Uint8ClampedArray(width * height * 4);
          const pixels = options.pixels || [];
          for (let i = 0; i < width * height; i += 1) data.set(pixels[i] || [0, 0, 255, 255], i * 4);   // a blue icon, unless told
          return { data };
        },
        putImageData(image) { orange = true; w.put = Array.from(image.data); }
      };
      el.getContext = () => c;
      el.drawn = () => (orange ? drawn.join('+').replace(/^icon:/, 'orange:') : drawn.join('+'));
      el.toDataURL = () => {
        if (sealed) throw new Error('tainted');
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
    Date: { now: () => clock.now },
    setTimeout: (fn, ms) => { w.due.set(w.timed = (w.timed || 0) + 1, { fn, at: clock.now + ms + (options.late || 0) }); return w.timed; },
    setInterval: (fn, ms) => { w.due.set(w.timed = (w.timed || 0) + 1, { fn, at: clock.now + ms, every: ms }); return w.timed; },
    clearTimeout: (id) => { w.due.delete(id); },
    clearInterval: (id) => { w.due.delete(id); },
    FSB: {}
  };
  const awake = () => !w.slowed || (clock.now - options.minute) % MINUTE === 0
    || (w.icons.length > 0 && w.icons[w.icons.length - 1].at >= w.slowed && clock.now - w.icons[w.icons.length - 1].at < 3000);
  // What is due by now runs, in its order.
  w.run = () => {
    for (;;) {
      if (!awake()) return;
      const [next] = Array.from(w.due).filter(([, t]) => t.at <= clock.now).sort(([, a], [, b]) => a.at - b.at);
      if (!next) return;
      const [id, t] = next;
      if (t.every) t.at += t.every; else w.due.delete(id);
      t.fn();
    }
  };
  // Safari: the title is the document's own, and what changes it is told by hand (retitle).
  w.heard = {};
  context.addEventListener = (type, fn) => { w.heard[type] = fn; };
  const titleEl = () => headEl.querySelectorAll('title')[0] || null;
  context.Document = class {};
  Object.defineProperty(context.Document.prototype, 'title', {
    configurable: true,
    get: () => (titleEl() ? titleEl().textContent : ''),
    set: (text) => { w.wrote = (w.wrote || 0) + 1; if (!titleEl()) headEl.appendChild(document.createElement('title')); titleEl().textContent = String(text); }
  });
  w.watchers = [];
  context.MutationObserver = class { constructor(fn) { this.fn = fn; } observe() { w.watchers.push(this); } disconnect() { w.watchers = w.watchers.filter((o) => o !== this); } };
  w.strip = () => (titleEl() ? titleEl().textContent : '');   // what Safari's tab strip shows
  w.retitle = (text) => { if (typeof text === 'function') text(headEl); else titleEl().textContent = text; for (const o of w.watchers.slice()) o.fn(); };
  if (options.safari) { context.location.hostname = 'shop.test'; context.chrome.runtime.getURL = (file) => 'safari-web-extension://0A1B/' + file; }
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
    pass(ms) { pass(ms, [w]); },
    tick() { pass(SWAP, [w]); },
    timers: () => w.due.size
  });
}

// Time goes by, a few milliseconds at a time, for pages that share a clock.
function pass(ms, pages) {
  const { clock } = pages[0];
  for (const end = clock.now + ms; clock.now < end;) {
    clock.now = Math.min(end, clock.now + 50);
    for (const p of pages) p.run();
  }
}

const SHOP = '<link rel="stylesheet" href="/a.css"><link rel="icon" sizes="16x16" href="/i16.png"><link rel="shortcut icon" sizes="32x32" href="https://cdn.test/i32.png">';
const I32 = 'https://cdn.test/i32.png';

// The two pictures (design-system/decisions/0064). The bright one: two passes
// of the glow, then the icon in orange. The low one: the site's own icon. And
// the dot, where there is no icon to draw, which dims for its low one.
const PNG = 'data:image/png;base64,';
const bright = (icon) => PNG + 'halo@0.9+halo@0.9+orange:' + icon;
const low = (icon) => PNG + 'icon:' + icon;
const DOT = PNG + 'halo@0.9+halo@0.9+dot@1/#ff8c00';
const DOT_LOW = PNG + 'dim@0.45(halo@0.9+halo@0.9+dot@1/#ff8c00)';

test('a hidden tab the autopilot works in gets the site\'s icon in orange, with its glow', async () => {
  const p = makePage(SHOP);
  await p.set('working');
  assert.deepStrictEqual(p.asked, [{ url: 'https://cdn.test/i32.png', rules: 'anonymous' }], 'the icon that fills the picture');
  assert.strictEqual(p.ours().getAttribute('href'), bright(I32));
  assert.deepStrictEqual(p.links().map(([rel]) => rel), ['stylesheet', 'icon-aside', 'icon-aside', 'icon'], 'the page\'s icons are set aside and ours is last');
});

test('while it works the orange icon takes turns with the site\'s own', async () => {
  const p = makePage(SHOP);
  await p.set('working');
  assert.strictEqual(p.timers(), 1);
  p.tick();
  assert.strictEqual(p.ours().getAttribute('href'), low(I32), 'the low one: the site\'s icon as it is, with no glow');
  p.tick();
  assert.strictEqual(p.ours().getAttribute('href'), bright(I32), 'the bright one again');
});

test('the icon\'s main tone becomes the accent, lighter parts go pale and darker ones deep', async () => {
  // A blue icon with a white pixel, a black one and a clear one.
  const p = makePage(SHOP, { pixels: [[255, 255, 255, 255], [0, 0, 0, 255], [255, 255, 255, 0]] });
  await p.set('working');
  const px = (i) => p.put.slice(i * 4, i * 4 + 4);
  assert.deepStrictEqual([px(3), px(0), px(1), px(2)], [[255, 140, 0, 255], [255, 234, 209, 255], [97, 53, 0, 255], [255, 234, 209, 0]],
    'blue is the accent, white 82% of the way to white, black 62% of the way to black, and a clear pixel stays clear');
  assert.strictEqual(p.put.length, 24 * 24 * 4, 'the icon is 24px of the 32px picture');
  assert.ok(p.shadows.length > 0 && p.shadows.every((colour) => colour.startsWith('rgba(255, 140, 0, ')), 'and the glow is the accent');
});

test('the tab the user is on is marked as well while somebody works in it, and not for an answer', async () => {
  const p = makePage(SHOP, { hidden: false });
  await p.set('working', '', false);
  assert.strictEqual(p.ours().getAttribute('href'), bright(I32));
  p.tick();
  assert.strictEqual(p.ours().getAttribute('href'), bright(I32), 'not on the beat itself');
  p.pass(LATER);
  assert.strictEqual(p.ours().getAttribute('href'), low(I32), 'and then it takes turns there too');
  await p.show(false);
  await p.show(true);
  assert.deepStrictEqual([p.ours().getAttribute('href'), p.timers()], [low(I32), 1], 'coming and going changes nothing');
  await p.set('answer', 'session_1', false);
  assert.deepStrictEqual(p.links(), [['stylesheet', '/a.css'], ['icon', '/i16.png'], ['shortcut icon', 'https://cdn.test/i32.png']], 'the head is as the page made it');
  assert.strictEqual(p.timers(), 0);
  const q = makePage(SHOP, { hidden: false });
  await q.set('answer', 'session_1', false);
  assert.deepStrictEqual([q.ours(), q.asked.length, q.timers()], [null, 0, 0], 'nothing is drawn or asked for an answer in front');
});

// Decision 0089: the time of day says which picture is due, so no tab has to
// know of another. The one in front changes a little after the beat.
test('tabs marked at different times change together', async () => {
  const clock = { now: NOON + 130 };
  const pages = [];
  for (const after of [0, 400, 700, 1900]) {
    pass(after, pages.length ? pages : [{ clock, run() {} }]);
    const p = makePage(SHOP, { clock, hidden: pages.length % 2 === 0 });
    await p.set('working', '', pages.length % 2 === 0);
    pages.push(p);
  }
  const shown = () => pages.map((p) => p.ours().getAttribute('href'));
  let changes = 0;
  let last = shown();
  for (let i = 0; i < 240; i += 1) {   // 12 seconds
    pass(50, pages);
    const now = shown();
    const after = clock.now % SWAP;
    if (after >= LATER) assert.strictEqual(new Set(now).size, 1, `one picture in all of them, ${clock.now - NOON} ms in: ${now}`);
    if (now[0] !== last[0]) {
      changes += 1;
      assert.ok(after < 50, 'behind it changes on the beat');
    }
    if (now[1] !== last[1]) assert.ok(after >= LATER && after < LATER + 50, 'and in front a little later');
    last = now;
  }
  assert.deepStrictEqual([changes, pages.map((p) => p.timers())], [10, [1, 1, 1, 1]]);
});

// Chrome draws the tab strip 200 ms after the first change, with all that came by
// then, and macOS holds the timers of a tab behind back by up to 200 ms.
test('tabs behind whose timers come late still change in the same redraw as the tab in front', async () => {
  const clock = { now: NOON + 130 };
  const pages = [0, 150, 200].map((late) => makePage(SHOP, { clock, late, hidden: late > 0 }));
  for (const p of pages) await p.set('working', '', p !== pages[0]);
  const shown = () => pages.map((p) => p.ours().getAttribute('href'));
  const beats = new Map();
  let last = shown();
  for (let i = 0; i < 250; i += 1) {   // past the last one's late timers
    pass(50, pages);
    const now = shown();
    now.forEach((href, tab) => { if (href !== last[tab]) beats.set(Math.floor(clock.now / SWAP), [...(beats.get(Math.floor(clock.now / SWAP)) || []), clock.now]); });
    last = now;
  }
  assert.strictEqual(beats.size, 10);
  for (const times of beats.values()) {
    assert.strictEqual(times.length, 3);
    assert.ok(Math.max(...times) - Math.min(...times) <= 100, `with time to spare: ${times.map((at) => at % SWAP)}`);
  }
});

test('a beat that comes early or late shows the picture that is due, and the next one is on time', async () => {
  const p = makePage(SHOP);
  await p.set('working');
  const [beat] = p.due.values();
  assert.strictEqual(beat.at, NOON + SWAP);
  p.clock.now = NOON + SWAP - 1;   // a hair early
  p.due.clear();
  beat.fn();
  assert.deepStrictEqual([p.ours().getAttribute('href'), Array.from(p.due.values()).map((t) => t.at)], [bright(I32), [NOON + SWAP]], 'nothing changes yet, and it comes again at once');
  p.pass(1);
  assert.strictEqual(p.ours().getAttribute('href'), low(I32));
  // A browser that slows a hidden tab's timers wakes it seconds late.
  p.clock.now = NOON + 4 * SWAP + 700;
  p.run();
  assert.deepStrictEqual([p.ours().getAttribute('href'), Array.from(p.due.values()).map((t) => t.at)], [bright(I32), [NOON + 5 * SWAP]]);
});

// Found in review: a minute is 25 rounds of the two pictures, so a page that Chrome wakes once a minute
// had the same one due each time, and its tab stood still for as long as the work went on.
test('a tab that Chrome wakes once a minute goes on flashing after the first of them', async () => {
  for (let minute = 0; minute < 2 * SWAP; minute += 100) {
    const p = makePage(SHOP, { minute });
    await p.set('working', '', true);
    p.pass(2 * SWAP + 50);
    p.slowed = p.clock.now;   // five minutes behind
    p.pass(MINUTE);           // so it is woken once in here
    const from = p.clock.now;
    let changes = 0;
    let last = p.ours().getAttribute('href');
    while (p.clock.now < from + 10 * SWAP) {
      p.pass(50);
      const now = p.ours().getAttribute('href');
      if (now !== last) changes += 1;
      last = now;
      assert.strictEqual(now, Math.floor(p.clock.now / SWAP) % 2 === 0 ? bright(I32) : low(I32), `the picture that is due, woken ${minute} ms after the minute`);
    }
    assert.strictEqual(changes, 10, `woken ${minute} ms after the minute`);
  }
});

test('the icon changes once a beat, and a steady mark not at all', async () => {
  const changes = async (options, kind, behind, between = () => {}) => {
    const p = makePage(SHOP, options);
    await p.set(kind, 'one', behind);
    const from = p.icons.length;
    for (let beat = 0; beat < 10; beat += 1) {
      p.pass(SWAP + LATER / 2 - (p.clock.now % SWAP));
      await between(p);
      p.pass(LATER / 2);
    }
    return p.icons.length - from;
  };
  assert.strictEqual(await changes({}, 'working', true), 10);
  assert.strictEqual(await changes({ hidden: false }, 'working', false), 10);
  // The bar tells the page again just before the tab in front changes: it does then, and its beat finds the picture up.
  assert.strictEqual(await changes({ hidden: false }, 'working', false, (p) => p.set('working', 'one', false)), 10, 'in front nothing goes in between');
  assert.strictEqual(await changes({}, 'answer', true), 0);
  assert.strictEqual(await changes({ reduced: true }, 'working', true), 0);
});

test('a page on its way out has its own icon, which the history keeps', async () => {
  const head = [['stylesheet', '/a.css'], ['icon', '/i16.png'], ['shortcut icon', 'https://cdn.test/i32.png']];
  const p = makePage(SHOP, { hidden: false });
  await p.set('working');
  p.heard.beforeunload({});
  assert.deepStrictEqual(p.links(), head);
  await p.show(false);   // as a page does that goes
  await p.set('working', '', true);
  p.tick();
  await flush();
  assert.deepStrictEqual([p.links(), p.ours()], [head, null], 'nothing brings the mark back while it goes');
  p.pass(3000);
  assert.strictEqual(p.ours(), null);
  p.pass(1000);   // five seconds: it was a download, or the user chose to stay
  await flush();
  assert.ok(p.ours(), 'a page that stays has its mark again');
  // One that is over by then has none.
  p.heard.beforeunload({});
  await p.set(null);
  p.pass(6000);
  assert.deepStrictEqual([p.links(), p.timers()], [head, 0]);
});

test('a page that leaves while its pictures are drawn does not get the mark after all', async () => {
  const p = makePage(SHOP, { hidden: false });
  p.glow.set('working', '', false);
  p.heard.beforeunload({});
  await flush();
  assert.deepStrictEqual([p.asked.length, p.ours()], [1, null]);
});

test('a page brought back from the back-forward cache has its mark at once', async () => {
  const p = makePage(SHOP, { hidden: false });
  await p.set('working');
  p.heard.beforeunload({});
  p.heard.pageshow({ persisted: false });
  assert.strictEqual(p.ours(), null);
  p.heard.pageshow({ persisted: true });
  assert.deepStrictEqual([!!p.ours(), p.timers()], [true, 1]);
});

test('the mark goes when the run leaves the tab', async () => {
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
  assert.strictEqual(steady, bright(I32));
  p.tick();
  p.tick();
  p.tick();
  assert.strictEqual(p.ours().getAttribute('href'), steady, 'it does not take turns');
  // A page that changes its icon meanwhile (a mail count) does not take the mark's place.
  const count = p.document.createElement('link');
  count.setAttribute('rel', 'icon');
  count.setAttribute('sizes', '32x32');
  count.setAttribute('href', '/unread-3.png');
  p.document.head.appendChild(count);
  p.tick();
  await flush();
  assert.deepStrictEqual([p.links().pop()[0], count.getAttribute('rel'), /unread-3\.png/.test(p.asked.pop().url)], ['icon', 'icon-aside', true]);
  assert.strictEqual(p.ours().getAttribute('href'), bright('https://shop.test/unread-3.png'), 'the new icon, in orange');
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

test('with reduced motion the mark is steady', async () => {
  const p = makePage(SHOP, { reduced: true });
  await p.set('working');
  const steady = p.ours().getAttribute('href');
  p.tick();
  assert.deepStrictEqual([steady, p.ours().getAttribute('href')], [bright(I32), steady]);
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
test('an icon the page may not read itself leaves a dot, which dims for its low beat', async () => {
  const p = makePage(SHOP, { unreadable: true });
  await p.set('working');
  assert.deepStrictEqual(p.asked, [{ url: 'https://cdn.test/i32.png', rules: 'anonymous' }], 'asked by the page\'s own rules');
  assert.strictEqual(p.ours().getAttribute('href'), DOT);
  assert.deepStrictEqual(p.told, [], 'and the worker, which could fetch it, is not asked');
  assert.ok(!/sendMessage|fetch\(|XMLHttpRequest/.test(SOURCE), 'the script has no other way to an icon');
  p.tick();
  assert.strictEqual(p.ours().getAttribute('href'), DOT_LOW, 'a dot has no icon of its own to turn to');
});

test('an icon the canvas cannot be read with is left out', async () => {
  const p = makePage(SHOP, { tainted: true });
  await p.set('working');
  assert.strictEqual(p.ours().getAttribute('href'), DOT);
});

test('an icon written into the page is drawn from as it is', async () => {
  const p = makePage('<link rel="icon" href="data:image/svg+xml,OWN">');
  await p.set('working');
  assert.strictEqual(p.ours().getAttribute('href'), bright('data:image/svg+xml,OWN'));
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
  assert.ok(/^data:image\/png;base64,(halo@|icon:)/.test(p.ours().getAttribute('href')) && !p.ours().hasAttribute('sizes') && !p.ours().hasAttribute('type'), 'and ours the mark');
  find(p).setAttribute('href', '/unread-4.png');
  await p.set(null);   // before the next beat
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
  assert.strictEqual(q.asked.at(-1).url, 'https://shop.test/unread-1.png', 'the mark is drawn from it');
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

test('a script the extension left behind takes its mark away', async () => {
  const p = makePage(SHOP);
  await p.set('working');
  p.alive = false;   // the extension was reloaded
  p.tick();
  assert.deepStrictEqual([p.ours(), p.links().map(([rel]) => rel)], [null, ['stylesheet', 'icon', 'shortcut icon']]);
});

// ---- Safari: the mark is in the title (decision 0070) ----

test('Safari gets a sign before the title, and its icon links are left alone', async () => {
  const p = makePage('<title>Cart</title>' + SHOP, { safari: true });
  const links = p.links();
  await p.set('working');
  assert.deepStrictEqual([p.strip(), p.glow.shown(), p.links(), p.asked], ['\u25D0\u00A0Cart', true, links, []], 'a half circle while someone works');
  const writes = p.wrote;
  p.tick(); p.tick();
  assert.deepStrictEqual([p.strip(), p.wrote], ['\u25D0\u00A0Cart', writes], 'and it does not take turns: Safari writes each title into its history');
  await p.show(true);
  assert.deepStrictEqual([p.strip(), p.glow.shown(), p.heard.beforeunload], ['Cart', false, undefined], 'the tab the user is on has no sign');
  await p.show(false);
  await p.set('answer', 'one');
  assert.strictEqual(p.strip(), '\u25CF\u00A0Cart', 'a full circle for an answer');
  await p.show(true);
  assert.deepStrictEqual([p.strip(), p.glow.shown()], ['Cart', false], 'the user is here');
  await p.show(false);
  assert.strictEqual(p.strip(), 'Cart', 'and has seen it');
  await p.set('working', '', true);
  await p.set(null);
  assert.strictEqual(p.strip(), 'Cart');
});

test('Safari: the page keeps its title, whatever it writes there', async () => {
  const p = makePage('<title>Inbox</title>', { safari: true });
  await p.set('working');
  p.retitle('(1) Inbox');
  assert.strictEqual(p.strip(), '\u25D0\u00A0(1) Inbox', 'a new title gets the sign');
  const before = p.wrote;
  p.retitle('\u25D0\u00A0(1) Inbox');
  assert.strictEqual(p.wrote, before, 'one that has it is left alone');
  p.retitle('\u25CF\u00A0(2) \u25D0\u00A0Inbox');
  assert.strictEqual(p.strip(), '\u25D0\u00A0(2) Inbox', 'and never gets two');
  await p.set(null);
  assert.strictEqual(p.strip(), '(2) Inbox');
  p.retitle('\u25D0\u00A0(1) Inbox');   // a script of the page puts an old title back
  assert.strictEqual(p.strip(), '(1) Inbox', 'a sign that comes back with an old title goes again');
  p.retitle('\u25CF main.js');
  assert.strictEqual(p.strip(), '\u25CF main.js', "an editor's own dot is not ours: the space after it is a plain one");
});

test('Safari: FSB reads the title without its sign', async () => {
  const p = makePage('<title>Cart</title>', { safari: true });
  await p.set('working');
  assert.deepStrictEqual([p.strip(), p.context.document.title], ['\u25D0\u00A0Cart', 'Cart']);
  const adapter = read('extension/utils/platform-adapter.js');
  const worker = (platform) => { const ctx = vm.createContext({ console: { log() {} }, URL, __FSB_FORCE_PLATFORM__: platform, chrome: {} }); vm.runInContext(adapter, ctx); return ctx.FsbPlatform; };
  assert.deepStrictEqual(['\u25D0\u00A0Cart', '\u25CF\u00A0Cart', '\u25CF main.js', '', undefined].map(worker('safari').pageTitle), ['Cart', 'Cart', '\u25CF main.js', '', undefined]);
  assert.strictEqual(worker('chrome').pageTitle('\u25D0\u00A0Cart'), '\u25D0\u00A0Cart', 'Chrome has no such sign, so a title is never touched');
});

test("Safari: a page without a title shows its site's name with the sign, and no longer", async () => {
  const p = makePage('', { safari: true });
  await p.set('working');
  assert.strictEqual(p.strip(), '\u25D0\u00A0shop.test');
  await p.set('answer', 'one');
  assert.strictEqual(p.strip(), '\u25CF\u00A0shop.test');
  await p.set(null);
  assert.deepStrictEqual([p.strip(), p.context.document.head.querySelectorAll('title').length], ['', 0], 'our title goes');
  await p.set('working');
  p.retitle((head) => { const el = p.context.document.createElement('title'); el.textContent = 'Late'; head.appendChild(el); });
  assert.deepStrictEqual([p.strip(), p.context.document.head.querySelectorAll('title').length], ['\u25D0\u00A0Late', 1], "the page's own takes its place");
  const loading = makePage('', { safari: true });
  loading.context.document.readyState = 'loading';
  await loading.set('working');
  assert.strictEqual(loading.strip(), '', 'a page that still loads may bring its title yet');
});

test("Safari: the history keeps the page's own title", async () => {
  const p = makePage('<title>Cart</title>', { safari: true });
  await p.set('working');
  p.heard.pagehide({});
  assert.strictEqual(p.strip(), 'Cart');
  p.heard.pageshow({ persisted: true });
  assert.strictEqual(p.strip(), '\u25D0\u00A0Cart', 'a page brought back has it again');
  p.alive = false;   // the extension was updated: this script is an old one
  p.pass(5000);
  assert.deepStrictEqual([p.strip(), p.timers()], ['Cart', 0], 'its sign goes');
  p.retitle('Basket');
  assert.deepStrictEqual([p.strip(), p.watchers.length], ['Basket', 0], 'and it lets go');
});

test('Chrome keeps the icon and no title is touched', async () => {
  const p = makePage('<title>Cart</title>' + SHOP);
  await p.set('working');
  assert.deepStrictEqual([p.strip(), p.watchers.length, !!p.ours()], ['Cart', 0, true]);
});

test('the link is one a session recording leaves out', async () => {
  const p = makePage(SHOP);
  await p.set('working');
  assert.strictEqual(p.ours().getAttribute('data-fsb-overlay'), 'tab-glow');
  assert.ok(/skipElement: isFsbOverlay/.test(read('extension/content/page-recorder.js')) && /closest\('\[data-fsb-overlay\]'\)/.test(read('extension/content/page-recorder.js')), 'the recorder skips what carries data-fsb-overlay');
});

test('the mark is the overlay accent, and the script is injected before the bar\'s', () => {
  const token = /--fsb-ov-accent:\s*(#[0-9a-f]{6})/i.exec(read('design-system/tokens/overlay.css'));
  assert.ok(token && SOURCE.includes("const ACCENT = '" + token[1] + "';"), 'ACCENT is --fsb-ov-accent');
  const background = readWorkerSource();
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
