'use strict';

/**
 * The bar on the page: content/heads-up.js drawn on the real pill
 * (content/visual-feedback.js, content/pill-placement.js) in a small DOM.
 *
 * The worker's side is a list of what the page asked for (w.asked) and the
 * states a test hands over with w.apply(). Layout is not tested here: the
 * headless Chrome test in tests/browser-editing-actions.test.mjs checks where
 * the buttons land at each position.
 *
 * Run: node tests/heads-up-bar.test.js
 */

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { createDocument, makeEvent } = require('./helpers/mini-dom');

const ROOT = path.resolve(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(ROOT, file), 'utf8');
const EN = JSON.parse(read('extension/_locales/en/messages.json'));
const SOURCES = ['utils/ui-locale.js', 'utils/overlay-state.js', 'utils/pill-position.js', 'content/pill-placement.js', 'content/visual-feedback.js', 'content/heads-up.js']
  .map((file) => [file, read('extension/' + file)]);
const flush = () => new Promise((resolve) => setImmediate(resolve));
const ORIGIN = 'chrome-extension://x';

const missing = new Set();   // words the page showed that the catalog lacks

function makePage(options = {}) {
  const document = createDocument('<button id="own">Page</button><iframe id="ad"></iframe>');
  const w = { document, clock: 1000, asked: [], frames: [], listeners: {}, timers: new Map(), saved: [], reduced: options.reduced === true, alive: true };
  const Element = document.createElement('div').constructor;
  const create = document.createElement;
  document.createElement = (tag) => {
    const el = create(tag);
    el.attachShadow = (init) => {
      const root = create('shadow-root');
      w.shadowMode = init.mode;
      root.parentNode = el;   // inside the host, and out of the page's reach
      w.root = root;
      return root;
    };
    el.getBoundingClientRect = () => ({ left: 0, top: 0, right: 100, bottom: 40, width: 100, height: 40, x: 0, y: 0 });
    el.setPointerCapture = el.releasePointerCapture = () => {};
    el.hasPointerCapture = () => false;
    el.remove = () => { if (el.parentNode) el.parentNode.removeChild(el); };
    Object.defineProperty(el, 'isConnected', { get: () => document.contains(el) });
    if (tag === 'canvas') el.getContext = () => ({ measureText: (text) => ({ width: text.length * 6.5 }) });
    if (tag === 'iframe') {
      const frame = { el, posts: [] };
      el.contentWindow = { postMessage: (message, origin, ports) => { frame.port = ports[0]; frame.posts.push({ message, origin }); } };
      w.frames.push(frame);
    }
    return el;
  };
  document.hasFocus = () => true;
  let timer = 0;
  const setTimer = (fn, ms) => { timer += 1; w.timers.set(timer, { fn, at: w.clock + (ms || 0) }); return timer; };
  const chrome = {
    runtime: {
      get id() { return w.alive ? 'x' : undefined; },
      getURL: (file) => (options.origin || ORIGIN) + '/' + file,
      onMessage: { addListener() {} },
      sendMessage: async (message) => {
        if (message.do === 'token') return { token: 'token-' + message.role };
        w.asked.push(message.do);
        return message.do === 'state' ? w.answer : { ok: true };
      }
    },
    i18n: { getUILanguage: () => 'en', getMessage: () => '' },
    storage: {
      onChanged: { addListener: (fn) => { w.changed = fn; } },
      local: { get: async () => ({ fsbPillPosition: options.position }), set: async (patch) => { w.saved.push(patch); } }
    }
  };
  const context = {
    document, chrome, console, Promise, URL, Intl, AbortController, HTMLElement: Element,
    performance: { now: () => w.clock }, Date: class extends Date { static now() { return w.clock; } },
    setTimeout: setTimer, clearTimeout: (id) => w.timers.delete(id), setInterval: () => 0, clearInterval() {},
    requestAnimationFrame: () => 0, cancelAnimationFrame() {},
    getComputedStyle: () => ({ getPropertyValue: () => '#ff8c00', width: '0', height: '0' }),
    ResizeObserver: class { observe() {} unobserve() {} },
    MutationObserver: class { observe() {} disconnect() {} },
    MessageChannel: class {
      constructor() {
        this.port2 = { sent: [], postMessage: (data) => this.port1.onmessage({ data }) };
        this.port1 = { postMessage: (data) => this.port2.sent.push(structuredClone(data)), close: () => { this.port2.closed = true; } };
      }
    },
    matchMedia: () => ({ matches: w.reduced, addListener() {}, addEventListener() {}, removeEventListener() {} }),
    addEventListener: (type, fn) => { (w.listeners[type] = w.listeners[type] || []).push(fn); },
    removeEventListener: (type, fn) => { w.listeners[type] = (w.listeners[type] || []).filter((one) => one !== fn); },
    FSB: { _modules: {}, logger: { log() {}, info() {}, warn() {}, error: console.error, debug() {} } }
  };
  context.globalThis = context.window = context.self = context;
  context.top = options.inFrame ? {} : context;
  vm.createContext(context);
  for (const [file, source] of SOURCES) vm.runInContext(source, context, { filename: file });
  const locale = context.fsbUiLocale;
  locale.setCatalog('en', Object.fromEntries(Object.entries(EN).map(([key, value]) => [key, value.message])));
  const text = locale.text;
  locale.text = (key, english, subs) => {
    if (!EN[key] || EN[key].message !== english) missing.add(key + ' = ' + english);
    return text(key, english, subs);
  };
  const FSB = context.FSB;
  return Object.assign(w, {
    window: context, locale, FSB, pill: FSB.progressOverlay,
    async apply(state) { FSB.headsUp.apply(structuredClone(state)); await flush(); },
    after(ms) {
      const end = w.clock + ms;
      for (;;) {
        const next = Array.from(w.timers).filter(([, one]) => one.at <= end).sort((a, b) => a[1].at - b[1].at)[0];
        if (!next) break;
        w.timers.delete(next[0]);
        w.clock = Math.max(w.clock, next[1].at);
        next[1].fn();
      }
      w.clock = end;
    },
    part: (name) => (w.pill.shadow ? w.pill.shadow.querySelector('.hu-' + name) : null),
    out: () => ['send', 'stop', 'history', 'panel'].filter((name) => w.part(name) && w.part(name).classList.contains('out')),
    has: (name) => !!w.pill.container && w.pill.container.classList.contains(name),
    press(name, extra) { w.part(name).dispatchEvent(makeEvent('click', Object.assign({ isTrusted: true }, extra))); },
    // The extension's frame finished loading, and says something to the bar.
    async load(role) {
      const frame = w.frames.filter((one) => one.el.title === (role === 'field' ? 'Task for the autopilot' : 'FSB answer')).pop();
      frame.el.dispatchEvent(makeEvent('load', { bubbles: false }));
      await flush();
      return Object.assign(frame, { say: (message) => frame.port.postMessage(message) });
    },
    fire(type, event) { for (const fn of (w.listeners[type] || []).slice()) fn(event); },
    line: () => w.pill.container.querySelector('.pl-in').textContent
  });
}

