'use strict';

/**
 * ui/heads-up.{html,js,css}: the two frames of the bar on the page, the text
 * box and the card, run in a small DOM (tests/helpers/mini-dom.js).
 *
 *   1. Trust: nothing is shown or sent before the worker takes the token; a
 *      hello of the page's own waits its turn and is dropped; the message port
 *      that came with the accepted token is the only one used.
 *   2. The text box: Enter sends, Shift+Enter does not, a half-typed character
 *      is never sent, Alt+Enter queues while a task runs, Escape closes, and
 *      a draft typed while the worker sleeps is not overwritten. Over it:
 *      "Listen to everyone", only while that would let more people be heard.
 *   3. The card: what each view shows and sends, its size, and that approve
 *      buttons wait until the card has been in plain sight.
 *   4. Every line is in every catalog, and the stylesheet draws controls
 *      44px tall with a visible focus.
 *
 * Run: node tests/heads-up-frame.test.js
 */

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { createDocument, makeEvent } = require('./helpers/mini-dom');

const root = path.join(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
const HTML = read('extension/ui/heads-up.html');
const CSS = read('extension/ui/heads-up.css');
const SCRIPT = read('extension/ui/heads-up.js');
const LOCALE = read('extension/utils/ui-locale.js');
const EXACT = read('extension/utils/copy-exact.js');
const INSTALL = read('extension/utils/native-host-install-command.js');
const BODY = HTML.slice(HTML.indexOf('<body>') + 6, HTML.indexOf('<script'));
const EN = JSON.parse(read('extension/_locales/en/messages.json'));
const flush = () => new Promise((resolve) => setImmediate(resolve));

const opened = [];   // every frame a test made, for the check of its words

function makeFrame() {
  const document = createDocument(BODY);
  document.head = document.createElement('head');
  const box = document.getElementById('box');
  const inner = document.getElementById('inner');
  box.setSelectionRange = () => {};
  Object.defineProperty(box, 'scrollHeight', { get: () => 26 + 18 * box.value.split('\n').length });
  inner.offsetHeight = 120;
  // There is no layout here: the lines over the box are as tall as heads-up.css makes them.
  for (const [id, tall] of [['everyone', 44], ['unlocked', 26]]) {
    const over = document.getElementById(id);
    Object.defineProperty(over, 'offsetHeight', { get: () => (over.hidden ? 0 : tall) });
  }
  const f = { document, box, inner, height: 120, ports: [], toBar: [], again: 0, clock: 1000, timers: new Map(), observer: null, opened: [], scripts: [], listeners: {}, missing: [] };
  const parent = { postMessage: (message) => { if (message.fsbHeadsUp === 'again') f.again += 1; } };
  let timer = 0;
  const context = {
    document, console, Promise, Intl, JSON,
    navigator: { userAgent: 'Chrome/140', clipboard: { writeText: async (text) => f.opened.push(text) } },
    setTimeout: (fn, ms) => { timer += 1; f.timers.set(timer, { fn, at: f.clock + (ms || 0) }); return timer; },
    clearTimeout: (id) => f.timers.delete(id),
    ResizeObserver: function (fn) { this.observe = () => { f.resized = fn; }; },
    IntersectionObserver: function (fn) { this.observe = () => { f.observer = fn; }; },
    chrome: {
      runtime: {
        id: 'mcgblcgoabcdefghijklmnopabcdefgh',
        getURL: (file) => 'chrome-extension://x/' + file,
        connect({ name }) {
          const port = { name, sent: [], messages: [], closes: [], closed: false };
          port.postMessage = (message) => port.sent.push(structuredClone(message));
          port.onMessage = { addListener: (fn) => port.messages.push(fn) };
          port.onDisconnect = { addListener: (fn) => port.closes.push(fn) };
          port.disconnect = () => { port.closed = true; };
          f.ports.push(port);
          return port;
        }
      }
    }
  };
  context.globalThis = context;
  context.window = {
    parent, innerWidth: 320,
    addEventListener: (type, fn) => { (f.listeners[type] = f.listeners[type] || []).push(fn); }
  };
  vm.createContext(context);
  vm.runInContext(LOCALE, context);
  vm.runInContext(EXACT, context);
  vm.runInContext(INSTALL, context);
  const locale = context.fsbUiLocale;
  locale.setCatalog('en', Object.fromEntries(Object.entries(EN).map(([key, value]) => [key, value.message])));
  const text = locale.text;
  locale.text = (key, english, subs) => {
    if (!EN[key] || EN[key].message !== english) f.missing.push(key + ' = ' + english);
    return text(key, english, subs);
  };
  const line = locale.line;
  locale.line = (english, subs) => {
    if (!Object.prototype.hasOwnProperty.call(locale.exact, english)) f.missing.push('line: ' + english);
    return line(english, subs);
  };
  locale.boot = () => Promise.resolve();
  vm.runInContext(SCRIPT, context, { filename: 'ui/heads-up.js' });
  Object.assign(f, {
    window: context.window,
    locale,
    port: () => f.ports[f.ports.length - 1],
    hello(role, token, source, bar) {
      const link = bar || { postMessage: (message) => f.toBar.push(structuredClone(message)), onmessage: null };
      f.bar = bar ? f.bar : link;
      for (const fn of f.listeners.message) fn({ source: source || parent, data: { fsbHeadsUp: 'hello', role, token }, ports: [link] });
      return link;
    },
    worker(message, port) { for (const fn of (port || f.port()).messages) fn(structuredClone(message)); },
    drop(port) { for (const fn of (port || f.port()).closes) fn(); },
    fromBar(message) { f.bar.onmessage({ data: message }); },
    sent: (type) => f.port().sent.filter((m) => m.type === type),
    last: () => f.port().sent[f.port().sent.length - 1],
    bars: (type) => f.toBar.filter((m) => m.type === type),
    type(value) { box.value = value; box.dispatchEvent(makeEvent('input')); },
    key(key, extra) {
      const event = makeEvent('keydown', Object.assign({ key, altKey: false, shiftKey: false }, extra));
      (f.document.getElementById('card').hidden ? box : document).dispatchEvent(event);
      return event;
    },
    after(ms) {
      f.clock += ms;
      for (const [id, one] of Array.from(f.timers)) if (one.at <= f.clock) { f.timers.delete(id); one.fn(); }
    },
    sight(visible) { f.observer([{ isVisible: visible, isIntersecting: true }]); },
    button: (label) => inner.querySelectorAll('button').find((b) => b.textContent === label || b.getAttribute('aria-label') === label),
    says: () => inner.textContent
  });
  opened.push(f);
  return f;
}

function open(role) {
  const f = makeFrame();
  f.hello(role, 'good');
  f.worker({ type: 'ready', role });
  return f;
}

function field(state) {
  const f = open('field');
  f.worker({ type: 'draft', text: '' });
  f.worker(Object.assign({ type: 'state', open: 'ask', hint: 'ask', agent: '' }, state));
  return f;
}

function card(view) {
  const f = open('card');
  f.sight(true);
  f.worker(Object.assign({ type: 'card', busy: false, returned: null }, view));
  return f;
}

const tests = [];
const test = (name, fn) => tests.push([name, fn]);

// ---- 1. Trust ------------------------------------------------------------------

test('whenever the frame gets the keyboard, the box has it', () => {
  const f = open('field');
  f.worker({ type: 'state', open: 'ask', hint: 'ask' });
  f.box.blur();
  for (const fn of f.listeners.focus) fn();
  assert.strictEqual(f.document.activeElement, f.box);
  assert.deepStrictEqual(f.bars('focus').pop(), { type: 'focus', on: true });
});

test('focus asked for before the box is there waits for it', () => {
  const f = open('field');
  f.fromBar({ type: 'focus' });
  assert.notStrictEqual(f.document.activeElement, f.box, 'a hidden box cannot take it');
  f.worker({ type: 'draft', text: '' });
  f.worker({ type: 'state', open: 'ask', hint: 'ask' });
  assert.strictEqual(f.document.activeElement, f.box);
  const g = open('field');
  g.fromBar({ type: 'focus' });
  g.worker({ type: 'state', open: null, hint: 'ask' });
  g.worker({ type: 'state', open: 'ask', hint: 'ask' });
  assert.notStrictEqual(g.document.activeElement, g.box, 'and is forgotten if the bar closed');
});

test('nothing shows and nothing is sent before the worker takes the token', async () => {
  const f = makeFrame();
  assert.strictEqual(f.ports.length, 0);
  assert.strictEqual(f.box.hidden, true);
  assert.strictEqual(f.document.getElementById('card').hidden, true);
  f.hello('field', 'token-1');
  assert.deepStrictEqual(f.port().sent, [{ type: 'hello', role: 'field', token: 'token-1' }]);
  f.type('early');
  assert.strictEqual(f.port().sent.length, 1, 'a key before the answer goes nowhere yet');
  assert.strictEqual(f.toBar.length, 0);
  f.worker({ type: 'refused' });
  assert.strictEqual(f.box.hidden, true);
  assert.strictEqual(f.again, 1, 'the bar is asked for another token');
});

test('a hello the page made up waits its turn, and its port is never used', async () => {
  const f = makeFrame();
  const heard = [];
  const theirs = { postMessage: (message) => heard.push(message), onmessage: null };
  f.hello('field', 'made-up', null, theirs);
  f.hello('field', 'good');
  assert.strictEqual(f.ports.length, 1, 'one at a time');
  f.worker({ type: 'refused' });
  assert.strictEqual(f.ports.length, 2);
  assert.strictEqual(f.port().sent[0].token, 'good');
  f.worker({ type: 'ready', role: 'field' });
  f.worker({ type: 'state', open: 'ask', hint: 'ask' });
  f.type('my plan');
  assert.deepStrictEqual(heard, []);
  assert.strictEqual(theirs.onmessage, null);
  assert.ok(f.bars('text').some((m) => m.has === true));
  assert.ok(!JSON.stringify(f.toBar).includes('my plan'), 'the bar never gets the text');
  f.hello('field', 'later', null, theirs);
  assert.strictEqual(f.ports.length, 2, 'once connected, other hellos are not heard');
});

test('a hello from another window, or for another role, is not heard', async () => {
  const f = makeFrame();
  f.hello('field', 'x', { postMessage() {} });
  f.hello('admin', 'x');
  assert.strictEqual(f.ports.length, 0);
});

// ---- 2. The text box --------------------------------------------------------------

test('Enter sends; Shift+Enter and a half-typed character do not', async () => {
  const f = field();
  f.type('find the price');
  assert.strictEqual(f.last().text, 'find the price');
  assert.strictEqual(f.key('Enter', { shiftKey: true }).defaultPrevented, false);
  f.key('Enter', { isComposing: true });
  assert.strictEqual(f.sent('send').length, 0);
  f.key('Enter');
  assert.deepStrictEqual(f.last(), { type: 'send', text: 'find the price', queue: false });
  assert.strictEqual(f.box.value, '');
  f.key('Enter');
  assert.strictEqual(f.sent('send').length, 1, 'an empty box sends nothing');
});

test('while a task runs: every key is reported, and Alt+Enter queues', async () => {
  const f = field({ open: 'steer', hint: 'steer' });
  assert.strictEqual(f.box.placeholder, 'Steer: add or change an instruction');
  f.key('a');
  assert.strictEqual(f.last().type, 'key');
  f.type('then email me');
  f.key('Enter', { altKey: true });
  assert.deepStrictEqual(f.last(), { type: 'send', text: 'then email me', queue: true });
  f.key('Escape');
  assert.strictEqual(f.last().type, 'escape');
});

test('the send button on the page submits what the box holds', async () => {
  const f = field();
  f.type('go');
  f.fromBar({ type: 'submit' });
  assert.deepStrictEqual(f.last(), { type: 'send', text: 'go', queue: false });
});

test('a tab another agent uses: the box says who, and takes nothing', async () => {
  const f = field({ hint: 'locked', agent: 'Claude Code' });
  assert.strictEqual(f.box.placeholder, 'Claude Code is using this tab');
  assert.strictEqual(f.box.readOnly, true);
  f.box.value = 'x';
  f.key('Enter');
  assert.strictEqual(f.sent('send').length, 0);
});

test('the box grows a line at a time to six, then scrolls', async () => {
  const f = field();
  f.type('one');
  assert.strictEqual(f.bars('size').pop().height, 44);
  f.type('one\ntwo\nthree');
  assert.strictEqual(f.bars('size').pop().height, 80);
  f.type(Array(12).fill('line').join('\n'));
  assert.strictEqual(f.bars('size').pop().height, 134);
  assert.strictEqual(f.box.style.overflowY, 'auto');
});

test('a worker that slept is woken by typing, and does not bring back an older draft', async () => {
  const f = field();
  f.type('find');
  f.drop();
  assert.strictEqual(f.ports.length, 1, 'an idle frame does not keep the worker awake');
  f.type('find the price');
  assert.strictEqual(f.ports.length, 2);
  f.worker({ type: 'ready', role: 'field' });
  assert.deepStrictEqual(f.sent('draft').map((m) => m.text), ['find the price']);
  f.worker({ type: 'draft', text: 'find' });
  assert.strictEqual(f.box.value, 'find the price');
  f.worker({ type: 'draft', text: 'from the worker' });
  assert.strictEqual(f.box.value, 'from the worker');
  f.drop();
  f.fromBar({ type: 'wake' });
  assert.strictEqual(f.ports.length, 3, 'news from the page wakes it too');
});

// ---- 3. The card --------------------------------------------------------------------

const ROW = { id: 'c1', kind: 'conversation', sessionId: 's1', title: 'Cheapest kettle', at: Date.now() - 36 * 60000, tone: 'done', steps: 5, agent: '', here: true, watch: true, replay: true };

test('the list: this tab first, then earlier; a row opens it', async () => {
  const f = card({ view: 'list', rows: [ROW, Object.assign({}, ROW, { id: 's2', kind: 'session', title: 'Delete it', tone: 'failed', agent: 'Codex', steps: 1, here: false })] });
  assert.match(f.says(), /Conversationsthis tab.*Cheapest kettle.*36m ago · done · 5 steps.*earlier.*Delete it.*Codex · 1 step/);
  f.inner.querySelectorAll('button.row')[1].click();
  assert.deepStrictEqual(f.last(), { type: 'open', id: 's2', kind: 'session' });
  assert.match(card({ view: 'list', rows: [] }).says(), /No conversations yet/);
});

test('a row with no outcome says only when, with a plain dot', async () => {
  const f = card({ view: 'list', rows: [Object.assign({}, ROW, { tone: null, steps: 0 })] });
  assert.match(f.says(), /Cheapest kettle36m ago$/);
  assert.strictEqual(f.inner.querySelector('.dot').className, 'dot');
});

test('a language whose narrow style is a bare minus says when in words', async () => {
  for (const [code, when] of [['nb', 'for 36 min siden'], ['fr', 'il y a 36 min'], ['ru', '36 мин. назад'], ['en', '36m ago']]) {
    const f = open('card');
    if (code !== 'en') f.locale.setCatalog(code, {});
    f.locale.setOverride(code);
    f.sight(true);
    f.worker({ type: 'card', busy: false, returned: null, view: 'list', rows: [Object.assign({}, ROW, { tone: null, steps: 0 })] });
    assert.ok(f.says().replace(/\s/g, ' ').endsWith('Cheapest kettle' + when), code + ': ' + f.says());
  }
});

test('a result: how it went, how long, and Try again when it did not finish', async () => {
  const done = card({ view: 'result', result: { tone: 'done', text: 'The kettle is $22.40.', steps: 5, ms: 10000 } });
  assert.match(done.says(), /Result5 steps · 0:10.*The kettle is \$22\.40\./);
  assert.strictEqual(done.button('Try again'), undefined);
  done.button('Close').click();
  assert.strictEqual(done.last().type, 'close');
  const partial = card({ view: 'result', returned: 'unread', result: { tone: 'partial', text: 'Half', steps: 1, ms: 61000 } });
  assert.match(partial.says(), /Partial result1 step · 1:01.*Half.*It is back in the message box/);
  partial.button('Try again').click();
  assert.strictEqual(partial.last().type, 'retry');
  assert.match(card({ view: 'result', result: { tone: 'failed', text: '' } }).says(), /Not finished.*The agent stopped before the task was complete/);
  assert.strictEqual(card({ view: 'result', busy: true, result: { tone: 'failed', text: 'x' } }).button('Try again').disabled, true);
  const provider = card({ view: 'result', result: { tone: 'failed', text: 'Your credits ran out.', settings: true } });
  provider.button('Open settings').click();
  assert.deepStrictEqual(provider.last(), { type: 'settings', section: 'api-config' });
  assert.strictEqual(card({ view: 'result', result: { tone: 'failed', text: 'Only the owner can delete it.' } }).button('Open settings'), undefined);
  assert.match(card({ view: 'result', result: { tone: 'done', text: 'x', ms: 10900 } }).says(), /0:10/, 'seconds as the pill counts them');
  const used = (usage) => card({ view: 'result', result: { tone: 'done', text: 'x', usage } }).says();
  assert.match(used({ tokens: 1200, billing: 'included' }), /1,200 tokens · Included in your subscription/);
  assert.match(used({ tokens: null, billing: 'usd', usd: 0.12 }), /\$0\.1200 USD/);
});

test('an answer loads the Markdown code, and the big libraries only when it needs them', async () => {
  const f = card({ view: 'result', result: { tone: 'done', text: '**Bold**' } });
  const srcs = () => f.document.head.children.map((node) => node.src);
  assert.deepStrictEqual(srcs(), ['../lib/marked.min.js', '../lib/purify.min.js']);
  assert.match(f.says(), /\*\*Bold\*\*/, 'the plain text stands meanwhile');
  for (const node of f.document.head.children) node.onload();
  await flush();
  assert.deepStrictEqual(srcs().slice(2), ['markdown-renderer.js']);
  assert.ok(!srcs().some((src) => /mermaid|chart/.test(src)));
});

test('an opened conversation: messages, steps, and its actions', async () => {
  const f = card({
    view: 'conversation', id: 'c1', kind: 'conversation', title: 'Kettle', sessionId: 's1', agent: '', watch: true, replay: true, notice: null,
    messages: [{ role: 'user', text: 'find it' }, { role: 'assistant', text: 'Found.' }], steps: ['Searching for kettle', 'Reading']
  });
  assert.match(f.says(), /find it.*Found\..*2 steps.*Searching for kettle/);
  f.button('Watch').click();
  assert.deepStrictEqual(f.last(), { type: 'watch', id: 's1' });
  f.button('Replay').click();
  assert.deepStrictEqual(f.last(), { type: 'replay', id: 's1' });
  f.button('New chat').click();
  assert.strictEqual(f.last().type, 'new');
  f.button('Back to conversations').click();
  assert.strictEqual(f.last().type, 'list');
  const before = f.port().sent.length;
  f.button('Delete').click();
  assert.strictEqual(f.port().sent.length, before, 'Delete asks first');
  assert.match(f.says(), /Delete this for good\?/);
  f.key('Escape');
  assert.strictEqual(f.port().sent.length, before);
  f.button('Delete').click();
  f.button('Delete').click();
  assert.deepStrictEqual(f.last(), { type: 'delete', id: 'c1', kind: 'conversation' });
});

test('why a task did not start, with the command to copy', async () => {
  const f = card({ view: 'setup', code: 'agent_offline', detail: '', agent: 'Codex' });
  assert.match(f.says(), /Agent offline.*npx -y fsb-mcp-server@latest doctor/);
  f.button('Copy doctor command').click();
  assert.deepStrictEqual(f.opened, ['npx -y fsb-mcp-server@latest doctor']);
  assert.match(card({ view: 'setup', code: 'native_host_missing', agent: 'Codex' }).says(), /Automatic connection needs the native helper/);
  assert.match(card({ view: 'setup', code: 'auth_unauthenticated', agent: 'Codex' }).says(), /Codex cannot start this task.*Sign in to Codex locally/);
  assert.match(card({ view: 'setup', code: 'start_rejected', detail: 'spawn_failed', agent: '' }).says(), /Selected provider could not start.*the agent process could not be started \(spawn_failed\)/);
  assert.match(card({ view: 'setup', code: 'constructor', agent: 'Codex' }).says(), /Agent could not start this task/);
  assert.match(card({ view: 'setup', code: 'start_rejected', detail: 'constructor', agent: 'Codex' }).says(), /could not pass FSB's final/);
  for (const code of ['runtime_unavailable', 'bridge_session_unavailable', 'agent_unpaired', 'native_host_missing', 'extension_origin_mismatch', 'unsupported_provider', 'auth_unknown']) {
    const one = card({ view: 'setup', code, agent: 'Codex' });
    assert.ok(one.button('Try again'), code);
    assert.deepStrictEqual(one.missing, [], code);
  }
  const error = card({ view: 'error', text: 'No API key.' });
  error.button('Open settings').click();
  assert.deepStrictEqual(error.last(), { type: 'settings', section: 'api-config' });
  const key = card({ view: 'error', needsKey: 'xAI' });
  assert.match(key.says(), /Not started.*FSB needs an API key for xAI before it can start a task\./);
  assert.deepStrictEqual(key.missing, []);
  assert.ok(key.button('Open settings').classList.contains('go') && !key.button('Try again').classList.contains('go'), 'the settings come first');
  key.button('Open settings').click();
  assert.deepStrictEqual(key.last(), { type: 'settings', section: 'api-config' });
});

test('a free trial that is over says so, with the settings first', () => {
  const over = card({ view: 'error', trial: 'trial_spent' });
  assert.match(over.says(), /Not started.*Your Complimentary Credits are used up\. Add your own API key to keep going\./);
  assert.deepStrictEqual(over.missing, []);
  assert.ok(over.button('Open settings').classList.contains('go') && !over.button('Try again').classList.contains('go'), 'the settings come first');
  over.button('Open settings').click();
  assert.deepStrictEqual(over.last(), { type: 'settings', section: 'api-config' });
  assert.match(card({ view: 'error', trial: 'constructor', text: 'No.' }).says(), /Not started.*No\./, 'a reason that is none of the trial\'s reads as any other error');
});

test('a task the free trial refused shows the reason in the catalog\'s words, not the worker\'s', () => {
  for (const [trial, words] of [
    ['trial_spent', /Your Complimentary Credits are used up\. Add your own API key to keep going\./],
    ['trial_paused', /Complimentary Credits are temporarily paused\. Add your own API key to keep going now\./],
    ['new_id_limit', /No more Complimentary Credits can start on this network today\. Try again tomorrow, or add your own API key\./]
  ]) {
    const refused = card({ view: 'result', result: { tone: 'failed', text: 'In English, from the worker.', settings: true, trial } });
    assert.match(refused.says(), words);
    assert.doesNotMatch(refused.says(), /from the worker/);
    assert.deepStrictEqual(refused.missing, [], trial);
    assert.ok(refused.button('Open settings').classList.contains('go') && !refused.button('Try again').classList.contains('go'), 'the settings come first');
    refused.button('Open settings').click();
    assert.deepStrictEqual(refused.last(), { type: 'settings', section: 'api-config' });
  }
  const plain = card({ view: 'result', result: { tone: 'failed', text: 'The provider said no.', settings: true } });
  assert.match(plain.says(), /The provider said no\./);
  assert.ok(plain.button('Try again').classList.contains('go'), 'any other failure keeps Try again first');
});

test('Allow waits until the card has been in plain sight for a moment', async () => {
  const f = card({ view: 'consent', task: 't', agent: 'Codex', failed: null });
  assert.match(f.says(), /It cannot edit files, run shell commands, or fetch arbitrary URLs/);
  const allow = () => f.button('Allow & start Codex');
  assert.strictEqual(allow().disabled, true);
  f.after(500);
  assert.strictEqual(allow().disabled, false);
  f.sight(false);
  assert.strictEqual(allow().disabled, true, 'something on the page covers it');
  assert.strictEqual(f.document.getElementById('covered').hidden, false);
  f.after(500);
  assert.strictEqual(allow().disabled, true);
  f.sight(true);
  assert.strictEqual(allow().disabled, true, 'and once it is clear, the wait starts again');
  f.after(500);
  f.inner.querySelector('input').checked = true;
  allow().click();
  assert.deepStrictEqual(f.last(), { type: 'consent', allow: true, trust: true });
  f.button('Cancel').click();
  assert.deepStrictEqual(f.last(), { type: 'consent', allow: false });
});

test('a coding agent at work, then one that failed', async () => {
  const hostile = card({ view: 'agent', run: { name: 'Codex', state: 'running', recent: [{ text: '<img src=x onerror=alert(1)>' }] } });
  assert.ok(hostile.says().includes('<img src=x onerror=alert(1)>') && !hostile.inner.querySelectorAll('img').length, 'hostile metadata remains inert text');
  assert.strictEqual(hostile.inner.getAttribute('aria-live'), 'off', 'a feed of steps is not read out');
  const f = card({ view: 'agent', delegationId: 'd1', run: { name: 'Codex', state: 'running', code: '', calls: 2, recent: [{ text: 'Reading', failed: false }, { text: 'Clicking Send', failed: false }] } });
  assert.match(f.says(), /CodexWorking.*Reading.*Clicking Send.*Stop/);
  assert.strictEqual(f.inner.querySelectorAll('.dot').length, 2);
  f.button('Stop').click();
  assert.strictEqual(f.last().type, 'stop');
  const failed = card({ view: 'agent', delegationId: 'd1', task: 't', run: { name: 'Codex', state: 'failed', code: 'wall_clock_timeout', calls: 0, recent: [] } });
  assert.match(failed.says(), /Codex ran past the time limit for this task\./);
  failed.button('Try again').click();
  assert.strictEqual(failed.last().type, 'retry');
  assert.ok(!/message box/.test(failed.says()));
  const queued = card({ view: 'agent', returned: 'queued', task: 't', run: { name: 'Codex', state: 'failed', code: 'wall_clock_timeout', calls: 0, recent: [] } });
  assert.match(queued.says(), /Your queued follow-up is back in the message box\..*Try again/);
  assert.match(card({ view: 'agent', run: { name: 'Codex', state: 'failed', code: 'tree_unsettled' } }).says(), /could not confirm that Codex has stopped/);
  assert.match(card({ view: 'agent', run: null }).says(), /Starting agent/);
});

test('a tab in use offers Take control', async () => {
  const f = card({ view: 'locked', agent: 'Claude Code', failed: false });
  assert.match(f.says(), /Claude Code is working with this tab/);
  f.button('Take control').click();
  assert.strictEqual(f.last().type, 'take');
  assert.match(card({ view: 'locked', agent: '', failed: true }).says(), /Another agent is working.*could not stop the agent/);
});

test('a replay lists its steps and what they do, and waits for approval', async () => {
  const preview = { tabs: 1, writes: 1, high: 1, executable: 2, truncated: false, total: 3, steps: [{ label: 'Reading', risk: null }, { label: 'Clicking Add', risk: 'write' }, { label: 'Paying', risk: 'high' }] };
  const f = card({ view: 'replay', id: 's1', preview });
  assert.match(f.says(), /Replay3 steps.*in 1 fresh tab\?.*including 1 high-impact step\..*Clicking Add · changes something.*Paying · high impact/);
  assert.strictEqual(f.button('Approve replay').disabled, true);
  f.after(500);
  f.button('Approve replay').click();
  assert.strictEqual(f.last().type, 'replay-go');
  assert.match(card({ view: 'replay', id: 's1', requestId: 'q', preview }).says(), /An MCP client requested this replay in 1 fresh tab\./);
  const short = card({ view: 'replay', id: 's1', preview: Object.assign({}, preview, { truncated: true, executable: 0, total: 90 }) });
  assert.match(short.says(), /only the latest 3 of 90/);
  assert.strictEqual(short.button('Approve replay'), undefined);
  assert.match(card({ view: 'replay', id: 's1', failed: 'No tab' }).says(), /Failed to start replay: No tab/);
  const paused = card({ view: 'replay-decision', sessionId: 'r', stepNumber: 2, label: 'Clicking', error: 'unclear' });
  assert.match(paused.says(), /potentially duplicated write\.2\. Clicking: unclear/);
  paused.button('Skip').click();
  assert.deepStrictEqual(paused.last(), { type: 'replay-decide', decision: 'skip' });
});

test('the card tells its height as it is drawn, up to a limit, and asks for more width for a table', async () => {
  const f = open('card');
  f.inner.offsetHeight = 900;
  f.worker({ type: 'card', view: 'list', rows: [ROW] });
  assert.deepStrictEqual(f.bars('size').pop(), { type: 'size', height: 356, wide: false });
  f.worker({ type: 'card', view: 'result', result: { tone: 'done', text: 'x' } });
  assert.deepStrictEqual(f.bars('size').pop(), { type: 'size', height: 440, wide: false });
  f.inner.appendChild(f.document.createElement('table'));
  f.resized();
  assert.strictEqual(f.bars('size').pop().wide, true);
  const count = f.bars('size').length;
  f.worker({ type: 'card', view: null });
  f.resized();
  assert.strictEqual(f.bars('size').length, count, 'a closed card reports nothing');
});

test('a live card keeps the focus and an opened list across a redraw', async () => {
  const view = { type: 'card', view: 'conversation', id: 'c1', kind: 'conversation', sessionId: 's1', messages: [], steps: ['One'], watch: true, replay: false };
  const f = card(view);
  f.button('Watch').focus();
  f.inner.querySelector('details').setAttribute('open', '');
  f.worker(view);
  assert.strictEqual(f.document.activeElement, f.button('Watch'));
  assert.strictEqual(f.inner.querySelector('details').hasAttribute('open'), true);
});

// ---- voice input ----------------------------------------------------------------------

const micOf = (f) => f.document.getElementById('mic');
const levelOf = (f) => f.document.getElementById('level');

test('the mic at the end of the box: none, idle, listening, on its way', () => {
  const f = field();
  assert.deepStrictEqual([micOf(f).hidden, levelOf(f).hidden], [true, true], 'voice input is off');
  f.worker({ type: 'state', open: 'ask', hint: 'ask', mic: { state: 'idle', hearing: false } });
  assert.deepStrictEqual([micOf(f).hidden, levelOf(f).hidden, micOf(f).getAttribute('aria-label')], [false, true, 'Speak instead of typing']);
  assert.strictEqual(micOf(f).querySelectorAll('path').length, 1);
  micOf(f).click();
  assert.deepStrictEqual(f.last(), { type: 'mic' });
  f.worker({ type: 'state', open: 'ask', hint: 'ask', mic: { state: 'starting', hearing: false } });
  assert.deepStrictEqual([micOf(f).className, levelOf(f).hidden, micOf(f).getAttribute('aria-label')], ['wait', true, 'Stop listening']);
  f.worker({ type: 'state', open: 'ask', hint: 'listening', mic: { state: 'on', hearing: false } });
  assert.deepStrictEqual([micOf(f).className, levelOf(f).hidden, levelOf(f).className, f.box.placeholder], ['on', false, '', 'Listening...']);
  assert.strictEqual(micOf(f).querySelectorAll('path').length, 0, 'a stop square');
  f.worker({ type: 'state', open: 'ask', hint: 'listening', mic: { state: 'on', hearing: true } });
  assert.strictEqual(levelOf(f).className, 'heard');
  f.worker({ type: 'state', open: 'ask', hint: 'ask', mic: { state: 'ending', hearing: false } });
  assert.deepStrictEqual([micOf(f).className, levelOf(f).hidden], ['wait', true]);
});

test('a press of the mic leaves the keyboard in the box, and its Escape closes the bar', () => {
  const f = field({ mic: { state: 'idle', hearing: false } });
  const press = makeEvent('mousedown');
  micOf(f).dispatchEvent(press);
  assert.strictEqual(press.defaultPrevented, true);
  micOf(f).dispatchEvent(makeEvent('keydown', { key: 'Escape' }));
  assert.deepStrictEqual(f.last(), { type: 'escape' });
});

test('while it listens the steer box still steers', () => {
  const f = field({ open: 'steer', hint: 'listening', mic: { state: 'on', hearing: false } });
  assert.deepStrictEqual([f.box.className, f.box.getAttribute('aria-label')], ['steer', 'Steer the autopilot']);
  f.type('only the blue one');
  f.key('Enter', { altKey: true });
  assert.deepStrictEqual(f.last(), { type: 'send', text: 'only the blue one', queue: true });
});

// Voice mode in the ask box, with FSB listening to whoever began.
const TALKING = { type: 'state', open: 'ask', hint: 'listening', mic: { state: 'on', hearing: false, talk: true }, unlocked: false, opens: false };

test('"Listen to everyone" shows only while it would let more people be heard', () => {
  const f = field(TALKING);
  const everyone = f.document.getElementById('everyone');
  assert.deepStrictEqual([everyone.hidden, f.bars('size').pop().height], [true, 44], 'not for everyone, nor with "Only me"');
  f.worker(Object.assign({}, TALKING, { opens: true }));
  assert.deepStrictEqual([everyone.hidden, everyone.textContent, f.bars('size').pop().height], [false, 'Listen to everyone', 88]);
  f.type('one\ntwo');
  assert.strictEqual(f.bars('size').pop().height, 106, 'over the box, whose lines are counted as ever');
  f.type(Array(12).fill('line').join('\n'));
  assert.strictEqual(f.bars('size').pop().height, 178);
  for (const opens of [undefined, false, null, 0, 'yes']) {
    f.worker(Object.assign({}, TALKING, { opens }));
    assert.strictEqual(everyone.hidden, true, String(opens));
  }
  assert.strictEqual(f.bars('size').pop().height, 134);
});

test('"Listen to everyone" is asked for once it has stood a moment, each time the box opens', () => {
  const f = field(Object.assign({}, TALKING, { opens: true }));
  const everyone = f.document.getElementById('everyone');
  const press = makeEvent('mousedown');
  everyone.dispatchEvent(press);
  assert.strictEqual(press.defaultPrevented, true, 'the keyboard stays in the box');
  everyone.click();
  f.after(399);
  everyone.click();
  assert.strictEqual(f.sent('everyone').length, 0, 'the second of two clicks on the pill is not meant for it');
  f.after(1);
  f.worker(Object.assign({}, TALKING, { opens: true, mic: { state: 'on', hearing: true, talk: true } }));
  everyone.click();
  assert.deepStrictEqual(f.sent('everyone'), [{ type: 'everyone' }], 'a state that says the same does not start the wait again');
  f.worker(Object.assign({}, TALKING, { opens: true, open: null }));
  f.worker(Object.assign({}, TALKING, { opens: true }));
  everyone.click();
  assert.strictEqual(f.sent('everyone').length, 1, 'opened again, it waits again');
  f.after(400);
  everyone.click();
  assert.strictEqual(f.sent('everyone').length, 2);
});

test('a state that says the same does not write the words over the box anew', () => {
  const f = field(Object.assign({}, TALKING, { opens: true, unlocked: true }));
  f.type('Find');
  const over = ['everyone', 'unlocked'].map((id) => f.document.getElementById(id));
  const before = over.map((node) => node.childNodes[0]);
  assert.ok(before.every(Boolean));
  // One comes whenever somebody speaks: a screen reader on the button would tell of it.
  f.worker(Object.assign({}, TALKING, { opens: true, unlocked: true }));
  assert.ok(over.every((node, i) => node.childNodes[0] === before[i]));
});

test('the button gives the keyboard back to the box when it goes, and its Escape closes the bar', () => {
  const f = field(Object.assign({}, TALKING, { opens: true }));
  const everyone = f.document.getElementById('everyone');
  everyone.focus();
  everyone.dispatchEvent(makeEvent('keydown', { key: 'Escape' }));
  assert.deepStrictEqual(f.last(), { type: 'escape' });
  f.worker(TALKING);
  assert.strictEqual(f.document.activeElement, f.box);
});

test('that FSB could not tell who spoke: the empty box says it, a line over a box with text, and the pill beside a task', () => {
  const says = "Can't tell voices apart";
  const f = field(TALKING);
  const over = f.document.getElementById('unlocked');
  assert.deepStrictEqual([f.box.placeholder, over.hidden], ['Listening...', true]);
  f.worker(Object.assign({}, TALKING, { unlocked: true }));
  assert.deepStrictEqual([f.box.placeholder, over.hidden, f.bars('size').pop().height], [says, true, 44]);
  f.type('Find');
  assert.deepStrictEqual([over.hidden, over.textContent, f.bars('size').pop().height], [false, says, 70]);
  assert.ok(!over.hasAttribute('role') && !over.hasAttribute('aria-live'), 'the pill has it read out, once');
  // Dictation that has just ended says it too: nothing it heard was written down.
  f.type('');
  f.worker(Object.assign({}, TALKING, { unlocked: true, hint: 'ask', mic: { state: 'idle', hearing: false } }));
  assert.strictEqual(f.box.placeholder, says);
  f.type('Find');
  f.worker(Object.assign({}, TALKING, { unlocked: true, open: 'steer' }));
  assert.deepStrictEqual([f.box.placeholder, over.hidden], ['Listening...', true], 'the pill\'s status line is over the steer box');
  f.worker(TALKING);
  assert.deepStrictEqual([f.box.placeholder, over.hidden, f.bars('size').pop().height], ['Listening...', true, 44]);
});

test('"Only me" that cannot hear the user says why, and leads to where that is put right', () => {
  const key = card({ view: 'voice', why: 'no_engine_me' });
  assert.match(key.says(), /With Only me, FSB needs your own key or Complimentary Credits to hear you\. Browser speech recognition can't tell voices apart\./);
  key.button('Open settings').click();
  assert.deepStrictEqual(key.last(), { type: 'settings', section: 'api-config' });
  const picked = card({ view: 'voice', why: 'no_engine_me', picked: true });
  picked.button('Open settings').click();
  assert.deepStrictEqual(picked.last(), { type: 'settings', section: 'advanced' }, 'where the browser\'s recognition was picked');
  const voice = card({ view: 'voice', why: 'no_voice' });
  assert.match(voice.says(), /FSB can't check your voice, so it hears nobody\. Record your voice\./);
  voice.button('Open settings').click();
  assert.deepStrictEqual(voice.last(), { type: 'settings', section: 'your-voice' });
  for (const f of [key, voice]) assert.ok(!/Safari|dictate again/.test(f.says()), f.says());
});

test('a worker that slept sends the card that stands: it is not drawn anew, only its place is told', () => {
  const answer = { type: 'card', busy: false, returned: null, view: 'result', result: { tone: 'done', text: 'It costs 12 euros.', steps: 2 } };
  const f = card(answer);
  const drawn = f.inner.querySelector('.answer');
  f.drop();
  f.fromBar({ type: 'wake' });
  f.worker({ type: 'ready', role: 'card' });
  const told = f.bars('size').length;
  f.worker({ view: 'result', type: 'card', returned: null, busy: false, result: { text: 'It costs 12 euros.', steps: 2, tone: 'done' } });
  assert.strictEqual(f.inner.querySelector('.answer'), drawn, 'a screen reader would read it out again');
  assert.strictEqual(f.bars('size').length, told + 1, 'the page may have hidden it meanwhile');
  f.worker(answer);
  assert.notStrictEqual(f.inner.querySelector('.answer'), drawn, 'what the worker sends after that is news');
  f.drop();
  f.fromBar({ type: 'wake' });
  f.worker({ type: 'ready', role: 'card' });
  f.worker(Object.assign({}, answer, { result: { tone: 'done', text: 'It costs 14 euros.', steps: 2 } }));
  assert.match(f.says(), /14 euros/, 'and so is another card');
});

test('before its first use an engine says where the audio goes, and waits for a press in plain sight', () => {
  for (const [engine, words] of [
    ['openrouter', /goes to OpenRouter .*your own key/], ['openai', /goes to OpenAI /], ['fsb', /goes through FSB's server to OpenRouter to be turned into text, using your Complimentary Credits\. FSB keeps neither the audio nor the text/], ['browser', /to Google/]
  ]) {
    const f = card({ view: 'voice', why: 'first', engine });
    assert.match(f.says(), words);
    f.button('Start listening').click();
    assert.strictEqual(f.sent('voice-go').length, 0, 'not before it has been in sight');
    f.after(400);
    f.button('Start listening').click();
    assert.deepStrictEqual(f.last(), { type: 'voice-go' });
    f.button('Cancel').click();
    assert.deepStrictEqual(f.last(), { type: 'close' });
  }
});

test('voice mode: the square says it ends the whole of it, and its first card says what stays on', () => {
  const f = field({ open: 'steer', hint: 'listening', mic: { state: 'on', hearing: false, talk: true } });
  assert.strictEqual(micOf(f).getAttribute('aria-label'), 'Stop listening and end voice mode');
  f.worker({ type: 'state', open: 'ask', hint: 'ask', mic: { state: 'idle', hearing: false, talk: true } });
  assert.strictEqual(micOf(f).getAttribute('aria-label'), 'Speak instead of typing');
  const first = card({ view: 'voice', why: 'first', engine: 'continuous' }).says();
  assert.match(first, /^Voice mode/);
  assert.match(first, /The mic stays on until you end it, also while a task works\. What you say goes to OpenRouter,.*Nothing is sent while you are silent\. To end it, say goodbye or press the red square\./);
  // On the free trial the same card says whose account it is and what FSB's server keeps.
  const trial = card({ view: 'voice', why: 'first', engine: 'continuous_fsb' }).says();
  assert.match(trial, /^Voice mode/);
  assert.match(trial, /The mic stays on until you end it, also while a task works\. What you say goes through FSB's server to OpenRouter, which turns it into text and runs your tasks, using your Complimentary Credits\. FSB's server keeps none of it\. Nothing is sent while you are silent\. To end it, say goodbye or press the red square\./);
  assert.ok(!/your own key/.test(trial));
});

test('every end of voice input has its words', () => {
  const says = (view) => card(Object.assign({ view: 'voice' }, view)).says();
  for (const why of ['clip_failed', 'failing', 'blocked',
    'not_enabled', 'no_mic', 'mic_busy', 'mic_refused', 'mic_failed', 'mic_lost', 'unsupported', 'speech_network', 'speech_language', 'speech_failed']) {
    assert.ok(says({ why }).length > 30, why);
  }
  assert.strictEqual(says({ why: 'constructor' }), says({ why: 'mic_failed' }));
  // The free hour's ends are gone with it: a name nobody knows reads as a microphone that failed.
  for (const why of ['used_up', 'paused', 'network_limit', 'unavailable', 'clip_busy', 'clip_rate_limited', 'clip_unreadable']) {
    assert.strictEqual(says({ why }), says({ why: 'mic_failed' }), why);
  }
  assert.match(says({ why: 'failing', lost: true }), /so the mic is off\. Check your connection, then try again\. Press the mic to dictate again\./);
  assert.ok(!/dictate again/.test(says({ why: 'failing', lost: false })));
  for (const [reason, words] of [['auth', /OpenRouter did not accept your API key/], ['billing', /OpenRouter refused the request/], ['missing_model', /OpenRouter does not offer/]]) {
    assert.match(says({ why: 'refused', service: 'openrouter', reason, next: 'fsb' }), words);
  }
  assert.match(says({ why: 'refused', service: 'openrouter', reason: 'auth', next: 'fsb' }), /The mic now uses your Complimentary Credits\. Press the mic to dictate again\./);
  // The free trial's server says why in the words the bar has for a task: over, paused, a full day, not there.
  const over = card({ view: 'voice', why: 'refused', service: 'fsb', reason: 'trial_spent', next: 'browser' });
  assert.match(over.says(), /Your Complimentary Credits are used up\. Add your own API key to keep going\. The mic now uses your browser's speech recognition\. Press the mic to dictate again\./);
  over.button('Open settings').click();
  assert.deepStrictEqual(over.last(), { type: 'settings', section: 'api-config' });
  const ends = ['trial_spent', 'trial_paused', 'new_id_limit', 'unavailable'].map((reason) => says({ why: 'refused', service: 'fsb', reason, next: 'none' }));
  assert.ok(ends.every((text) => /Complimentary Credits/.test(text) && !/dictate again|OpenRouter did not accept/.test(text)), ends.join(' | '));
  assert.match(says({ why: 'refused', service: 'fsb', reason: 'made_up', next: 'none' }), /Complimentary Credits are not available right now\./);
  const f = card({ view: 'voice', why: 'refused', service: 'openai', reason: 'auth', next: 'browser' });
  assert.match(f.says(), /OpenAI did not accept your API key\. The mic now uses your browser's speech recognition\. Press the mic to dictate again\./);
  f.button('Open settings').click();
  assert.deepStrictEqual(f.last(), { type: 'settings', section: 'api-config' });
});

test('Safari: the Mac\'s microphone has words of its own, and one thing to press where that helps', () => {
  const says = (view) => card(Object.assign({ view: 'voice' }, view)).says();
  const mac = ['mac_mic_off', 'mac_app_silent', 'mac_mic_failed', 'no_engine'];
  for (const why of mac) assert.ok(says({ why }).length > 30, why);
  assert.strictEqual(new Set(mac.map((why) => says({ why }))).size, mac.length, 'each its own');
  assert.ok(!/Chrome|dictate again/.test(mac.map((why) => says({ why })).join(' ')), 'none of them names Chrome');
  // macOS asks once. After a no, the way back is its list in System Settings.
  const off = card({ view: 'voice', why: 'mac_mic_off' });
  assert.match(off.says(), /The microphone is off for FSB\. Turn FSB on in System Settings, under Privacy & Security, then Microphone, and press the mic again\./);
  off.button('Open System Settings').click();
  assert.deepStrictEqual(off.last(), { type: 'mic-settings' });
  const none = card({ view: 'voice', why: 'no_engine' });
  assert.match(none.says(), /needs an OpenRouter or OpenAI API key that works/);
  none.button('Open settings').click();
  assert.deepStrictEqual(none.last(), { type: 'settings', section: 'api-config' });
  for (const why of ['mac_app_silent', 'mac_mic_failed', 'mic_lost', 'no_mic']) {
    assert.strictEqual(card({ view: 'voice', why }).inner.querySelectorAll('button').filter((b) => b.textContent).length, 0, why + ' has nothing to press');
  }
  // A refused key with no engine after it does not send the user back to the mic.
  const last = card({ view: 'voice', why: 'refused', service: 'openrouter', reason: 'auth', next: 'none' });
  assert.match(last.says(), /OpenRouter did not accept your API key\./);
  assert.ok(!/dictate again/.test(last.says()) && last.button('Open settings'));
});

// ---- 4. Words and looks ----------------------------------------------------------------

test('every line the frames can say is in every catalog', async () => {
  const locales = fs.readdirSync(path.join(root, 'extension/_locales'), { withFileTypes: true }).filter((one) => one.isDirectory()).map((one) => one.name);
  assert.strictEqual(locales.length, 15);
  const keys = new Set(Array.from(SCRIPT.matchAll(/say\('(\w+)'/g), (m) => m[1]));
  assert.ok(keys.size > 40);
  for (const code of locales) {
    const catalog = JSON.parse(read('extension/_locales/' + code + '/messages.json'));
    for (const key of keys) assert.ok(catalog[key] && catalog[key].message, code + ' lacks ' + key);
  }
  for (const f of opened) assert.deepStrictEqual(f.missing, []);
});

test('the layout follows the reading direction', async () => {
  assert.ok(!/(?:margin|padding|border)-(?:left|right):|text-align: right/.test(CSS.replace(/#box\.steer \{[^}]*\}/, '')), 'one-sided spacing uses logical properties');
  const left = CSS.match(/[^\n]*text-align: left[^\n]*/g);
  assert.ok(left.length === 1 && left[0].startsWith('[dir="rtl"]') && /\.command/.test(left[0]) && /direction: ltr/.test(left[0]), 'only commands and code are pinned left to right');
  assert.match(CSS, /\[dir="rtl"\] :is\([^)]*\.asked[^)]*\.answer\)[^}]*unicode-bidi: plaintext/);
});

test('controls are 44px tall, focus shows, and secrets have no field here', async () => {
  assert.match(CSS, /\.btn \{[^}]*min-height: 44px/);
  assert.match(CSS, /\.row \{[^}]*min-height: 44px/);
  assert.match(CSS, /\.icon::before \{[^}]*inset: -10px/);
  assert.match(CSS, /:focus-visible[^{]*\{ outline: 2px solid var\(--focus\)/);
  assert.match(CSS, /@media \(forced-colors: active\)/);
  // Only the mic moves while it listens: its stop square breathes, the level beats.
  const [moving, still] = CSS.split('@media (prefers-reduced-motion: reduce)');
  assert.deepStrictEqual(Array.from(moving.matchAll(/([^\n{}]+)\{[^}]*animation: /g), (m) => m[1].trim()), ['#mic.on svg', '#level i']);
  assert.match(still, /#mic\.on svg, #level i \{ animation: none; \}/);
  assert.ok(!/transition/.test(CSS));
  assert.match(CSS, /#mic \{[^}]*width: 36px; height: 36px/);
  assert.match(CSS, /#mic::before \{[^}]*inset: -4px/, 'a press area of 44px');
  assert.match(CSS, /#mic:focus-visible \{ outline: 2px solid var\(--focus\)/);
  assert.match(CSS, /#everyone \{[^}]*min-height: 44px/);
  assert.match(CSS, /#everyone:focus-visible \{ outline: 2px solid var\(--focus\)/);
  assert.match(CSS, /#field:has\(\.steer\) #everyone, #everyone:focus-visible \{ padding-inline: 12px; \}/, 'the ring stands clear of the words');
  assert.ok(!/type="password"/.test(HTML) && !/'password'/.test(SCRIPT), 'passwords and PINs belong to the vault sheet');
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
  console.log(`heads-up-frame: ${tests.length - failed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})();