const ASK = { open: 'ask', field: true, canAsk: true };
const STEER = { open: 'steer', field: true, running: true, own: true, steerable: true, canAsk: true };
const RUNNING = { open: null, running: true, own: true, steerable: true, canAsk: true };
const done = (tone, extra) => Object.assign({ open: null, card: true, canAsk: true, result: { id: 'r1', tone, ms: 65000 } }, extra);

const tests = [];
const test = (name, fn) => tests.push([name, fn]);

test('nothing is on the page until there is something to show', async () => {
  const w = makePage();
  await w.apply({ canAsk: true });
  assert.strictEqual(w.pill.host, null);
  assert.deepStrictEqual(w.asked, []);
});

test('the ask bar opens at once, with the text box and three buttons', async () => {
  const w = makePage();
  await w.apply(ASK);
  assert.ok(w.has('ask') && !w.has('seed'), 'the bar does not grow out of the seed');
  assert.strictEqual(w.shadowMode, 'closed', 'the page cannot reach into the bar');
  assert.deepStrictEqual(w.out(), ['send', 'history', 'panel']);
  const field = await w.load('field');
  assert.deepStrictEqual(structuredClone(field.posts), [{ message: { fsbHeadsUp: 'hello', role: 'field', token: 'token-field' }, origin: ORIGIN }],
    'the token goes to the extension origin only');
  assert.deepStrictEqual(field.port.sent, [{ type: 'focus' }], 'the caret goes into the box');
});

test('the box has the keyboard from the start, not once it has finished opening', async () => {
  const w = makePage();
  await w.apply(ASK);
  assert.strictEqual(w.window.document.activeElement, w.frames[0].el, 'before the frame has loaded, and with no wait');
  const field = await w.load('field');
  assert.strictEqual(field.port.sent.filter((m) => m.type === 'focus').length, 1, 'again once it can listen');
  field.say({ type: 'focus', on: true });
  await w.apply(Object.assign({}, ASK, { list: true }));
  assert.strictEqual(field.port.sent.filter((m) => m.type === 'focus').length, 1, 'and never again while it stays open');
});

test('Send works only once the box holds text', async () => {
  const w = makePage();
  await w.apply(ASK);
  const field = await w.load('field');
  const send = w.part('send');
  assert.strictEqual(send.getAttribute('aria-disabled'), 'true');
  w.press('send');
  assert.ok(!field.port.sent.some((m) => m.type === 'submit'));
  field.say({ type: 'text', has: true });
  assert.ok(send.classList.contains('go') && send.getAttribute('aria-disabled') === 'false');
  w.press('send');
  assert.strictEqual(field.port.sent.filter((m) => m.type === 'submit').length, 1);
  await w.apply(Object.assign({}, ASK, { locked: true, card: true }));
  w.press('send');
  assert.strictEqual(field.port.sent.filter((m) => m.type === 'submit').length, 1, 'a tab another agent uses takes no task');
});

test('a press the page makes up does nothing', async () => {
  const w = makePage();
  await w.apply(STEER);
  for (const name of ['stop', 'history', 'panel']) w.press(name, { isTrusted: false });
  w.pill.container.querySelector('.pl-open').dispatchEvent(makeEvent('click', { isTrusted: false }));
  assert.deepStrictEqual(w.asked, []);
  for (const name of ['stop', 'history', 'panel']) w.press(name);
  assert.deepStrictEqual(w.asked, ['stop', 'history', 'panel']);
});

test('steering keeps the status above the box and adds Stop', async () => {
  const w = makePage();
  await w.apply(RUNNING);
  assert.strictEqual(w.pill.host, null, 'the run itself makes the pill');
  w.pill.create();
  w.pill.update({ lifecycle: 'running', phase: 'acting', display: { detail: 'Comparing prices' } });
  assert.deepStrictEqual(w.out(), []);
  w.pill.container.querySelector('.pl-open').dispatchEvent(makeEvent('click', { isTrusted: true }));
  assert.deepStrictEqual(w.asked, ['open']);
  await w.apply(STEER);
  assert.ok(w.has('steer') && w.pill.container.querySelector('.pl-field').classList.contains('box'));
  assert.deepStrictEqual(w.out(), ['send', 'stop', 'history', 'panel']);
  assert.strictEqual(w.part('send').getAttribute('aria-label'), 'Steer the autopilot');
  assert.strictEqual(w.line(), 'Comparing prices');
  const tall = w.pill.container.style.height;
  (await w.load('field')).say({ type: 'size', height: 80 });
  assert.strictEqual(parseInt(w.pill.container.style.height, 10), parseInt(tall, 10) + 36, 'the bar grows with a longer message');
  // The box gets the room the pill has beside its other lines, so while the pill grows it covers none of them.
  const css = w.root.querySelectorAll('style').map((one) => one.textContent).join('');
  const rest = Number((/\.pl-field\.box \{ min-height: 44px; max-height: calc\(100% - (\d+)px\); \}/.exec(css) || [])[1]);
  assert.strictEqual(rest, parseInt(w.pill.container.style.height, 10) - 80);
});

test("another agent's run gets Stop and no text box", async () => {
  const w = makePage();
  w.pill.create();
  w.pill.update({ lifecycle: 'running', phase: 'acting', clientLabel: 'Codex', display: { detail: 'Reading' } });
  await w.apply({ open: 'steer', field: false, running: false, own: false, canAsk: true });
  assert.ok(!w.has('steer') && !w.has('ask'));
  assert.deepStrictEqual(w.out(), ['stop', 'history', 'panel']);
  assert.strictEqual(w.frames.length, 0);
});

test('Safari has no ask box and no history button', async () => {
  const w = makePage();
  w.pill.create();
  await w.apply({ open: 'steer', field: false, canAsk: false });
  assert.deepStrictEqual(w.out(), ['stop', 'panel']);
});

test('in a corner every button is on the inner side', async () => {
  for (const [position, side] of [['bottom-right', 'right'], ['top-left', 'left'], ['bottom-center', '']]) {
    const w = makePage({ position });
    await flush();
    await w.apply(STEER);
    const places = ['send', 'stop', 'history', 'panel'].map((name) => (w.part(name).style.left === 'auto' ? 'before' : 'after'));
    assert.deepStrictEqual(places, side === 'right' ? Array(4).fill('before') : side === 'left' ? Array(4).fill('after') : ['after', 'after', 'before', 'before'], position);
  }
});

test('closing the ask bar takes it off the page in one short beat', async () => {
  const w = makePage();
  await w.apply(ASK);
  await w.apply({ canAsk: true });
  assert.ok(w.has('ask') && w.has('gone'), 'the bar fades as it is, and does not fold into a status pill first');
  assert.deepStrictEqual(w.out(), []);
  w.after(350);
  assert.strictEqual(w.pill.host, null);
});

test('opening the bar again while it leaves keeps it', async () => {
  const w = makePage();
  await w.apply(ASK);
  await w.apply({ canAsk: true });
  w.after(100);
  await w.apply(ASK);
  w.after(2000);
  assert.ok(w.pill.host && w.has('ask') && !w.has('gone'));
  assert.deepStrictEqual(w.out(), ['send', 'history', 'panel']);
});

test('opening the bar on a pill that is leaving keeps the pill', async () => {
  const w = makePage();
  w.pill.create();
  w.after(2000);
  w.pill.dismiss();
  w.after(400);
  await w.apply(ASK);
  w.after(3000);
  assert.ok(w.pill.host && w.has('ask') && !w.has('gone'));
});

test('a result stays with its check mark until its card is closed', async () => {
  const w = makePage();
  await w.apply(RUNNING);
  w.pill.create();
  w.pill.update({ lifecycle: 'running', phase: 'acting', display: { detail: 'Reading' } });
  await w.apply(done('done'));
  assert.ok(w.has('done') && w.line() === 'Done');
  assert.strictEqual(w.pill.container.querySelector('.pl-time').textContent, '1:05');
  assert.ok(!w.part('card').classList.contains('show'), 'the card waits for its frame');
  const card = await w.load('card');
  card.say({ type: 'size', height: 210 });
  assert.ok(w.part('card').classList.contains('show'));
  assert.strictEqual(w.part('card').style.getPropertyValue('--hu-card-height'), '210px');
  assert.strictEqual(w.part('card').style.getPropertyValue('--hu-card-width'), '320px');
  // The shadow is an element of its own under the pill, and the card is above
  // it: a pill whose shadow falls on the card keeps the approve buttons asleep.
  const shade = w.part('shade');
  assert.ok(shade.classList.contains('show') && shade.style.getPropertyValue('--hu-card-height') === '210px');
  const css = SOURCES.find(([file]) => file === 'content/heads-up.js')[1];
  assert.match(css, /\.hu-card \{ z-index: 2;[^}]*box-shadow: 0 0 0 1px rgba\(255, 255, 255, 0\.22\); \}/);
  card.say({ type: 'size', height: 300, wide: true });
  assert.strictEqual(w.part('card').style.getPropertyValue('--hu-card-width'), '480px');
  w.pill.hide();
  w.after(60000);
  assert.ok(w.pill.host, 'no status takes the answer away');
  assert.strictEqual(w.FSB.headsUp.up(), true);
  await w.apply({ canAsk: true });
  w.after(3000);
  assert.strictEqual(w.pill.host, null);
});

test('the progress line shows while a run works, and not beside the box or under an answer', async () => {
  const w = makePage();
  await w.apply(RUNNING);
  w.pill.create();
  w.pill.update({ lifecycle: 'running', phase: 'acting', display: { detail: 'Reading' }, progress: { mode: 'determinate', percent: 40 } });
  assert.ok(w.has('track'));
  assert.match(w.root.querySelectorAll('style').map((one) => one.textContent).join(''), /\.pl-host\.track:not\(\.ask\):not\(\.steer\) \.pl-track \{ opacity: 1; \}/);
  await w.apply(done('done'));
  assert.ok(w.has('done') && !w.has('track'));
});

test('a text box that never answers is reported once; one that answers is not', async () => {
  const blocked = makePage();
  await blocked.apply(ASK);
  blocked.after(2900);
  assert.deepStrictEqual(blocked.asked, []);
  blocked.after(200);
  assert.deepStrictEqual(blocked.asked, ['blocked']);
  const fine = makePage();
  await fine.apply(ASK);
  (await fine.load('field')).say({ type: 'size', height: 44 });
  fine.after(5000);
  assert.deepStrictEqual(fine.asked, []);
});

// An outside agent's tab glows through its mark alone: a state of the bar would take the pill from it.
test('a mark goes to the tab\'s icon and leaves the pill and the bar as they are', async () => {
  const w = makePage();
  const heard = [];
  w.FSB.tabGlow = { set: (...args) => heard.push(args) };
  w.FSB.headsUp.mark({ glow: 'working', behind: true, id: '' });
  assert.deepStrictEqual([heard.splice(0), w.pill.host], [[['working', '', true]], null], 'nothing is drawn on the page');
  await w.apply(Object.assign({ glow: 'working', behind: false }, STEER));
  assert.deepStrictEqual(heard.splice(0), [['working', '', false]], 'a state brings its own');
  w.pill.update({ lifecycle: 'running', phase: 'acting', display: { detail: 'Comparing prices' } });
  w.FSB.headsUp.mark({ glow: 'answer', behind: true, id: 'r1' });
  assert.deepStrictEqual(heard.splice(0), [['answer', 'r1', true]]);
  assert.deepStrictEqual([w.line(), w.has('steer'), w.out()], ['Comparing prices', true, ['send', 'stop', 'history', 'panel']]);
  w.pill.destroy();
  w.pill.create();
  assert.ok(w.part('stop'), 'the bar is on the new pill');
  assert.deepStrictEqual(heard, [], 'and drawing it there does not bring back an older mark');
});

test('the worker hears whether this page can show the bar', async () => {
  const w = makePage();
  assert.strictEqual(w.FSB.headsUp.apply(structuredClone(ASK)), true);
  const xml = makePage();
  xml.pill.create = () => {};   // an XML document has no HTML elements to draw with
  assert.strictEqual(xml.FSB.headsUp.apply(structuredClone(ASK)), false);
  assert.strictEqual(xml.FSB.headsUp.apply({ canAsk: true }), true, 'nothing to show is no failure');
});

test('a stopped run says so and leaves after three seconds', async () => {
  const w = makePage();
  await w.apply(RUNNING);
  w.pill.create();
  w.pill.update({ lifecycle: 'running', phase: 'acting', display: { detail: 'Reading' } });
  const stopped = { canAsk: true, result: { id: 'r2', tone: 'stopped', ms: 4000 } };
  await w.apply(stopped);
  assert.strictEqual(w.line(), 'Task stopped');
  await w.apply(stopped);
  w.after(2900);
  assert.ok(w.pill.host);
  w.after(1500);
  assert.strictEqual(w.pill.host, null);
  assert.strictEqual(w.FSB.headsUp.up(), false);
});

test('failed and partial runs keep their own colour and line', async () => {
  for (const [tone, name, line] of [['failed', 'error', 'Task ended with an error'], ['partial', 'partial', 'Task partially completed']]) {
    const w = makePage();
    await w.apply(done(tone));
    assert.ok(w.has(name) && w.line() === line, tone);
  }
});

test('a follow-up starts on the pill that showed the answer', async () => {
  const w = makePage();
  await w.apply(done('done'));
  await w.apply(done('done', { open: 'ask', field: true }));
  assert.ok(w.has('ask'));
  await w.apply(RUNNING);
  w.pill.update({ lifecycle: 'running', phase: 'acting', display: { detail: 'Opening the menu' } });
  assert.ok(!w.has('done') && w.has('acting'));
  assert.strictEqual(w.pill.container.querySelector('.pl-time').textContent, '0:00');
});

test('a click on the page closes the bar, a click by FSB does not', async () => {
  const w = makePage();
  await w.apply(ASK);
  const own = w.document.getElementById('own');
  w.fire('pointerdown', { isTrusted: true, target: w.pill.host });
  w.fire('pointerdown', { isTrusted: false, target: own });
  w.window.__fsbPagePointerInputs = 1;
  w.fire('pointerdown', { isTrusted: true, target: own });
  assert.deepStrictEqual(w.asked, []);
  w.window.__fsbPagePointerInputs = 0;
  w.fire('pointerdown', { isTrusted: true, target: own });
  assert.deepStrictEqual(w.asked, ['close']);
});

test('a click inside a frame of the page closes the bar too', async () => {
  const w = makePage();
  await w.apply(ASK);
  const field = await w.load('field');
  field.say({ type: 'focus', on: true });
  assert.ok(w.has('typing'));
  w.document.activeElement = w.document.getElementById('own');
  field.say({ type: 'focus', on: false });
  w.after(1);
  assert.deepStrictEqual(w.asked, []);
  field.say({ type: 'focus', on: true });
  w.document.activeElement = w.document.getElementById('ad');
  field.say({ type: 'focus', on: false });
  w.after(1);
  assert.deepStrictEqual(w.asked, ['close']);
});

test('Escape on a button closes the list first, and the page keeps its own Escape', async () => {
  const w = makePage();
  await w.apply(Object.assign({}, ASK, { card: true, list: true }));
  assert.strictEqual(w.part('history').getAttribute('aria-expanded'), 'true');
  const key = () => ({ key: 'Escape', isTrusted: true, stopped: false, preventDefault() {}, stopImmediatePropagation() { this.stopped = true; } });
  const theirs = key();
  w.fire('keydown', theirs);
  assert.ok(!theirs.stopped && !w.asked.length);
  w.document.activeElement = w.pill.host;
  w.fire('keydown', key());
  await w.apply(ASK);
  w.fire('keydown', key());
  assert.deepStrictEqual(w.asked, ['history', 'close']);
});

test('after a click by the run, the steer box gets its focus back', async () => {
  const w = makePage();
  await w.apply(STEER);
  const field = await w.load('field');
  w.after(400);
  const focused = () => field.port.sent.filter((m) => m.type === 'focus').length;
  assert.strictEqual(focused(), 1);
  w.FSB.headsUp.refocus();
  w.after(400);
  assert.strictEqual(focused(), 1, 'the user was not in the box');
  field.say({ type: 'focus', on: true });
  field.say({ type: 'focus', on: false });
  w.FSB.headsUp.refocus();
  w.after(400);
  assert.strictEqual(focused(), 2);
});

test('a box that goes on as a task starts over it counts as the steer box the user is in', async () => {
  const w = makePage();
  await w.apply(ASK);
  const field = await w.load('field');
  field.say({ type: 'focus', on: true });
  await w.apply(STEER);   // no new focus event: the keyboard never left the box
  assert.strictEqual(w.frames.filter((one) => one.el.title === 'Task for the autopilot').length, 1, 'the same frame goes on');
  field.say({ type: 'focus', on: false });   // a click by the run took it
  const focused = () => field.port.sent.filter((m) => m.type === 'focus').length;
  const before = focused();
  w.FSB.headsUp.refocus();
  w.after(400);
  assert.strictEqual(focused(), before + 1);
});

test("another agent's run takes the place of an old answer", async () => {
  const w = makePage();
  await w.apply(done('done'));
  (await w.load('card')).say({ type: 'size', height: 100 });
  w.FSB.headsUp.yield({ lifecycle: 'running' });
  w.pill.update({ lifecycle: 'running', phase: 'acting', clientLabel: 'Codex', display: { detail: 'Reading' } });
  assert.ok(!w.has('done') && !w.part('card').classList.contains('show'));
  assert.deepStrictEqual(w.asked, ['close-card']);
  const busy = makePage();
  await busy.apply(STEER);
  busy.FSB.headsUp.yield({ lifecycle: 'running' });
  assert.deepStrictEqual(busy.asked, [], 'a run of its own is left alone');
});

test('a request that came on its own: the pill waits, and another agent may use its line', async () => {
  const w = makePage();
  const WAITS = { open: null, card: true, waits: true, canAsk: true };
  await w.apply(WAITS);
  (await w.load('card')).say({ type: 'size', height: 100 });
  assert.ok(w.has('waiting') && w.line() === 'Waiting');
  assert.strictEqual(w.pill.container.querySelector('.pl-time').textContent, '', 'nothing runs, so no time');
  w.after(60000);
  assert.ok(w.pill.host, 'it stays until it is answered');
  w.FSB.headsUp.yield({ lifecycle: 'running' });
  w.pill.update({ lifecycle: 'running', phase: 'acting', clientLabel: 'Codex', display: { detail: 'Reading' } });
  w.after(1000);
  assert.ok(!w.has('waiting') && w.part('card').classList.contains('show'));
  assert.deepStrictEqual(w.asked, [], 'the question is still open');
  const other = makePage();
  await other.apply(WAITS);
  await other.apply({ canAsk: true });
  other.after(3000);
  assert.strictEqual(other.pill.host, null, 'answered: it goes');
});

test('the text box has the width of the open bar before the pill has grown', async () => {
  const w = makePage();
  await w.apply(ASK);
  assert.strictEqual(w.pill.container.style.getPropertyValue('--pill-bar'), '320px');
  const css = SOURCES.find(([file]) => file === 'content/visual-feedback.js')[1];
  assert.match(css, /\.pl-field \{[^}]*width: calc\(var\(--pill-bar/);
  assert.match(css, /\.pl-field\.box \{[^}]*width: calc\(var\(--pill-bar/);
});

test('a frame that lost its token gets another, a page that asks gets none', async () => {
  const w = makePage();
  await w.apply(ASK);
  const field = await w.load('field');
  const again = { data: { fsbHeadsUp: 'again' } };
  w.fire('message', Object.assign({ source: {}, origin: ORIGIN }, again));
  w.fire('message', Object.assign({ source: field.el.contentWindow, origin: 'https://page.example' }, again));
  await flush();
  assert.strictEqual(field.posts.length, 1);
  w.fire('message', Object.assign({ source: field.el.contentWindow, origin: ORIGIN }, again));
  await flush();
  assert.strictEqual(field.posts.length, 2);
  for (let i = 0; i < 30; i += 1) { w.fire('message', Object.assign({ source: field.el.contentWindow, origin: ORIGIN }, again)); await flush(); }
  assert.strictEqual(field.posts.length, 10, 'a frame that keeps failing is not asked for ever');
});

// Safari gives runtime.getURL() a host in capitals, while a frame's origin has
// it in small letters: the token must be posted to the origin the browser
// knows the frame by, or the frame never hears it and the text box stays dead.
test('in Safari the token goes to the frame\'s origin as the browser writes it, and the frame is known by either spelling', async () => {
  const HOST = '0A1B2C3D-0000-4000-8000-000000000000';
  const w = makePage({ origin: 'safari-web-extension://' + HOST });
  await w.apply(ASK);
  const field = await w.load('field');
  const small = 'safari-web-extension://' + HOST.toLowerCase();
  assert.strictEqual(field.el.src, 'safari-web-extension://' + HOST + '/ui/heads-up.html', 'the frame loads the address the browser gave');
  assert.deepStrictEqual(structuredClone(field.posts), [{ message: { fsbHeadsUp: 'hello', role: 'field', token: 'token-field' }, origin: small }]);
  const again = { data: { fsbHeadsUp: 'again' } };
  w.fire('message', Object.assign({ source: field.el.contentWindow, origin: small }, again));
  await flush();
  assert.strictEqual(field.posts.length, 2, 'the frame asks again under the origin in small letters');
  w.fire('message', Object.assign({ source: field.el.contentWindow, origin: 'safari-web-extension://' + HOST }, again));
  await flush();
  assert.strictEqual(field.posts.length, 3, 'or in capitals');
  for (const origin of ['safari-web-extension://0a1b2c3d-0000-4000-8000-00000000ffff', 'https://page.example', 'null', '']) {
    w.fire('message', Object.assign({ source: field.el.contentWindow, origin }, again));
  }
  w.fire('message', Object.assign({ source: {}, origin: small }, again));
  await flush();
  assert.strictEqual(field.posts.length, 3, 'another origin, or another window, gets no token');
  assert.ok(field.posts.every((post) => post.origin === small), 'and the token never goes to "*"');
});

test('a sleeping worker is woken by both frames after each change', async () => {
  const w = makePage();
  await w.apply(done('done', { open: 'ask', field: true }));
  const field = await w.load('field');
  const card = await w.load('card');
  await w.apply(done('done', { open: 'ask', field: true, list: true }));
  assert.ok(field.port.sent.some((m) => m.type === 'wake') && card.port.sent.some((m) => m.type === 'wake'));
});

test('a page that may be left keeps an open answer; a pill alone goes', async () => {
  const w = makePage();
  await w.apply(done('done'));
  w.fire('beforeunload', {});
  assert.ok(w.pill.host, 'a download asks to leave the page too');
  const alone = makePage();
  alone.pill.create();
  alone.fire('beforeunload', {});
  assert.strictEqual(alone.pill.host, null);
});

test('a page back from the cache asks what it missed', async () => {
  const w = makePage();
  w.answer = { ok: true, state: ASK };
  w.fire('pageshow', { persisted: false });
  assert.deepStrictEqual(w.asked, []);
  w.fire('pageshow', { persisted: true });
  await flush();
  assert.deepStrictEqual(w.asked, ['state']);
  assert.ok(w.has('ask'));
});

test('after the extension is reloaded, the old bar goes', async () => {
  const w = makePage();
  await w.apply(done('done', { open: 'ask', field: true }));
  w.alive = false;
  w.press('panel');
  assert.strictEqual(w.pill.host, null);
  assert.deepStrictEqual(w.asked, []);
});

test('reduced motion: the bar goes at once', async () => {
  const w = makePage({ reduced: true });
  await w.apply(ASK);
  await w.apply({ canAsk: true });
  assert.strictEqual(w.pill.host, null);
});

// ---- voice mode on the pill --------------------------------------------------------------
const TALK = { canAsk: true, voice: 'listening' };
const said = (w) => w.pill.container.querySelector('.pl-said').textContent;
const widthOf = (w) => parseFloat(w.pill.container.style.width);

test('voice mode with nothing at work: the pill stays, says Listening, and has no time', async () => {
  const w = makePage();
  await w.apply(TALK);
  assert.ok(w.pill.host && w.has('voice') && !w.has('hears'));
  assert.deepStrictEqual([w.line(), w.pill.container.querySelector('.pl-time').textContent], ['Listening', '']);
  const level = w.pill.container.querySelector('.pl-lvl');
  assert.deepStrictEqual([level.getAttribute('role'), level.getAttribute('aria-label'), level.querySelectorAll('i').length], ['img', 'Listening', 5]);
  w.after(120000);
  assert.ok(w.pill.host && w.FSB.headsUp.up(), 'for as long as it listens');
  await w.apply({ canAsk: true });
  w.after(4000);
  assert.strictEqual(w.pill.host, null);
});

test('the level: 26px of the pill, quicker while the user speaks, and the box has its own', async () => {
  const w = makePage();
  await w.apply(RUNNING);
  w.pill.create();
  w.pill.update({ lifecycle: 'running', phase: 'acting', display: { detail: 'Reading' } });
  w.after(3000);
  const plain = widthOf(w);
  await w.apply(Object.assign({ voice: 'listening' }, RUNNING));
  assert.strictEqual(widthOf(w), plain + 26);
  assert.strictEqual(w.line(), 'Reading', 'the run keeps the line');
  await w.apply(Object.assign({ voice: 'hearing' }, RUNNING));
  assert.ok(w.has('hears'));
  await w.apply(RUNNING);
  assert.ok(!w.has('voice') && !w.has('hears') && widthOf(w) === plain);
  const css = w.root.querySelectorAll('style').map((one) => one.textContent).join('');
  assert.match(css, /\.pl-host\.voice:not\(\.ask\):not\(\.steer\) \.pl-lvl \{ display: flex; \}/);
  assert.match(css, /\.pl-host\.hears \.pl-lvl i \{ animation-duration: 0\.42s; \}/);
  assert.match(css.slice(css.indexOf('prefers-reduced-motion')), /\.pl-lvl i \{ animation: none;/);
});

test('the words the user says take the line, and give it back', async () => {
  const w = makePage();
  await w.apply(Object.assign({ voice: 'hearing' }, RUNNING));
  w.pill.create();
  w.pill.update({ lifecycle: 'running', phase: 'acting', display: { detail: 'Reading' } });
  w.after(3000);
  w.pill.setSaid('only stovetop kettles');
  assert.ok(w.has('said'));
  assert.strictEqual(said(w), '“only stovetop kettles”');
  const line = w.pill.container.querySelector('.pl-said');
  assert.deepStrictEqual([line.getAttribute('aria-hidden'), line.getAttribute('dir')], ['true', 'auto']);
  w.pill.update({ lifecycle: 'running', phase: 'acting', display: { detail: 'Clicking' } });
  w.after(3000);
  assert.ok(w.has('said') && w.line() === 'Clicking', 'the status goes on under them');
  w.pill.setSaid('');
  assert.ok(!w.has('said') && said(w) === '');
});

test('of a long sentence the last words are seen, on two lines and on one beside the box', async () => {
  const w = makePage();
  await w.apply(Object.assign({ voice: 'hearing' }, RUNNING));
  const words = Array.from({ length: 30 }, (_, i) => 'word' + i).join(' ');
  w.pill.setSaid(words);
  const closed = said(w);
  assert.ok(closed.startsWith('“…word') && closed.endsWith('word29”'), closed);
  await w.apply(Object.assign({ voice: 'hearing' }, STEER));
  assert.ok(said(w).length < closed.length && said(w).endsWith('word29”'), said(w));
  w.pill.setSaid('x'.repeat(400));   // a language that writes no spaces
  assert.ok(said(w).startsWith('“…xx') && said(w).length < 100, said(w));
});

test('without voice mode no spoken word is drawn, and its end takes the words along', async () => {
  const w = makePage();
  await w.apply(RUNNING);
  w.pill.create();
  w.pill.setSaid('a late sentence');
  assert.ok(!w.has('said') && said(w) === '');
  await w.apply(Object.assign({ voice: 'hearing' }, RUNNING));
  w.pill.setSaid('find me');
  await w.apply(RUNNING);
  assert.ok(!w.has('said') && said(w) === '');
});

test('what FSB took from a sentence is read out, and only in voice mode', async () => {
  const w = makePage();
  await w.apply(Object.assign({ voice: 'listening' }, RUNNING));
  w.pill.create();
  const live = () => w.pill.container.querySelector('.pl-live');
  assert.strictEqual(live().getAttribute('role'), 'status');
  w.pill.update({ lifecycle: 'running', phase: 'acting', display: { detail: 'Got it. Only stovetop kettles' } });
  w.after(3000);
  assert.deepStrictEqual([w.line(), live().textContent], ['Got it. Only stovetop kettles', 'Got it. Only stovetop kettles']);
  const marked = () => ['pl-in', 'pl-out', 'pl-said', 'pl-live'].filter((one) => w.pill.container.querySelector('.' + one).classList.contains('words'));
  assert.deepStrictEqual(marked(), ['pl-in', 'pl-said', 'pl-live'], 'the lines a recording leaves out');
  w.pill.update({ lifecycle: 'running', phase: 'acting', display: { detail: 'Reading' } });
  w.after(3000);
  assert.strictEqual(live().textContent, 'Got it. Only stovetop kettles', 'no other line is');
  assert.deepStrictEqual(marked(), ['pl-out', 'pl-said', 'pl-live']);
  w.pill.update({ lifecycle: 'running', phase: 'acting', display: { detail: 'Got it' } });
  w.after(3000);
  assert.deepStrictEqual(marked(), ['pl-said', 'pl-live'], 'a line of FSB\'s own');
  assert.strictEqual(live().textContent, 'Got it', 'the short line is read out too');
  const typed = makePage();
  await typed.apply(RUNNING);
  typed.pill.create();
  typed.pill.update({ lifecycle: 'running', phase: 'acting', display: { detail: 'Got it' } });
  typed.after(3000);
  assert.deepStrictEqual([typed.line(), typed.pill.container.querySelector('.pl-live').textContent], ['Got it', '']);
});

// What the status line shows: PILL_CSS hides the other two.
const shows = (w) => w.pill.container.querySelector(w.has('said') ? '.pl-said' : w.has('unlocked') ? '.pl-unlocked' : '.pl-in').textContent;
const APART = "Can't tell voices apart";

test('that FSB could not tell who spoke stands in the place of Listening, and is read out once', async () => {
  const w = makePage();
  await w.apply(TALK);
  const live = w.pill.container.querySelector('.pl-live');
  const read = [];
  let kind = live;
  while (!Object.prototype.hasOwnProperty.call(kind, 'textContent')) kind = Object.getPrototypeOf(kind);
  const text = Object.getOwnPropertyDescriptor(kind, 'textContent');
  Object.defineProperty(live, 'textContent', { get() { return text.get.call(this); }, set(value) { read.push(value); text.set.call(this, value); } });
  await w.apply(Object.assign({ unlocked: true }, TALK));
  assert.deepStrictEqual([shows(w), live.textContent, w.has('voice'), w.pill.container.querySelector('.pl-time').textContent], [APART, APART, true, '']);
  await w.apply(Object.assign({ unlocked: true }, TALK, { voice: 'hearing' }));
  await w.apply(Object.assign({ unlocked: true }, TALK));
  assert.deepStrictEqual(read, [APART], 'more of the same is no news');
  await w.apply(TALK);
  assert.deepStrictEqual([shows(w), live.textContent, read.filter(Boolean)], ['Listening', '', [APART]]);
  await w.apply(Object.assign({ unlocked: true }, TALK));
  assert.deepStrictEqual(read.filter(Boolean), [APART, APART], 'the next time is');
  const css = w.root.querySelectorAll('style').map((one) => one.textContent).join('');
  assert.match(css, /\.pl-host:not\(\.unlocked\) \.pl-unlocked, \.pl-host\.said \.pl-unlocked, \.pl-host\.unlocked \.pl-in, \.pl-host\.unlocked \.pl-out \{ display: none; \}/);
  assert.match(css.slice(css.indexOf('prefers-reduced-motion')), /\.pl-unlocked \{ animation: none; \}/);
});

test('beside a task it has the status line, which goes on under it, until FSB says what it took', async () => {
  const w = makePage();
  const now = Object.assign({ voice: 'listening', unlocked: true }, RUNNING);
  await w.apply(Object.assign({ voice: 'listening' }, RUNNING));
  w.pill.create();
  w.pill.update({ lifecycle: 'running', phase: 'acting', display: { detail: 'Reading' }, progress: { mode: 'determinate', percent: 40, label: '2/5' } });
  w.after(20000);
  assert.ok(w.has('head'), 'read long ago');
  const folded = parseFloat(w.pill.container.style.height);
  await w.apply(now);
  const text = w.pill.container.querySelector('.pl-text');
  assert.deepStrictEqual([shows(w), w.has('head'), text.classList.contains('split')], [APART, false, false], 'it opens a folded line, and has all of it');
  assert.ok(parseFloat(w.pill.container.style.height) > folded);
  w.pill.update({ lifecycle: 'running', phase: 'acting', display: { detail: 'Clicking' } });
  w.after(1500);
  assert.deepStrictEqual([shows(w), w.line()], [APART, 'Clicking']);
  w.pill.setSaid('only stovetop kettles');
  assert.strictEqual(shows(w), '“only stovetop kettles”', 'the user\'s own words come first');
  w.pill.setSaid('');
  assert.strictEqual(shows(w), APART);
  for (const said of ['Got it', 'Got it. Only stovetop kettles', 'Queued for when this task ends']) {
    await w.apply(Object.assign({ voice: 'listening' }, RUNNING));
    await w.apply(now);
    assert.strictEqual(shows(w), APART, said);
    w.pill.update({ lifecycle: 'running', phase: 'planning', display: { detail: said } });
    w.after(1500);
    await w.apply(now);
    assert.strictEqual(shows(w), said, 'what became of the words matters more');
    if (said.startsWith('Got it')) assert.strictEqual(w.pill.container.querySelector('.pl-live').textContent, said);
    w.pill.update({ lifecycle: 'running', phase: 'acting', display: { detail: 'Reading' } });
    w.after(1500);
    assert.strictEqual(shows(w), 'Reading', 'and it does not come back');
  }
});

test('it covers how a task ended for a moment, and nothing of it is left on the next pill', async () => {
  const w = makePage();
  await w.apply(done('done', { voice: 'listening' }));
  await w.apply(done('done', { voice: 'listening', unlocked: true }));
  assert.ok(shows(w) === APART && w.has('done'));
  await w.apply(done('done', { voice: 'listening' }));
  assert.strictEqual(shows(w), 'Done');
  await w.apply(done('done', { voice: 'listening', unlocked: true }));
  w.pill.destroy();
  await w.apply(TALK);
  assert.ok(shows(w) === 'Listening' && !w.has('unlocked'));
});

test('it is said in the language of the page, also when that changes meanwhile', async () => {
  const w = makePage();
  const de = JSON.parse(read('extension/_locales/de/messages.json'));
  w.locale.setCatalog('de', Object.fromEntries(Object.entries(de).map(([key, value]) => [key, value.message])));
  await w.apply(Object.assign({ unlocked: true }, TALK));
  w.locale.setOverride('de');
  w.locale.refresh();
  assert.strictEqual(shows(w), de.lang_voice_unlocked.message);
});

test('dictation has it read out too, though its box covers the line', async () => {
  const w = makePage();
  await w.apply(Object.assign({ unlocked: true }, ASK));
  assert.ok(w.has('ask') && w.pill.container.querySelector('.pl-live').textContent === APART);
});

// The worker sends a state whenever somebody speaks. For a voice it ignores it is the one before.
const everything = (w) => {
  const c = w.pill.container;
  return JSON.stringify([c.className, c.getAttribute('style'), JSON.stringify(c.style), c.textContent, w.out(), ['open', 'show'].map((one) => !!w.root.querySelector('.' + one))]);
};

test('a voice that is ignored leaves the pill as if nobody had spoken', async () => {
  for (const [name, state] of [['Listening', TALK], ['a task', Object.assign({ voice: 'listening' }, RUNNING)], ['the open box', Object.assign({ voice: 'listening' }, ASK)],
    ['Done', done('done', { voice: 'listening' })], ['a question', { canAsk: true, card: true, waits: true, voice: 'listening' }]]) {
    const w = makePage();
    await w.apply(state);
    w.after(5000);
    const before = everything(w);
    for (let i = 0; i < 4; i += 1) {
      await w.apply(state);
      assert.strictEqual(everything(w), before, name);
      w.after(700);
      assert.strictEqual(everything(w), before, name + ', a moment later');
    }
    await w.apply(Object.assign({}, state, { voice: 'hearing' }));
    assert.notStrictEqual(everything(w), before, name + ': one that is heard shows');
  }
});

test('somebody who speaks does not cut "Task stopped" short, whoever it is', async () => {
  const w = makePage();
  await w.apply(Object.assign({ voice: 'listening' }, RUNNING));
  await w.apply({ canAsk: true, voice: 'listening', result: { id: 'r2', tone: 'stopped', ms: 4000 } });
  for (const wait of [1000, 1000, 900]) {
    w.after(wait);
    await w.apply(TALK);   // the worker names the stop once
    assert.ok(w.line() === 'Task stopped' && w.has('stopped'), w.line());
  }
  w.after(200);
  assert.strictEqual(w.line(), 'Listening');
  // What has more to say does not wait for it.
  await w.apply({ canAsk: true, voice: 'listening', result: { id: 'r3', tone: 'stopped', ms: 4000 } });
  await w.apply({ canAsk: true, voice: 'closed' });
  w.after(100);
  assert.strictEqual(w.line(), 'The mic is off after 5 minutes of quiet');
  await w.apply({ canAsk: true, voice: 'listening', result: { id: 'r4', tone: 'stopped', ms: 4000 } });
  await w.apply(done('done', { voice: 'listening' }));
  w.after(5000);
  assert.strictEqual(w.line(), 'Done');
});

test('voice mode after a run: Done stays, Task stopped makes room for Listening', async () => {
  const w = makePage();
  await w.apply(Object.assign({ voice: 'listening' }, RUNNING));
  await w.apply(done('done', { voice: 'listening' }));
  assert.ok(w.has('done') && w.has('voice') && w.line() === 'Done');
  w.after(60000);
  assert.strictEqual(w.line(), 'Done', 'an answer is there to be read');
  await w.apply(Object.assign({ voice: 'listening' }, RUNNING));
  await w.apply({ canAsk: true, voice: 'listening', result: { id: 'r2', tone: 'stopped', ms: 4000 } });
  w.after(2000);
  assert.strictEqual(w.line(), 'Task stopped');
  w.after(4000);
  assert.ok(w.pill.host && w.line() === 'Listening' && !w.has('stopped'));
});

test('a mic that went off by itself says so', async () => {
  const w = makePage();
  await w.apply(TALK);
  await w.apply({ canAsk: true, voice: 'closed' });
  w.after(1000);
  assert.ok(w.has('closed') && !w.has('voice') && w.line() === 'The mic is off after 5 minutes of quiet', w.line());
  await w.apply({ canAsk: true });
  w.after(4000);
  assert.strictEqual(w.pill.host, null);
});

test('the run of another agent takes the line from Listening, and the level stays', async () => {
  const w = makePage();
  await w.apply(TALK);
  const state = { lifecycle: 'running', phase: 'acting', display: { detail: 'Reading' } };
  w.FSB.overlayState = state;
  w.FSB.headsUp.yield(state);
  w.pill.update(state);
  w.after(3000);
  assert.ok(w.line() === 'Reading' && w.has('voice'), w.line());
  w.FSB.overlayState = null;
  await w.apply(TALK);
  w.after(3000);
  assert.strictEqual(w.line(), 'Listening');
});

test('a state from the worker leaves the line of another agent alone', async () => {
  const w = makePage();
  w.FSB.overlayState = { lifecycle: 'running', phase: 'acting', display: { detail: 'Reading' } };
  w.pill.create();
  w.pill.update(w.FSB.overlayState);
  await w.apply(TALK);
  w.after(3000);
  assert.ok(w.line() === 'Reading' && w.has('voice'), w.line());
});

test('closing the box in voice mode leaves the pill as it was without one', async () => {
  const w = makePage();
  await w.apply(Object.assign({}, ASK, { voice: 'listening' }));
  assert.ok(w.has('ask'));
  await w.apply(TALK);
  assert.ok(!w.has('ask') && w.line() === 'Listening', w.line());
});

test('a question on the card says Waiting, and Listening comes back after it', async () => {
  const w = makePage();
  await w.apply(TALK);
  await w.apply({ canAsk: true, card: true, waits: true, voice: 'listening' });
  w.after(1000);
  assert.strictEqual(w.line(), 'Waiting');
  await w.apply(TALK);
  w.after(1000);
  assert.strictEqual(w.line(), 'Listening');
});

test('the line that the mic is off gives an answer its line back', async () => {
  const w = makePage();
  await w.apply(done('done', { voice: 'listening' }));
  await w.apply(done('done', { voice: 'closed' }));
  w.after(1000);
  assert.strictEqual(w.line(), 'The mic is off after 5 minutes of quiet');
  await w.apply(done('done'));
  w.after(1000);
  assert.ok(w.line() === 'Done' && w.has('done'), w.line());
});

test('spoken words open a folded status line, and hide the count beside it', async () => {
  const w = makePage();
  await w.apply(Object.assign({ voice: 'listening' }, RUNNING));
  w.pill.create();
  w.pill.update({ lifecycle: 'running', phase: 'acting', display: { detail: 'Reading' }, progress: { mode: 'determinate', percent: 40, label: '2/5' } });
  w.after(20000);
  const height = () => parseFloat(w.pill.container.style.height);
  const folded = height();
  assert.ok(w.has('head'), 'read long ago');
  w.pill.setSaid('only stovetop kettles');
  assert.ok(!w.has('head') && height() > folded);
  w.pill._view.count = '2/5';
  w.pill._render();
  const text = w.pill.container.querySelector('.pl-text');
  assert.ok(!text.classList.contains('split'));
  w.pill.setSaid('');
  assert.ok(text.classList.contains('split'));
});

test('what FSB took is said in the language of the page, around the words as they are', async () => {
  const w = makePage();
  const de = JSON.parse(read('extension/_locales/de/messages.json'));
  w.locale.setCatalog('de', Object.fromEntries(Object.entries(de).map(([key, value]) => [key, value.message])));
  w.locale.setOverride('de');
  await w.apply(Object.assign({ voice: 'listening' }, RUNNING));
  w.pill.create();
  w.pill.update({ lifecycle: 'running', phase: 'acting', display: { detail: 'Got it. Only stovetop kettles' } });
  w.after(3000);
  assert.strictEqual(w.line(), 'Verstanden. Only stovetop kettles');
  w.pill.setSaid('nur Wasserkocher');
  assert.strictEqual(said(w), '„nur Wasserkocher“');
  const level = () => w.pill.container.querySelector('.pl-lvl').getAttribute('aria-label');
  assert.strictEqual(level(), 'Hört zu');
  w.locale.setOverride('en');
  w.locale.refresh();
  assert.strictEqual(level(), 'Listening', 'the name of the level follows the language');
});

test('a frame inside the page has no bar', async () => {
  const w = makePage({ inFrame: true });
  assert.strictEqual(w.FSB.headsUp, undefined);
});

test('every word on the page is in the catalog', async () => {
  assert.deepStrictEqual(Array.from(missing), []);
});

(async () => {
  let failed = 0;
  for (const [name, fn] of tests) {
    try { await fn(); console.log('  PASS: ' + name); }
    catch (error) { failed += 1; console.error('  FAIL: ' + name + '\n    ' + (error.stack || error).toString().split('\n').slice(0, 9).join('\n    ')); }
  }
  console.log('\n' + (tests.length - failed) + ' passed, ' + failed + ' failed');
  if (failed) process.exit(1);
})();
