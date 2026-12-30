'use strict';

/**
 * The read-back guard around vault fills: FSB keeps every value it filled
 * out of what its tools return and out of the screenshots it takes, by
 * matching the value itself, whichever field or node holds it by then.
 *
 *   1. extension/vault/secret-registry.js: every fill notes the secrets it
 *      types into a tab, with the origin it fills (vault/vault-fill.js
 *      before each send, background.js sendMessageWithRetry for any fill
 *      message, and autopilot's sign-in), in the worker's memory only,
 *      until the tab closes or the vault is reset, whatever the page shows
 *      meanwhile (a page that takes a value away and shows it again after
 *      Back or a redraw is still hidden). scrub() hides them in
 *      every string and number of a result, looking for each value as it
 *      is, escaped in a JSON string, escaped as HTML and URL-encoded: a
 *      string equal to a value reads as [hidden]; a value of 6 characters
 *      or more is replaced inside longer text too, a card number also with
 *      single spaces or hyphens between its digits (a shorter code only as
 *      it is, so dates stay), and a cut-short one from its first 6
 *      characters where the text ends or "..." follows; a shorter value,
 *      and a spaced code, where it stands alone, as a whole string, in
 *      quotes (a page snapshot's `= "737"`, an execute_js result's JSON)
 *      or as a bare number in JSON. Short values count on their own tab,
 *      long ones on every tab; with no tab, every value counts. Keys are
 *      kept, and screenshot pixels pass over whole. Each pass is linear:
 *      a long JSON array of a security code and a long run of backslashes
 *      take milliseconds.
 *   2. Every way a tool result leaves FSB goes through it: each frame on
 *      MCP's socket (its own id and type left alone), its action and route
 *      results before they are recorded, autopilot's tool results before
 *      they join the conversation and its provider requests' conversation
 *      as they leave (tool schemas and roles left alone), the older
 *      provider path, session replay records, the automation log (get_logs)
 *      and the diagnostics ring. Autopilot's execute_js returns arrays and
 *      plain objects as JSON, as MCP's does.
 *   3. Before a screenshot, fields on the tab holding a value the scrub
 *      would hide, and page text showing one (a card preview), are drawn
 *      as dots, in the top frame's open and closed shadow roots and
 *      same-origin frames too; until the capture is done a field or text
 *      the page adds, changes or restyles is dotted as it appears, the page
 *      is checked again after the picture (and the picture taken again
 *      when a value slipped through), and every element is put back
 *      exactly as it was, style attribute included, or as the page
 *      restyled it meanwhile (utils/screenshot-capture.js); a page FSB
 *      cannot reach for that gets no screenshot, also when it refuses
 *      the overlay script (a page that runs no script at all is refused
 *      for good, a single failed call retryably). set_attribute,
 *      from MCP or autopilot, may not change the type, style or value
 *      attribute of such a field (vault_field_protected), and
 *      select_text_range reads as [hidden] when the element it selected in
 *      shows a filled value, whatever piece the offsets pick (the page
 *      sends that element's text beside the selection, and the worker
 *      drops it: scrubSelection). A page call carries only the values
 *      filled on the origin the tab's top frame shows (a blob: document
 *      counting as the page that built it), into that very document; a
 *      page of another origin is not called.
 *   4. Every trick earlier review rounds beat node following with (Show
 *      password buttons that swap the field, Vue's v-if, a hidden twin, a
 *      clone, focus and an input event, a copy into another field, shadow
 *      roots, a type toggle, dots taken off, short PINs, admin/admin, a
 *      page's own dots, spaced card numbers, codes) runs as a case against
 *      the value check, as do the checkout page with label-for fields, a
 *      long password a page's Show button turned into text and FSB's reads
 *      cut short, and a password with HTML's special characters, with the
 *      stated limits: a value edited in the middle, a short value inside
 *      longer text and a code split over one-digit boxes are not found.
 *   5. extension/content/utils.js and MCP's change report keep a rule of
 *      their own that remembers nothing: a field that looks secret now (a
 *      password box, or one the page draws as dots) reads as [hidden], with
 *      the attributes and HTML a page mirrored its value into
 *      (content/dom-analysis.js, triggers, get_text, get_attribute,
 *      type_text, a click's states). The fills write no style.
 *   6. While FSB's vault sheet asks on a tab, tools that could click, type
 *      or capture there are refused with vault_sheet_open
 *      (fsbVaultFill.sheetGuard): mcp-bridge-client.js's action path, judged
 *      by the tool a wire verb names, the capture_screenshot route, run_task
 *      and capabilities that write, and autopilot's own tools
 *      (ai/tool-executor.js executeTool); read-only tools and other tabs are
 *      left alone, and the guard lifts once the ask ends.
 *
 * Run: node tests/vault-read-guard.test.js
 */

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const { makeHarness, plain, idle } = require('./helpers/vault-fill-harness');
const { readWorkerSource } = require('./helpers/worker-source.js');

let passed = 0;
let failed = 0;

function check(cond, msg) {
  if (cond) {
    passed += 1;
    console.log('  PASS:', msg);
  } else {
    failed += 1;
    console.error('  FAIL:', msg);
  }
}

const read = (rel) => fs.readFileSync(path.join(__dirname, '..', rel), 'utf8');
const UTILS = read('extension/content/utils.js');
const ACTIONS = read('extension/content/actions.js');
const DOM_ANALYSIS = read('extension/content/dom-analysis.js');
const BRIDGE = read('extension/ws/mcp-bridge-client.js');
const DISPATCHER = read('extension/ws/mcp-tool-dispatcher.js');

// ---- a small field model ------------------------------------------------------

class FakeElement {
  constructor(attrs, parent, tagName) {
    this.attrs = Object.assign({}, attrs);
    this.parentElement = parent || null;
    this.tagName = (tagName || 'div').toUpperCase();
    this.visible = true;
    this.styleProps = {};
    const element = this;
    this.style = {
      setProperty(name, value, priority) {
        if (element.frozenStyle) throw new Error('frozen');
        element.styleProps[name] = value + (priority ? ' !' + priority : '');
      },
      getPropertyValue(name) {
        return String(element.styleProps[name] || '').replace(/ !important$/, '');
      },
      getPropertyPriority(name) {
        return / !important$/.test(String(element.styleProps[name] || '')) ? 'important' : '';
      },
      removeProperty(name) {
        delete element.styleProps[name];
      },
    };
  }
  get parentNode() { return this.parentElement; }
  // HTML attribute names are case-insensitive.
  getAttribute(name) {
    const key = String(name).toLowerCase();
    return Object.prototype.hasOwnProperty.call(this.attrs, key) ? String(this.attrs[key]) : null;
  }
  setAttribute(name, value) { this.attrs[name] = String(value); }
  contains(other) { for (let node = other; node; node = node.parentElement) if (node === this) return true; return false; }
  get offsetParent() { return this.visible ? (this.parentElement || {}) : null; }
}

function makeContentContext(extra) {
  class HTMLInputElement extends FakeElement {
    get value() { return this._value || ''; }
    set value(next) { this._value = String(next); }
    get type() { return (this.getAttribute('type') || 'text').toLowerCase(); }
    get name() { return this.getAttribute('name') || ''; }
    get id() { return this.getAttribute('id') || ''; }
    get labels() { return []; }
    focus() { context.document.activeElement = this; }
    // An input event a script dispatches (FSB's fills do) reaches the
    // document's listeners untrusted.
    dispatchEvent(event) {
      if (event && event.type === 'input') {
        const field = this;
        listeners.filter((entry) => entry.type === 'input')
          .forEach((entry) => entry.listener({ type: 'input', target: field, isTrusted: false, composedPath: () => [field] }));
      }
      return true;
    }
  }
  class HTMLTextAreaElement extends HTMLInputElement {}
  const inputs = [];
  const documentElement = new FakeElement({}, null, 'html');
  const body = new FakeElement({}, documentElement, 'body');
  const form = new FakeElement({}, body, 'form');
  const input = (attrs, extraProps, parent) => {
    const element = Object.assign(new HTMLInputElement(attrs, parent || form, 'input'), extraProps || {});
    inputs.push(element);
    return element;
  };
  const window = { location: { origin: 'https://example.com' }, __FSB_SKIP_INIT__: false, FSB: { logger: {}, _modules: {} } };
  const listeners = [];
  const context = Object.assign({
    window,
    document: {
      body, documentElement, querySelectorAll: () => inputs.slice(),
      addEventListener: (type, listener, capture) => listeners.push({ type, listener, capture }),
    },
    HTMLInputElement,
    HTMLTextAreaElement,
    Event: class Event { constructor(type) { this.type = type; } },
    console,
  }, extra || {});
  context.globalThis = context;
  vm.runInNewContext(UTILS, context, { filename: 'content/utils.js' });
  const FSB = window.FSB;
  context.FSB = FSB;
  // An edit as the browser reports it (the user's typing, FSB's own, a
  // paste): the field has focus, its value changes, then a trusted input
  // event reaches the document.
  const edit = (field, value) => {
    context.document.activeElement = field;
    field.value = value;
    listeners.filter((entry) => entry.type === 'input')
      .forEach((entry) => entry.listener({ type: 'input', target: field, isTrusted: true, composedPath: () => [field] }));
  };
  // The page takes a field out of the document (a swap-type Show password
  // button does, as it adds the new field).
  const remove = (field) => {
    const at = inputs.indexOf(field);
    if (at >= 0) inputs.splice(at, 1);
    field.isConnected = false;
    field.parentElement = null;
  };
  return { context, FSB, input, form, wrapper: (parent) => new FakeElement({}, parent || form), HTMLInputElement, edit, remove, listeners };
}

// ---- 1. the record of secret values FSB filled, and the scrub --------------------

const REGISTRY_SOURCE = read('extension/vault/secret-registry.js');
const SecretRegistry = require('../extension/vault/secret-registry.js');
// Loading the file installs the worker's own instance; the checks here make
// their own.
delete global.fsbSecretRegistry;
delete global.FsbSecretRegistry;

const PASSWORD = 'Sup3r-Secret-Passw0rd!';
const CARD_NUMBER = '4111111111111111';
const CVV = '737';
const OTP = '123456';

// The page every test tab's top frame shows unless a test says otherwise:
// the origin a fill is noted with below.
const PAGE_ORIGIN = 'https://shop.example';
const defaultNavigation = { async getFrame() { return { frameId: 0, url: PAGE_ORIGIN + '/checkout' }; } };

// A registry on a test clock, with timers it can see. Its chrome always
// answers webNavigation.getFrame (with PAGE_ORIGIN) unless the test gives
// its own.
function makeRegistry(extra) {
  const options = Object.assign({}, extra || {});
  options.chrome = Object.assign({ webNavigation: defaultNavigation }, options.chrome || {});
  const clock = { now: 1000000 };
  const timers = new Map();
  const repeats = new Map();
  let nextId = 1;
  let awake = 0;
  const registry = SecretRegistry.createSecretRegistry(Object.assign({
    now: () => clock.now,
    setTimeout: (fn, ms) => { const id = nextId++; timers.set(id, { fn, at: clock.now + ms }); return id; },
    clearTimeout: (id) => timers.delete(id),
    setInterval: (fn) => { const id = nextId++; repeats.set(id, fn); return id; },
    clearInterval: (id) => repeats.delete(id),
    keepAwake: () => { awake += 1; },
  }, options));
  const advance = (ms) => {
    clock.now += ms;
    for (const [id, timer] of [...timers]) {
      if (timer.at <= clock.now) { timers.delete(id); timer.fn(); }
    }
  };
  const tick = () => { for (const fn of repeats.values()) fn(); };
  return { registry, clock, advance, tick, repeats, timers, awake: () => awake };
}

function checkScrubRules() {
  console.log('\n--- the scrub: what a filled value looks like in a result ---');
  const { registry } = makeRegistry();
  check(registry.hasAny() === false && registry.scrub(1, { a: PASSWORD }).a === PASSWORD, 'with nothing filled, results pass untouched');
  registry.note(1, [PASSWORD, CVV, OTP]);
  registry.note(1, '4111 1111 1111 1111');
  registry.note(1, ['12', '', null, undefined, {}, 7]);
  const result = {
    success: true,
    text: PASSWORD,
    padded: '  737\n',
    sentence: 'Your password is ' + PASSWORD + ' ok',
    price: 'Total: $737.00',
    quantity: '1737',
    spaced: '4111 1111 1111 1111',
    dashed: 'card 4111-1111-1111-1111 exp 08/31',
    plainCard: CARD_NUMBER,
    code: 'code 123 456 sent',
    codeAsIs: 'code 123456 sent',
    codeWhole: ' 123 456 ',
    codeQuoted: 'textbox "Code" = "123-456"',
    nested: [{ change_report: { inputs_changed: [{ selector: '#pw', before: '', after: PASSWORD }] } },
      { attributes: { 'data-value': CARD_NUMBER, title: 'Card ' + CARD_NUMBER } }],
    keyed: { [PASSWORD]: 'x' },
    untouched: { a: 'nothing here', list: [1, 2, 3] },
  };
  const out = registry.scrub(1, result);
  check(out !== result && result.text === PASSWORD, 'the result is a copy; the original is left as it was');
  check(out.text === '[hidden]' && out.padded === '[hidden]', 'a string equal to a value reads as [hidden], white space around it aside');
  check(out.sentence === 'Your password is [hidden] ok', 'a long value inside longer text is replaced, the rest kept');
  check(out.price === 'Total: $737.00' && out.quantity === '1737',
    'a short value (3-5 characters) inside longer text is left alone, so prices and quantities read as they are');
  check(out.spaced === '[hidden]' && out.dashed === 'card [hidden] exp 08/31' && out.plainCard === '[hidden]',
    'a card number matches written with single spaces or hyphens between its digits');
  check(out.code === 'code 123 456 sent' && out.codeAsIs === 'code [hidden] sent' && out.codeWhole === '[hidden]' && out.codeQuoted === 'textbox "Code" = "[hidden]"',
    'a one-time code (6 to 11 digits) is found inside longer text only as it is; spaced, only where it stands alone (a page formatting its code field)');
  {
    const dates = makeRegistry().registry;
    dates.note(7, ['202612']);
    const stamped = dates.scrub(7, { text: 'Order placed 2026-12-01 at 10:00', ts: '2026-12-01T10:00:00.000Z', id: 'ref 2026 12', sent: 'code 202612' });
    check(stamped.text === 'Order placed 2026-12-01 at 10:00' && stamped.ts === '2026-12-01T10:00:00.000Z' && stamped.id === 'ref 2026 12' && stamped.sent === 'code [hidden]',
      'so a date or a timestamp holding a code\'s digits stays readable (only card numbers match with separators inside text)');
  }
  check(out.nested[0].change_report.inputs_changed[0].after === '[hidden]' && out.nested[1].attributes['data-value'] === '[hidden]'
      && out.nested[1].attributes.title === 'Card [hidden]', 'every string leaf is scrubbed, however deep (a change report, attributes)');
  check(Object.keys(out.keyed)[0] === PASSWORD && out.keyed[PASSWORD] === 'x',
    'keys are kept as they are: a result names its fields, so a protocol field or schema key is never rewritten');
  check(out.untouched === result.untouched, 'parts with nothing to hide are passed over, not copied');
  check(JSON.stringify(registry.scrub(1, out)) === JSON.stringify(out), 'a scrubbed result scrubs to itself');
  check(!/Sup3r|4111|123456|123-456/.test(JSON.stringify(Object.assign({}, out, { keyed: null, code: null }))), 'nothing of a filled value is left in the result');
  const pixels = 'iVBORw0KGgo' + 'A'.repeat(4096) + PASSWORD.replace(/[^A-Za-z0-9]/g, '') + 'B'.repeat(10);
  check(registry.scrub(1, { image_data: pixels }).image_data === pixels, 'screenshot pixels (base64) pass over whole');
  const mixed = { text: 'Ann ' + PASSWORD + ' x '.repeat(1000) };
  check(registry.scrub(1, mixed).text.indexOf(PASSWORD) < 0, 'long text that is not pixels is scrubbed');
  check(registry.scrub(1, PASSWORD) === '[hidden]' && registry.scrub(1, 42) === 42 && registry.scrub(1, null) === null,
    'a bare string, number or null works too');
  const cyclic = { a: PASSWORD };
  cyclic.self = cyclic;
  const cyclicOut = registry.scrub(1, cyclic);
  check(cyclicOut.a === '[hidden]' && cyclicOut.self === '[circular]', 'a part that holds itself does not loop, nor keep the value');
  const shared = { text: PASSWORD };
  const dag = registry.scrub(1, { first: shared, second: shared });
  check(dag.first === dag.second && dag.first.text === '[hidden]', 'a part met twice is scrubbed once and shared');

  console.log('\n--- which values count where ---');
  registry.note(2, ['4321']);
  check(registry.scrub(1, { v: CVV }).v === '[hidden]' && registry.scrub(2, { v: CVV }).v === CVV,
    'a short value counts on the tab it was filled on only');
  check(registry.scrub(2, { v: PASSWORD }).v === '[hidden]' && registry.scrub(2, { v: 'x ' + CARD_NUMBER }).v === 'x [hidden]',
    'a long value counts on every tab');
  check(registry.scrub(null, { a: CVV, b: '4321' }).a === '[hidden]' && registry.scrub(null, { b: '4321' }).b === '[hidden]',
    'with no tab, every live value counts');
  check(registry.scrub(1, { v: '12' }).v === '12', 'values under three characters are never kept');
  const formatted = makeRegistry().registry;
  formatted.note(5, '4111 1111 1111 1111');
  check(formatted.scrub(5, { v: CARD_NUMBER }).v === '[hidden]', 'a card number noted with spaces is kept as its digits too');

  console.log('\n--- what a fill notes ---');
  const notes = makeRegistry().registry;
  notes.noteFillMessage(9, { action: 'executeAction', tool: 'fillCredentialFields',
    params: { username: 'ann.lee', password: PASSWORD, oneTimeCode: '987654', expectedOrigin: 'https://example.com' } });
  notes.noteFillMessage(9, { action: 'executeAction', tool: 'fillPaymentFields',
    params: { cardNumber: '5555555555554444', cvv: '4242', cardholderName: 'Ann Lee', expiryMonth: '08', expiryYear: '2031' } });
  notes.noteFillMessage(9, { action: 'executeAction', tool: 'type', params: { text: 'typed-by-agent' } });
  notes.noteFillMessage(9, { action: 'getDOM', tool: 'fillCredentialFields', params: { password: 'not-a-fill' } });
  const seen = notes.valuesForPage(9);
  check(seen.includes(PASSWORD) && seen.includes('987654') && seen.includes('5555555555554444') && seen.includes('4242'),
    'a login fill notes the password and one-time code; a card fill the card number and security code');
  check(!seen.includes('ann.lee') && !seen.includes('Ann Lee') && !seen.includes('2031') && !seen.includes('typed-by-agent') && !seen.includes('not-a-fill'),
    'never the username, the name on the card, the expiry, or anything that is not a fill');
}

// The ways FSB's own tools write a field's whole value inside a longer
// string, and cut a long one short, as the review found them.
const LONG_PASSWORD = 'Correct-Horse-Battery-Staple-Ocean-Violet-42!x';
const HTML_PASSWORD = 'Tr0ub4dor&3"<Quote>';

function checkScrubForms() {
  console.log('\n--- the scrub: a value as FSB\'s own output writes it ---');
  const { registry } = makeRegistry();
  registry.note(1, [PASSWORD, CARD_NUMBER, CVV, LONG_PASSWORD, HTML_PASSWORD, '12345678']);

  // A short value standing alone in a longer string.
  const snapshot = '`e13: label` `e4: textbox "Expiry" = "08/31"`\n`e14: label` `e5: textbox "CVC" = "737"`\n`e15: label` `e9: textbox "Quantity" = "1"`';
  const shortForms = registry.scrub(1, {
    snapshot,
    array: JSON.stringify(['Ann Lee', CARD_NUMBER, '08/31', CVV, '1', '', '']),
    object: JSON.stringify({ cvc: CVV, qty: '1' }),
    twice: JSON.stringify(JSON.stringify({ cvc: CVV })),
    bareNumber: JSON.stringify({ cvc: 737, qty: 1, total: 1737, price: 7.37 }),
    numberArray: '[737, 1, 17370]',
    html: '<input id="cccsc" value="737"> <span title=&quot;737&quot;>',
    selector: 'input[value="737"]',
    prices: 'Total: $737.00 for 1737 items, code 737x, ref "$737"',
    prose: 'Items: 737, shipped',
  });
  check(shortForms.snapshot.includes('`e5: textbox "CVC" = "[hidden]"`') && shortForms.snapshot.includes('= "08/31"') && shortForms.snapshot.includes('= "1"'),
    'a page snapshot\'s `= "737"` (a label-for checkout field) reads as `= "[hidden]"`; the expiry and quantity stay');
  check(shortForms.array === '["Ann Lee","[hidden]","08/31","[hidden]","1","",""]' && shortForms.object === '{"cvc":"[hidden]","qty":"1"}',
    'execute_js results as JSON: a short value in its own quotes is hidden, in an array and an object');
  check(shortForms.twice === JSON.stringify(JSON.stringify({ cvc: '[hidden]' })), 'and in JSON written inside a JSON string');
  check(shortForms.bareNumber === '{"cvc":"[hidden]","qty":1,"total":1737,"price":7.37}' && shortForms.numberArray === '["[hidden]", 1, 17370]',
    'a bare number in JSON equal to it is hidden; other numbers holding its digits stay');
  {
    // A tool result as a provider request carries it: JSON inside a JSON
    // string, scrubbed with every live value (a short one from another tab).
    const carried = JSON.stringify({ success: true, result: JSON.stringify({ cvc: 737, n: [1, 737] }) });
    const scrubbed = registry.scrub(null, { content: carried, bare: '["a\\\\", 737]' });
    let parsed = null;
    try { parsed = JSON.parse(JSON.parse(scrubbed.content).result); } catch (_error) { parsed = null; }
    check(parsed && parsed.cvc === '[hidden]' && parsed.n[1] === '[hidden]' && parsed.n[0] === 1
        && JSON.stringify(JSON.parse(scrubbed.bare)) === '["a\\\\","[hidden]"]',
      'a bare number hidden inside JSON written in a JSON string gets quotes escaped as deep, so both still parse');
  }
  check(shortForms.html === '<input id="cccsc" value="[hidden]"> <span title=&quot;[hidden]&quot;>' && shortForms.selector === 'input[value="[hidden]"]',
    'so is one in an HTML attribute or a selector');
  check(shortForms.prices === 'Total: $737.00 for 1737 items, code 737x, ref "$737"' && shortForms.prose === 'Items: 737, shipped',
    'a short value inside longer text stays, quoted or not (prices, quantities, order numbers)');

  // Numbers.
  check(JSON.stringify(registry.scrub(1, { a: 737, b: 4111111111111111, c: 12345678, d: 7370, e: 7.37 })) === '{"a":"[hidden]","b":"[hidden]","c":"[hidden]","d":7370,"e":7.37}',
    'a number equal to a filled value is hidden (a card number or code as a number, a short code on its own tab)');
  check(JSON.stringify(registry.scrub(null, { a: 737, b: 4111111111111111 })) === '{"a":737,"b":"[hidden]"}',
    'with no tab, a short number is left alone, so a count or a size in a frame is not taken for a PIN');

  // A long value cut short, as FSB's reads cut it.
  const cut = registry.scrub(1, {
    snapshot: '`e7: textbox "Password" = "' + LONG_PASSWORD.slice(0, 37) + '..."`',
    previousValue: PASSWORD.slice(0, 20),
    nodesAdded: ('x'.repeat(180) + LONG_PASSWORD).slice(0, 200),
    formHtml: ('<form><input value="' + LONG_PASSWORD + '"></form>').slice(0, 30) + '...',
    unicode: LONG_PASSWORD.slice(0, 21) + '… more',
    card: 'card 4111 1111 11...',
    code: 'sent 123456',
    short: 'tail Corre',
    notCut: 'Correct-Horse is a phrase',
    marked: 'text ' + LONG_PASSWORD.slice(0, 18) + '\n[...text truncated at 30K chars]',
  });
  check(cut.snapshot === '`e7: textbox "Password" = "[hidden]..."`' && cut.previousValue === '[hidden]',
    'a long value cut short is hidden: a snapshot\'s 37 characters and "...", type_text\'s 20-character previousValue');
  check(cut.nodesAdded === 'x'.repeat(180) + '[hidden]' && cut.formHtml === '<form><input value="[hidden]...' && cut.unicode === '[hidden]… more',
    'and wherever a cut ends the text or comes before "..." or "…" (a change report\'s text, form HTML)');
  check(cut.card === 'card [hidden]...' && cut.code === 'sent [hidden]', 'a card number or code cut short too, spaced or plain');
  check(cut.marked === 'text [hidden]\n[...text truncated at 30K chars]', 'and before a "[..." mark after a line break');
  check(cut.short === 'tail Corre' && cut.notCut === 'Correct-Horse is a phrase',
    'fewer than 6 characters of it, or its start followed by other text, stay (the stated limit)');

  // Escaped forms.
  const escaped = registry.scrub(1, {
    outerHTML: '<input id="pw" type="text" value="Tr0ub4dor&amp;3&quot;&lt;Quote&gt;">',
    olderHTML: '<input value="Tr0ub4dor&amp;3&quot;<Quote>">',
    text: '<p>Tr0ub4dor&amp;3"&lt;Quote&gt;</p>',
    json: JSON.stringify({ p: HTML_PASSWORD }),
    url: 'https://example.com/login?password=' + encodeURIComponent(HTML_PASSWORD) + '&next=1',
    form: 'password=' + new URLSearchParams([['v', HTML_PASSWORD]]).toString().slice(2),
  });
  check(escaped.outerHTML === '<input id="pw" type="text" value="[hidden]">' && escaped.olderHTML === '<input value="[hidden]">' && escaped.text === '<p>[hidden]</p>',
    'a value as the browser writes it into HTML (outerHTML of a mirrored value attribute, or text) is hidden');
  check(escaped.json === '{"p":"[hidden]"}' && escaped.url === 'https://example.com/login?password=[hidden]&next=1' && escaped.form === 'password=[hidden]',
    'and escaped inside JSON, or URL-encoded as a form sends it');

  // Pixels pass over whole by where they sit, not by how they look.
  const png = 'iVBORw0KGgo' + 'A'.repeat(2000);
  const images = registry.scrub(1, {
    image_data: png,
    block: { type: 'image', source: { type: 'base64', media_type: 'image/png', data: png } },
    gemini: { inline_data: { mime_type: 'image/png', data: png } },
    url: 'data:image/png;base64,' + png,
  });
  check(images.image_data === png && images.block.source.data === png && images.gemini.inline_data.data === png && images.url === 'data:image/png;base64,' + png,
    'screenshot pixels pass over whole: image_data, an image part\'s data, a base64 image data URL');
  registry.note(1, 'Sup3rSecretPassw0rd');
  check(registry.scrub(1, { text: 'A'.repeat(1100) + 'Sup3rSecretPassw0rd' }).text === 'A'.repeat(1100) + '[hidden]'
      && registry.scrub(1, { image_data: 'A'.repeat(1100) + '-' + PASSWORD }).image_data.endsWith('-[hidden]'),
  'any other long base64-looking text is scrubbed, and so is an image field that is not base64');

  // An MCP frame and a provider request keep their own fields.
  const words = makeRegistry().registry;
  words.note(1, ['string', 'user', '123456']);
  const frame = words.scrubFrame({ id: 'mcp_ab_3_1234567', type: 'string', method: 'string', payload: { text: 'a string here', count: 123456 } });
  check(frame.id === 'mcp_ab_3_1234567' && frame.type === 'string' && frame.method === 'string'
      && frame.payload.text === 'a [hidden] here' && frame.payload.count === '[hidden]',
  'an MCP frame keeps its own id, type and method (a value that is a common word, a code among the id\'s digits); its payload is scrubbed');
  const body = {
    model: 'string',
    messages: [
      { role: 'user', content: 'the string user typed' },
      { role: 'tool', tool_call_id: 'string', name: 'string', content: JSON.stringify({ value: 'user', note: 'a string' }) },
      { role: 'user', content: [{ type: 'text', text: 'string' }, { type: 'image_url', image_url: { url: 'data:image/png;base64,' + png } }] },
    ],
    tools: [{ type: 'function', function: { name: 'string', description: 'a string tool', parameters: { type: 'object', properties: { a: { type: 'string' } } } } }],
  };
  const request = words.scrubRequest(body);
  check(request.tools === body.tools && request.model === 'string' && request.messages[0].role === 'user' && request.messages[1].tool_call_id === 'string'
      && request.messages[1].name === 'string' && request.messages[2].content[0].type === 'text',
  'a provider request keeps its tool schemas, model, roles, ids, tool names and block types');
  check(request.messages[0].content === 'the [hidden] user typed' && request.messages[1].content === '{"value":"[hidden]","note":"a [hidden]"}'
      && request.messages[2].content[0].text === '[hidden]' && request.messages[2].content[1].image_url.url === body.messages[2].content[1].image_url.url,
  'and scrubs the conversation in it, images aside');
  const gemini = words.scrubRequest({ contents: [{ role: 'user', parts: [{ text: 'string' }, { functionResponse: { name: 'string', response: { v: 'string' } } }] }],
    systemInstruction: { parts: [{ text: 'the string' }] }, generationConfig: { responseMimeType: 'string' } });
  check(gemini.contents[0].role === 'user' && gemini.contents[0].parts[0].text === '[hidden]' && gemini.contents[0].parts[1].functionResponse.name === 'string'
      && gemini.contents[0].parts[1].functionResponse.response.v === '[hidden]' && gemini.systemInstruction.parts[0].text === 'the [hidden]'
      && gemini.generationConfig.responseMimeType === 'string', 'Gemini\'s request shape too');
  const payloads = words.scrubRequest({
    contents: [{ role: 'model', parts: [{ functionCall: { name: 'string', args: { name: 'string', id: 'user' } } }] },
      { role: 'user', parts: [{ functionResponse: { name: 'string', response: { name: 'string', type: 'user', id: 'string' } } }] }],
    messages: [{ role: 'assistant', content: [{ type: 'tool_use', id: 'string', name: 'string', input: { type: 'user', name: 'string' } }] }],
  });
  const call = payloads.contents[0].parts[0].functionCall;
  const response = payloads.contents[1].parts[0].functionResponse;
  const use = payloads.messages[0].content[0];
  check(call.name === 'string' && response.name === 'string' && use.name === 'string' && use.id === 'string' && use.type === 'tool_use'
      && call.args.name === '[hidden]' && call.args.id === '[hidden]' && response.response.name === '[hidden]' && response.response.type === '[hidden]'
      && response.response.id === '[hidden]' && use.input.type === '[hidden]' && use.input.name === '[hidden]',
  'a tool\'s output or arguments as an object (functionResponse.response, functionCall.args, tool_use input) is content all through, fields named like the protocol\'s included');
}

function checkRecordingScrub() {
  console.log('\n--- page recordings: the same scrub, string by string ---');
  const { registry } = makeRegistry();
  // As the capture kit (dist/content/page-recorder-capture.js) writes them:
  // node ids are strings numbered from 1 up, with a nodeIds list beside a
  // snapshot or an added subtree; times, sizes and offsets are numbers.
  const chunk = [{ seq: 4, t0: 737, events: [
    { t: 737, type: 'ext:dom-snapshot', payload: { html: '<p>x</p>', nodeIds: ['736', '737', '738'], bodyNid: 'body',
      frames: [{ frameNid: '737', htmlNid: '737', bodyNid: '737', nodeIds: ['737'], html: '<input value="' + CVV + '">' }],
      shadowRoots: [{ hostNid: '737', nodeIds: ['737'], html: '' }], scrollY: 737, streamSessionId: 'stream_737', snapshotId: 737 } },
    { t: 738, type: 'ext:dom-mutations', payload: { streamSessionId: 'stream_737', snapshotId: 737, mutations: [
      { op: 'value', nid: '737', value: PASSWORD },
      { op: 'attr', nid: '737', attr: 'value', val: CVV },
      { op: 'text', nid: '123456', text: CVV },
      { op: 'text', nid: '9', text: 'code ' + OTP },
      { op: 'add', parentNid: '737', beforeNid: '737', html: '<input name="sc" value="' + CVV + '">', nodeIds: ['737', '739'] },
      { op: 'rm', nid: '737' },
      { op: 'style-source', sourceId: '737', text: CVV },
    ] } },
  ] }];
  check(registry.scrubRecording(5, chunk) === chunk, 'with nothing filled, a recording passes untouched');
  registry.note(5, [PASSWORD, CVV, OTP]);
  const out = registry.scrubRecording(5, chunk);
  const snapshot = out[0].events[0].payload;
  const ops = out[0].events[1].payload.mutations;
  check(ops[0].value === '[hidden]' && ops[1].val === '[hidden]' && ops[2].text === '[hidden]' && ops[3].text === 'code [hidden]'
    && ops[6].text === '[hidden]',
    'strings in a recording are scrubbed as in a tool result: a field\'s value, an attribute, text');
  check(ops[0].nid === '737' && ops[1].nid === '737' && ops[2].nid === '123456' && ops[5].nid === '737'
    && ops[4].parentNid === '737' && ops[4].beforeNid === '737' && ops[4].nodeIds.join() === '737,739' && ops[6].sourceId === '737',
    'node ids, which the kit writes as strings, are left alone, even one equal to a filled code');
  check(snapshot.nodeIds.join() === '736,737,738' && snapshot.frames[0].frameNid === '737' && snapshot.frames[0].htmlNid === '737'
    && snapshot.frames[0].bodyNid === '737' && snapshot.frames[0].nodeIds[0] === '737' && snapshot.shadowRoots[0].hostNid === '737'
    && snapshot.shadowRoots[0].nodeIds[0] === '737' && snapshot.streamSessionId === 'stream_737',
    'and so is a snapshot\'s nodeIds list, its frames\' and shadow roots\' ids, and the stream id, at any depth');
  check(out[0].t0 === 737 && out[0].events[0].t === 737 && snapshot.snapshotId === 737 && snapshot.scrollY === 737,
    'its numbers (times, the snapshot id, scroll offsets) are left alone');
  check(snapshot.frames[0].html === '<input value="[hidden]">' && ops[4].html === '<input name="sc" value="[hidden]">',
    'while a short value in its own quotes in a frame\'s or an added subtree\'s HTML is hidden');
  check(registry.scrub(5, { n: 737 }).n === '[hidden]', 'scrub still hides such a number in a tool result');
  check(chunk[0].events[1].payload.mutations[0].value === PASSWORD, 'the chunk handed in is not changed');
  check(registry.scrubRecording(6, [{ text: CVV }])[0].text === CVV && registry.scrubRecording(6, [{ text: PASSWORD }])[0].text === '[hidden]',
    'on another tab\'s recording a short value stays and a long one is hidden');

  // An id equal to a filled value is no hit, and scrubbing a recording
  // changes nothing in the record: the code counts until its tab closes,
  // as it does for a tool result.
  const t = makeRegistry();
  t.registry.note(5, CVV);
  const ids = [{ events: [{ t: 1, payload: { nodeIds: ['736', '737'], mutations: [{ op: 'rm', nid: '737' }] } }] }];
  check(t.registry.scrubRecording(5, ids) === ids, 'a recording whose ids alone equal a filled code passes untouched');
  t.advance(SecretRegistry.TTL_MS * 48 * 7);
  check(t.registry.scrubRecording(5, ids) === ids && t.registry.scrubRecording(5, [{ text: CVV }])[0].text === '[hidden]',
    'and the code is still hidden in its tab\'s recording a week later, its ids still left alone');
  t.registry.forgetTab(5);
  check(t.registry.hasAny() === false && t.registry.scrubRecording(5, [{ text: CVV }])[0].text === CVV,
    'until the tab closes');
}

function checkRegistryLifetime() {
  console.log('\n--- how long the record lasts ---');
  const t = makeRegistry();
  t.registry.note(3, PASSWORD, PAGE_ORIGIN);
  check(t.repeats.size === 1 && t.timers.size === 0, 'while it holds a value, the worker is kept awake, and no timer is set to forget it');
  t.tick();
  check(t.awake() === 1, 'by an API call on each beat');
  t.advance(SecretRegistry.TTL_MS * 48 * 7);
  check(t.registry.scrub(3, { v: PASSWORD }).v === '[hidden]' && t.registry.scrub(null, { v: PASSWORD }).v === '[hidden]',
    'a tab\'s value counts until the tab closes, a week later as on the first minute');
  t.registry.note(null, CVV);
  t.advance(SecretRegistry.TTL_MS - 1000);
  check(t.registry.scrub(null, { v: CVV }).v === '[hidden]', 'a value noted with no tab counts for 30 minutes');
  t.advance(1000);
  check(t.registry.scrub(null, { v: CVV }).v === CVV && t.timers.size === 0 && t.registry.scrub(3, { v: PASSWORD }).v === '[hidden]',
    'then it goes, and the tab\'s value stays');
  t.registry.forgetTab(3);
  check(t.registry.hasAny() === false && t.repeats.size === 0 && t.timers.size === 0, 'once nothing is held, the worker may sleep again');
  t.registry.note(3, PASSWORD);
  t.registry.note(4, OTP);
  t.registry.forgetTab(3);
  check(t.registry.scrub(null, { v: PASSWORD }).v === PASSWORD && t.registry.scrub(null, { v: OTP }).v === '[hidden]',
    'a closed tab\'s values go with it, other tabs\' stay');
  t.registry.note(5, CVV, PAGE_ORIGIN);
  t.registry.replaceTab(6, 5);
  check(t.registry.scrub(6, { v: CVV }).v === '[hidden]' && t.registry.scrub(5, { v: CVV }).v === CVV,
    'a tab Chrome replaces with another hands its values on');
  t.registry.clear();
  check(t.registry.hasAny() === false && t.repeats.size === 0, 'clear() forgets everything');

  // The worker's own instance: chrome.tabs.onRemoved forgets a closed tab,
  // chrome.tabs.onReplaced moves a replaced one's values.
  const removed = [];
  const replaced = [];
  const context = {
    chrome: { tabs: { onRemoved: { addListener: (fn) => removed.push(fn) }, onReplaced: { addListener: (fn) => replaced.push(fn) } } },
    console, setTimeout, clearTimeout, setInterval, clearInterval, Date, URL,
  };
  context.globalThis = context;
  vm.runInNewContext(REGISTRY_SOURCE, context, { filename: 'vault/secret-registry.js' });
  context.fsbSecretRegistry.note(11, PASSWORD);
  check(removed.length === 1 && replaced.length === 1 && context.fsbSecretRegistry.hasAny(), 'the worker listens for closed and replaced tabs as the file loads');
  replaced[0](12, 11);
  check(context.fsbSecretRegistry.scrub(12, { v: PASSWORD }).v === '[hidden]', 'a replaced tab\'s values move to the new tab');
  removed[0](12, {});
  check(context.fsbSecretRegistry.hasAny() === false, 'and a closed tab\'s values are forgotten');

  check(!/chrome\.storage|localStorage|indexedDB|console\.|sendMessage\(|postMessage/.test(REGISTRY_SOURCE),
    'the record lives in memory only: no storage, no log line, no message carries it');
  const readers = ['extension/background.js', 'extension/ws/mcp-bridge-client.js', 'extension/ws/mcp-tool-dispatcher.js',
    'extension/ai/agent-loop-pi.js', 'extension/ai/loop-context.js', 'extension/ai/loop-provider.js', 'extension/ai/loop-tools.js', 'extension/ai/tool-executor.js', 'extension/utils/screenshot-capture.js', 'extension/vault/vault-fill.js']
    .filter((rel) => (rel === 'extension/background.js' ? readWorkerSource() : read(rel)).includes('valuesForPage'));
  check(readers.length === 0, 'nothing outside the record reads its values (valuesForPage is for its own page calls and tests)');
}

async function checkFillsNoteSecrets() {
  console.log('\n--- every fill notes its secrets before they leave for the page ---');
  const events = [];
  let current = null;
  const fakeRegistry = {
    note(tabId, values, origin) {
      events.push({ kind: 'note', tabId, origin, values: values.filter((v) => typeof v === 'string' && v), fillsBefore: current ? current.fills.length : -1 });
    },
    clear() { events.push({ kind: 'clear' }); },
  };
  {
    const h = current = makeHarness({ secretRegistry: fakeRegistry });
    await h.setupVault();
    await h.saveLogin('https://example.com', { username: 'ann@example.com', password: PASSWORD });
    const result = plain(await h.fillLogin());
    const note = events.find((e) => e.kind === 'note');
    check(result.success === true && note && note.tabId === h.TAB && note.values.includes(PASSWORD) && !note.values.includes('ann@example.com')
        && note.fillsBefore === 0 && h.fills.length === 1, 'a vault login fill notes the password for its tab, before the fill is sent, never the username');
    check(note && note.origin === 'https://example.com', 'with the origin of the page it fills');
    await h.service.reset();
    check(events.some((e) => e.kind === 'clear'), 'resetting the vault clears the record');
  }
  {
    events.length = 0;
    const h = current = makeHarness({ secretRegistry: fakeRegistry });
    const pending = h.fillLogin();
    await idle();
    const sheet = h.openSheet();
    await sheet.ready();
    await sheet.post({ type: 'submit', username: 'ann', password: 'typed-Pw-9', save: false });
    await pending;
    const note = events.find((e) => e.kind === 'note' && e.values.includes('typed-Pw-9'));
    check(note && note.fillsBefore === 0 && h.fills.length === 1 && !note.values.includes('ann') && note.origin === 'https://example.com',
      'a login typed in FSB\'s sheet is noted, with its origin, before the fill reaches the page');
  }
  {
    events.length = 0;
    const h = current = makeHarness({ secretRegistry: fakeRegistry, local: { enableSavedPayments: true }, tabUrl: 'https://shop.test/checkout',
      paymentScanReply: () => ({ success: true, parts: [4, 4, 4, 4] }) });
    await h.setupVault();
    const saved = await h.saveCard({ nickname: 'Travel card', cardholderName: 'Ann Lee', cardNumber: CARD_NUMBER, expiryMonth: '08', expiryYear: '2031', cvv: CVV });
    const pending = h.fillCard(saved.id, { vaultProtocol: undefined });
    await idle();
    await h.approve();
    const filled = plain(await pending);
    const note = events.find((e) => e.kind === 'note');
    check(filled.success === true && note && note.values.includes(CARD_NUMBER) && note.values.includes(CVV) && !note.values.includes('Ann Lee')
        && note.fillsBefore === 0 && note.origin === 'https://shop.test', 'a card fill notes the card number and security code, with its origin, before the fill is sent');
    check(CARD_NUMBER.match(/.{4}/g).every((fragment) => note?.values.includes(fragment))
        && h.fills[0].message.params.cardNumberParts.join() === '4,4,4,4', 'a split card fill notes each fragment before sending the approved layout');
  }
  const FILL = read('extension/vault/vault-fill.js');
  const sends = [...FILL.matchAll(/tool: '(fillCredentialFields|fillPaymentFields)'/g)].map((m) => m.index);
  check(sends.length === 3 && sends.every((at) => FILL.lastIndexOf('noteSecrets(', at) > FILL.lastIndexOf('async function', at)),
    'each of vault-fill.js\'s three fill sends notes its secrets first, in the same function');
  const BACKGROUND = readWorkerSource();
  const retry = BACKGROUND.slice(BACKGROUND.indexOf('async function sendMessageWithRetry('));
  check(retry.indexOf('globalThis.fsbSecretRegistry?.noteFillMessage?.(tabId, message);') > 0
      && retry.indexOf('globalThis.fsbSecretRegistry?.noteFillMessage?.(tabId, message);') < retry.indexOf('chrome.tabs.get(tabId)'),
  'every fill message background.js delivers to a content script is noted before anything else');
  const loads = BACKGROUND.indexOf("importScripts('vault/secret-registry.js')");
  check(loads > 0 && loads < BACKGROUND.indexOf("'lib/xmldom.min.js'"), 'the worker loads the record on its own, ahead of the vault');
}

async function checkEgressPaths() {
  console.log('\n--- every way a tool result leaves FSB goes through the scrub ---');
  const { registry } = makeRegistry();
  registry.note(41, [PASSWORD, CVV]);
  const leaks = (value) => /Sup3r-Secret|"737"/.test(typeof value === 'string' ? value : JSON.stringify(value));

  // MCP: every frame on the socket. The slice is _send and _scrubSecrets and
  // ends where _scrubSecrets does, whatever methods follow it.
  const scrubMethodAt = BRIDGE.indexOf('  _scrubSecrets(value) {');
  const sendSlice = BRIDGE.slice(BRIDGE.indexOf('  _send(data) {'), BRIDGE.indexOf('\n  }\n', scrubMethodAt) + '\n  }\n'.length);
  const frames = [];
  const bridgeContext = { WebSocket: { OPEN: 1 }, JSON, globalThis: null, fsbSecretRegistry: registry };
  bridgeContext.globalThis = bridgeContext;
  const fakeBridge = vm.runInNewContext(`({${sendSlice.replace(/\n  }\n\n  \/\/ Every secret/, '\n  },\n\n  // Every secret')}})`, bridgeContext);
  fakeBridge._ws = { readyState: 1, send: (text) => frames.push(text) };
  fakeBridge._send({ id: 'm1', type: 'mcp:result', payload: { success: true, text: PASSWORD, value: CVV } });
  fakeBridge._send({ id: 'm2', type: 'mcp:error', payload: { success: false, error: 'boom ' + PASSWORD } });
  fakeBridge._send({ id: 'm3', type: 'mcp:result', payload: { success: true, result: JSON.stringify({ cvc: CVV, qty: '1' }), tool: 'execute_js' } });
  check(frames.length === 3 && !leaks(frames[0]) && !leaks(frames[1]) && frames[0].includes('[hidden]'),
    'MCP: every frame the bridge sends (results, errors, progress) is scrubbed with every live value');
  check(JSON.parse(frames[2]).payload.result === '{"cvc":"[hidden]","qty":"1"}' && JSON.parse(frames[0]).id === 'm1' && JSON.parse(frames[0]).type === 'mcp:result',
    'MCP: an execute_js result\'s JSON holds no short value in its own quotes, and the frame keeps its id and type');
  check(sendSlice.includes("if (registry && typeof registry.scrubFrame === 'function') return registry.scrubFrame(value);"),
    'MCP: the frame is scrubbed as a frame (scrubFrame), its own fields left alone');

  const action = BRIDGE.slice(BRIDGE.indexOf('  async _handleExecuteAction(payload) {'));
  const scrubAt = action.indexOf('actionResult = scrubbed(actionResult);');
  check(scrubAt > 0 && scrubAt < action.indexOf('this._recordMcpSessionAction(payload, actionResult, tabId, recordTarget);'),
    'MCP: an action\'s result (its change report included) is scrubbed before it is recorded or returned');
  check(action.includes('const scrubbed = (value) => (globalThis.fsbSecretRegistry ? globalThis.fsbSecretRegistry.scrub(null, value) : value);')
      && action.indexOf('const scrubbed = (value)') < action.indexOf('const toolDef =')
      && (action.slice(0, action.indexOf('const resolved = await')).match(/const dispatched = scrubbed\(await dispatchWithoutResolvedTab/g) || []).length === 1
      && (action.match(/const dispatched = scrubbed\(await dispatchWithoutResolvedTab/g) || []).length === 2,
  'MCP: so are open_tab, switch_tab and navigate\'s first tab');

  // MCP: both route families in the dispatcher.
  const saved = { fsbSecretRegistry: global.fsbSecretRegistry, automationLogger: global.automationLogger, resolveAgentTabOrError: global.resolveAgentTabOrError, chrome: global.chrome };
  global.fsbSecretRegistry = registry;
  global.automationLogger = { getRecentLogs: () => [{ level: 'info', message: 'typed ' + PASSWORD, data: { value: CVV } }] };
  global.resolveAgentTabOrError = async () => ({ tabId: 41, ownershipToken: null, skipGate: true });
  global.chrome = { tabs: { async get(id) { return { id, url: 'https://example.com/login' }; }, async query() { return []; } },
    storage: { local: { get(_key, callback) { callback({}); } }, onChanged: { addListener() {} } } };
  const dispatcher = require('../extension/ws/mcp-tool-dispatcher.js');
  const client = {
    async _handleGetTabs() { return { success: true, tabs: [{ id: 41, title: 'Signed in as ' + PASSWORD }] }; },
    async _handleGetDOM() { return { success: true, elements: [{ value: PASSWORD }, { value: CVV }] }; },
    async _getActiveTab() { return { id: 41, url: 'https://example.com/login' }; },
  };
  const tabsOut = await dispatcher.dispatchMcpMessageRoute({ type: 'mcp:get-tabs', payload: {}, client });
  const domOut = await dispatcher.dispatchMcpMessageRoute({ type: 'mcp:get-dom', payload: { agentId: 'a1' }, client });
  const aliasOut = await dispatcher.dispatchMcpToolRoute({ tool: 'get_dom_snapshot', params: {}, client, payload: {} });
  const logsOut = await dispatcher.dispatchMcpMessageRoute({ type: 'mcp:get-logs', payload: {}, client });
  check(tabsOut.success === true && !leaks(tabsOut) && domOut.success === true && !leaks(domOut),
    'MCP: a message route\'s helper result is scrubbed (get-tabs, get-dom)');
  check(aliasOut && !leaks(aliasOut) && logsOut.success === true && !leaks(logsOut) && JSON.stringify(logsOut).includes('[hidden]'),
    'MCP: so are tool routes and handler routes (get_dom_snapshot, get_logs)');
  Object.assign(global, saved);
  if (saved.fsbSecretRegistry === undefined) delete global.fsbSecretRegistry;

  // Autopilot: each tool result as the executor returns it, again as it
  // joins the conversation, and the request as it leaves.
  {
    const savedExec = { fsbSecretRegistry: global.fsbSecretRegistry, chrome: global.chrome };
    global.fsbSecretRegistry = registry;
    global.chrome = { tabs: { async sendMessage() { return { success: true, text: PASSWORD, value: CVV }; } } };
    const { executeTool } = require('../extension/ai/tool-executor.js');
    const fromExecutor = await executeTool('get_text', { selector: '#pw' }, 41, {});
    const otherTab = await executeTool('get_text', { selector: '#pw' }, 7, {});
    global.chrome = savedExec.chrome;
    if (savedExec.fsbSecretRegistry === undefined) delete global.fsbSecretRegistry; else global.fsbSecretRegistry = savedExec.fsbSecretRegistry;
    check(fromExecutor.result.text === '[hidden]' && fromExecutor.result.value === '[hidden]' && !leaks(fromExecutor),
      'autopilot: the executor scrubs what a tool returns before any caller holds it');
    check(otherTab.result.text === '[hidden]' && otherTab.result.value === CVV,
      'with the tool\'s tab deciding which short values count');
    // execute_js: arrays and plain objects come back as JSON, as MCP's do,
    // so a short value stands in its own quotes for the scrub.
    global.fsbSecretRegistry = registry;
    global.chrome = { scripting: { async executeScript(request) { return [{ result: request.func(...request.args) }]; } } };
    // The executor runs page scripts through fsbRunGuardedPageScript, which
    // patches DOM prototypes while the script runs. Node has no DOM, so the
    // fake page lends it empty classes, which the guard leaves alone.
    const domStubs = ['Element', 'Document', 'NamedNodeMap', 'HTMLElement', 'HTMLFormElement', 'HTMLButtonElement', 'HTMLInputElement',
      'HTMLSelectElement', 'HTMLTextAreaElement', 'HTMLFieldSetElement', 'HTMLOptGroupElement', 'HTMLOptionElement']
      .filter((name) => !(name in global));
    for (const name of domStubs) global[name] = class {};
    const listed = await executeTool('execute_js', { code: `['Ann Lee', '${PASSWORD}', '08/31', '${CVV}', '1']` }, 41, {});
    const keyed = await executeTool('execute_js', { code: `({ cvc: '${CVV}', qty: '1' })` }, 41, {});
    const asNumber = await executeTool('execute_js', { code: `({ cvc: ${CVV} })` }, 41, {});
    const other = await executeTool('execute_js', { code: 'new Map([[1, 2]])' }, 41, {});
    const plainText = await executeTool('execute_js', { code: `'${CVV}'` }, 41, {});
    for (const name of domStubs) delete global[name];
    global.chrome = savedExec.chrome;
    if (savedExec.fsbSecretRegistry === undefined) delete global.fsbSecretRegistry; else global.fsbSecretRegistry = savedExec.fsbSecretRegistry;
    check(listed.result.result === '["Ann Lee","[hidden]","08/31","[hidden]","1"]' && keyed.result.result === '{"cvc":"[hidden]","qty":"1"}'
        && asNumber.result.result === '{"cvc":"[hidden]"}',
    'autopilot: execute_js returns an array or object as JSON, and its filled values, short ones included, read as [hidden]');
    check(other.result.result === '[object Map]' && plainText.result.result === '[hidden]', 'any other result is its String(), as before');
    const EXECUTOR = read('extension/ai/tool-executor.js');
    check((EXECUTOR.match(/return autopilotScrubbedResult\(tabId, await execute(Content|Cdp|Background)Tool\(/g) || []).length === 3
        && EXECUTOR.includes('return autopilotScrubbedResult(tabId, await executeCapabilityToolForAutopilot('),
    'every route out of the executor goes through it (content, CDP, background, capabilities)');
  }
  // The autopilot loop: its tool layer scrubs each result, and its model call
  // scrubs the request.
  // The two lines pinned here changed when the browser's own boxes got lines of
  // their own in a result (boxLine and boxWaits, which scrub what they quote).
  const LOOP = read('extension/ai/loop-tools.js');
  const pushAt = LOOP.indexOf('    raw = scrub(tabId, raw);');
  check(pushAt > 0 && LOOP.indexOf('let outcome = classify(call.name, raw, facts);') > pushAt
      && LOOP.indexOf('lines.push(detail(call.name, raw, outcome, facts));') > pushAt
      && LOOP.includes("return secrets && typeof secrets.scrub === 'function' ? secrets.scrub(typeof tabId === 'number' ? tabId : null, value) : value;"),
  'autopilot: a tool result is scrubbed for its tab before it joins the conversation');
  const loopProbe = require('child_process').spawnSync(process.execPath, ['-e', `
    const H = require('./tests/fixtures/loop-harness.js');
    require('./extension/vault/secret-registry.js');
    globalThis.fsbSecretRegistry.note(41, ${JSON.stringify(PASSWORD)});
    (async () => {
      await H.loadPi();
      const world = H.createWorld({ loader: 'worker', provider: 'openai', model: 'm', globals: { fsbSecretRegistry: globalThis.fsbSecretRegistry } });
      world.addTab();
      world.model.push(H.turn('', [H.call('complete_task', { summary: 'ok' })]));
      world.startPi({ task: 'page says ${PASSWORD}' });
      await world.run();
      console.log(JSON.stringify(world.model.normalized()[0].turns) + (JSON.stringify(world.model.bodies()).includes(${JSON.stringify(PASSWORD)}) ? ' LEAK' : ''));
      process.exit(0);
    })().catch((e) => { console.log('ERR ' + e.stack); process.exit(0); });
  `], { cwd: path.join(__dirname, '..'), encoding: 'utf8', timeout: 20000 });
  const sentBody = String(loopProbe.stdout || '').trim().split('\n').pop();
  check(/page says \[hidden\]/.test(sentBody) && !sentBody.includes(PASSWORD) && !sentBody.endsWith('LEAK'), 'autopilot: what reaches the provider holds no filled value, with the real record');

  // Stored copies: the session recorder, the logger, the diagnostics ring.
  global.fsbSecretRegistry = registry;
  const recorder = require('../extension/utils/mcp-session-recorder.js');
  const recorded = recorder.cloneResultForReplay({ success: true, text: PASSWORD }, {});
  const recordedParams = recorder.cloneParamsForReplay({ selector: '#pw', text: PASSWORD });
  check(!leaks(recorded) && !leaks(recordedParams), 'session replay records keep no filled value (results and arguments)');
  const diagnostics = require('../extension/utils/diagnostics-ring-buffer.js');
  diagnostics._resetRing();
  await diagnostics.appendDiagnosticEntry({ level: 'warn', message: 'saw ' + PASSWORD, redactedContext: { value: PASSWORD } });
  const ring = await diagnostics.getDiagnosticEntries({});
  check(Array.isArray(ring.entries) && ring.entries.length === 1 && !leaks(ring), 'diagnostic entries keep no filled value');
  delete global.fsbSecretRegistry;
  const LOGGER = read('extension/utils/automation-logger.js');
  const loggerContext = { console: { log() {}, warn() {}, error() {} }, setTimeout: () => 0, clearTimeout() {}, Date, JSON, Map, Set, Promise, Object, Array, String, Number,
    chrome: { runtime: { id: 'x' }, storage: { local: { get: async () => ({}), set: async () => {} } } } };
  loggerContext.globalThis = loggerContext;
  loggerContext.fsbSecretRegistry = registry;
  vm.runInNewContext(LOGGER, loggerContext, { filename: 'utils/automation-logger.js' });
  const logger = loggerContext.automationLogger;
  logger.info('typed ' + PASSWORD, { value: CVV, nested: { text: PASSWORD } });
  logger.logActionRecord({ tool: 'type', timestamp: Date.now(), success: true, elementFound: true, sessionId: 's1', params: { text: PASSWORD } });
  check(!leaks(logger.logs) && !leaks(logger.actionRecords),
    'the automation log and its action records keep no filled value (get_logs reads these)');
}

// ---- 2. screenshots ----------------------------------------------------------------

// A small page for secretFieldsInPage (vault/secret-registry.js): elements
// with inline styles and a style attribute that can be there or not, open
// and closed shadow roots, frames, and, when asked for (watch), a
// MutationObserver and input listeners the test drives by hand.
function makePage(options) {
  const timers = [];
  const closedRoots = new WeakMap();
  const observers = [];
  class Style {
    constructor(value, priority) { this.props = {}; if (value) this.props['-webkit-text-security'] = { value, priority: priority || '' }; this.frozen = false; this.owner = null; }
    get length() { return Object.keys(this.props).length; }
    getPropertyValue(name) { return this.props[name] ? this.props[name].value : ''; }
    getPropertyPriority(name) { return this.props[name] ? this.props[name].priority : ''; }
    // As in Chrome, a change through the style object reaches the style
    // attribute only when the attribute is next read (dirty until then).
    setProperty(name, value, priority) {
      if (this.frozen) throw new Error('frozen');
      this.props[name] = { value, priority: priority || '' };
      this.dirty = true;
    }
    removeProperty(name) { delete this.props[name]; this.dirty = true; }
  }
  const withStyle = (element, style, present) => {
    element.style = style;
    style.owner = element;
    element.styleAttribute = present;
    return element;
  };
  const node = (tag, attrs, children) => {
    const element = Object.assign({
      tagName: tag.toUpperCase(),
      nodeType: 1,
      children: children || [],
      shadowRoot: null,
      syncStyle() { if (this.style && this.style.dirty) { this.styleAttribute = true; this.style.dirty = false; } },
      hasAttribute(name) { if (name === 'style') { this.syncStyle(); return this.styleAttribute === true; } return Object.prototype.hasOwnProperty.call(this, name); },
      getAttribute(name) { if (name === 'style') { this.syncStyle(); return this.styleAttribute ? Object.keys(this.style.props).map((key) => key + ': ' + this.style.props[key].value).join('; ') : null; } return Object.prototype.hasOwnProperty.call(this, name) ? String(this[name]) : null; },
      // Chrome's removeAttribute('style') on an element whose attribute was
      // never written empties the inline style but leaves it dirty, so the
      // next read writes style="" back.
      removeAttribute(name) {
        if (name !== 'style') return;
        this.style.props = {};
        if (this.styleAttribute) { this.styleAttribute = false; this.style.dirty = false; }
      },
      querySelectorAll() {
        const out = [];
        const walk = (list) => list.forEach((child) => { out.push(child); walk(child.children || []); });
        walk(this.children);
        return out;
      },
    }, attrs || {});
    return withStyle(element, new Style(), !!(attrs && attrs.styleAttribute));
  };
  const field = (value, attrs, inline) => {
    const element = node((attrs && attrs.tag) || 'input', Object.assign({ value }, attrs || {}));
    if (inline) withStyle(element, new Style(inline.value, inline.priority), true);
    return element;
  };
  const listeners = [];
  const rootOf = (children) => ({
    children,
    querySelectorAll(selector) {
      const out = [];
      const walk = (list) => list.forEach((child) => { out.push(child); walk(child.children || []); });
      walk(this.children);
      return selector === '*' ? out : out.filter((element) => element.tagName === 'INPUT' || element.tagName === 'TEXTAREA');
    },
    querySelector(selector) { return this.querySelectorAll('*').find((element) => '#' + element.id === selector) || null; },
    addEventListener(type, fn, capture) { listeners.push({ type, fn, capture }); },
    removeEventListener(type, fn) { const at = listeners.findIndex((entry) => entry.type === type && entry.fn === fn); if (at >= 0) listeners.splice(at, 1); },
  });
  const context = {
    setTimeout: (fn, ms) => { timers.push({ fn, ms }); return timers.length; },
    clearTimeout: (id) => { if (timers[id - 1]) timers[id - 1].cleared = true; },
    chrome: { dom: { openOrClosedShadowRoot: (element) => closedRoots.get(element) || element.shadowRoot || null } },
    location: { origin: PAGE_ORIGIN },
  };
  if (options && options.watch) {
    context.MutationObserver = class {
      constructor(callback) { this.callback = callback; this.targets = []; this.disconnected = false; observers.push(this); }
      observe(target, init) { this.targets.push({ target, init }); }
      disconnect() { this.disconnected = true; }
    };
  }
  context.globalThis = context;
  // What the page did, as records its observers get before it draws again.
  const mutate = (records) => observers.filter((observer) => !observer.disconnected).forEach((observer) => observer.callback(records));
  const input = (target) => listeners.filter((entry) => entry.type === 'input').forEach((entry) => entry.fn({ target, composedPath: () => [target] }));
  return { context, timers, field, node, rootOf, closedRoots, Style, observers, listeners, mutate, input };
}

function runInPage(page, ...args) {
  return vm.runInNewContext(`(${SecretRegistry.secretFieldsInPage.toString()})(...args)`, Object.assign(page.context, { args }));
}

async function checkCaptureMasking() {
  console.log('\n--- screenshots: fields holding a filled value are dots for the capture only ---');
  const page = makePage();
  const values = [PASSWORD, CARD_NUMBER, CVV, 'admin'];
  const swapped = page.field(PASSWORD, { id: 'pw', type: 'text' });
  const edited = page.field(PASSWORD + 'X', { id: 'pw2', type: 'text' });
  const card = page.field('4111 1111 1111 1111', { id: 'ccnum' });
  const cvv = page.field(CVV, { id: 'cvc' });
  const quantity = page.field('1737', { id: 'qty' });
  const notes = page.field('hello', { id: 'notes', tag: 'textarea' });
  const user = page.field('admin', { id: 'user' });
  const pageDots = page.field(PASSWORD, { id: 'confirm' }, { value: 'disc' });
  const pageCircle = page.field(CVV, { id: 'pin' }, { value: 'circle', priority: 'important' });
  const openHost = page.node('div', {}, []);
  const openField = page.field(PASSWORD, { id: 'open' });
  openHost.shadowRoot = page.rootOf([openField]);
  const closedHost = page.node('div', {}, []);
  const closedField = page.field(CARD_NUMBER, { id: 'closed' });
  page.closedRoots.set(closedHost, page.rootOf([closedField]));
  const frameField = page.field(PASSWORD, { id: 'inframe' });
  const frame = page.node('iframe', { contentDocument: page.rootOf([frameField]) });
  const foreign = page.node('iframe', {});
  Object.defineProperty(foreign, 'contentDocument', { get() { throw new Error('cross-origin'); } });
  const frozen = page.field(PASSWORD, { id: 'frozen' });
  frozen.style.frozen = true;
  page.context.document = page.rootOf([swapped, edited, card, cvv, quantity, notes, user, pageDots, pageCircle, openHost, closedHost, frame, foreign, frozen]);
  const dots = (element) => element.style.getPropertyValue('-webkit-text-security') === 'disc' && element.style.getPropertyPriority('-webkit-text-security') === 'important';

  const count = runInPage(page, 'mask', 'tok-1', values, null);
  check(dots(swapped) && dots(edited) && dots(card) && dots(cvv) && dots(user),
    'a field holding a filled value is drawn as dots, whatever node it is now (a swapped-in text field, an edited copy, a spaced card number, a short code as a whole value)');
  check(!dots(quantity) && !dots(notes), 'other fields are left alone, a quantity holding the code\'s digits included');
  check(dots(openField) && dots(closedField) && dots(frameField), 'in open and closed shadow roots and same-origin frames too; a cross-origin frame is no error');
  check(dots(pageDots) && dots(pageCircle), 'fields the page already draws as dots get FSB\'s for the capture as well');
  check(count === 11 && page.timers.length === 1 && page.timers[0].ms === 15000, 'and the dots come off on their own after 15 s, should the capture never ask');
  const late = page.field(CVV, { id: 'late' });
  page.context.document.children.push(late);
  runInPage(page, 'mask', 'tok-1', values, null);
  check(dots(late) && page.timers.length === 1, 'a second pass before the capture picks up a field the page put in meanwhile');
  pageCircle.style.setProperty('-webkit-text-security', 'none', '');
  const restored = runInPage(page, 'unmask', 'tok-1', null, null);
  check(!dots(swapped) && swapped.style.getPropertyValue('-webkit-text-security') === '' && !dots(user) && !dots(card) && !dots(late),
    'after the capture every field is put back: nothing on the page stays dotted (admin/admin keeps a readable username)');
  check(pageDots.style.getPropertyValue('-webkit-text-security') === 'disc' && pageDots.style.getPropertyPriority('-webkit-text-security') === '',
    'a page\'s own inline dots come back exactly, value and priority');
  check(pageCircle.style.getPropertyValue('-webkit-text-security') === 'none' && restored === 10,
    'a style the page set during the capture is the page\'s and stays');
  check(runInPage(page, 'unmask', 'tok-1', null, null) === 0 && page.timers[0].cleared === true, 'putting back twice does nothing, and the fallback timer is cleared');
  check(runInPage(page, 'mask', 'tok-2', [], null) === 0 && !dots(swapped), 'with no values, nothing is drawn');
  check(swapped.hasAttribute('style') === false && card.hasAttribute('style') === false && pageDots.hasAttribute('style') === true,
    'a field that had no style attribute has none afterwards (no empty style="" left); one that had it keeps it');
  {
    const styled = makePage();
    const withAttr = styled.field(PASSWORD, { id: 'a', styleAttribute: true });
    const other = styled.field(PASSWORD, { id: 'b' });
    other.style.props.color = { value: 'red', priority: '' };
    styled.context.document = styled.rootOf([withAttr, other]);
    runInPage(styled, 'mask', 't', values, null);
    runInPage(styled, 'unmask', 't', null, null);
    check(withAttr.hasAttribute('style') === true && other.hasAttribute('style') === true && other.style.getPropertyValue('color') === 'red',
      'an empty style attribute the page had stays, and so does a style the page set on a field that had none');
  }

  console.log('\n--- screenshots: a page that swaps fields while the picture is taken ---');
  {
    const live = makePage({ watch: true });
    const pw = live.field(PASSWORD, { id: 'pw', type: 'password' });
    const shadowHost = live.node('div', {}, []);
    const shadowRoot = live.rootOf([]);
    shadowHost.shadowRoot = shadowRoot;
    live.context.document = live.rootOf([pw, shadowHost]);
    runInPage(live, 'mask', 'w', values, null);
    const observer = live.observers[0];
    check(observer && observer.targets.some((entry) => entry.target === live.context.document && entry.init.subtree && entry.init.childList && entry.init.attributes)
        && observer.targets.some((entry) => entry.target === shadowRoot) && live.listeners.some((entry) => entry.type === 'input' && entry.capture === true),
    'while a capture is under way the page call watches the document and each shadow root, and listens for input');
    // The page re-renders: the field is replaced by a fresh one without the dots.
    const fresh = live.field(PASSWORD, { id: 'pw', type: 'text' });
    live.context.document.children[0] = fresh;
    live.mutate([{ type: 'childList', addedNodes: [fresh] }]);
    check(dots(fresh), 'a field the page puts in holding the value is dotted as it appears, before the page draws again');
    const empty = live.field('', { id: 'cvc2' });
    const plain = live.field('Ann Lee', { id: 'name2' });
    const wrapper = live.node('div', {}, [empty, plain]);
    live.context.document.children.push(wrapper);
    live.mutate([{ type: 'childList', addedNodes: [wrapper] }]);
    check(dots(empty) && !dots(plain), 'an added field still empty is dotted too (the page may fill it next), one holding other text is not');
    const copy = live.field('', { id: 'clone' });
    copy.style.setProperty('-webkit-text-security', 'disc', 'important');
    live.context.document.children.push(copy);
    live.mutate([{ type: 'childList', addedNodes: [copy] }]);
    fresh.style.removeProperty('-webkit-text-security');
    live.mutate([{ type: 'attributes', target: fresh, attributeName: 'style' }]);
    check(dots(fresh), 'dots the page takes off during the capture go back on');
    const typedInto = live.field('', { id: 'notes' });
    live.context.document.children.push(typedInto);
    typedInto.value = CVV;
    live.input(typedInto);
    check(dots(typedInto), 'a field typed into during the capture is dotted once it holds the value');
    const inShadow = live.field(PASSWORD, { id: 'deep' });
    const host = live.node('div', {}, []);
    host.shadowRoot = live.rootOf([inShadow]);
    live.context.document.children.push(host);
    live.mutate([{ type: 'childList', addedNodes: [host] }]);
    check(dots(inShadow) && observer.targets.some((entry) => entry.target === host.shadowRoot), 'a field in a shadow root the page adds is dotted, and the root watched');
    // The page sets the value of a field it had all along, without a mutation.
    const quiet = live.field('', { id: 'quiet' });
    live.context.document.children.push(quiet);
    quiet.value = PASSWORD;
    check(runInPage(live, 'verify', 'w', values, null) === 1 && dots(quiet), 'checked after the picture, a field holding the value without dots is counted, and dotted');
    check(runInPage(live, 'verify', 'w', values, null) === 0, 'checked again, nothing slipped');
    runInPage(live, 'unmask', 'w', null, null);
    check(observer.disconnected === true && live.listeners.length === 0, 'the watch ends when the fields are put back');
    check(!dots(fresh) && !dots(empty) && !dots(copy) && !dots(typedInto) && !dots(inShadow) && !dots(quiet) && copy.hasAttribute('style') === false,
      'and every field it dotted is put back, a copy the page made of a dotted field included');
    check(runInPage(live, 'verify', 'gone', values, null) === 4 && !dots(fresh),
      'with no capture under way (the page navigated, or the dots timed out), a check counts what shows without drawing anything');
  }

  // The capture engine asks the record for the tab, in the top frame only.
  const engine = require('../extension/utils/screenshot-capture.js');
  const png = Buffer.alloc(24);
  Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]).copy(png, 0);
  png.writeUInt32BE(800, 16);
  png.writeUInt32BE(600, 20);
  // What chrome.scripting.executeScript rejects with on a browser error page.
  const ERROR_PAGE = 'Frame with ID 0 is showing error page';
  const capture = async (secrets, extra) => {
    const calls = [];
    const options = Object.assign({
      skipLease: true,
      secrets,
      debugger: {
        async attach() {}, async detach() {},
        async sendCommand(_target, method) {
          calls.push(method);
          if (extra && extra.failMethod === method) throw new Error('failed ' + method);
          if (method === 'Page.getLayoutMetrics') {
            const viewport = { pageX: 0, pageY: 0, clientWidth: 800, clientHeight: 600 };
            return { cssVisualViewport: viewport, cssLayoutViewport: viewport, cssContentSize: { width: 800, height: 600 } };
          }
          if (method === 'Runtime.evaluate') return { result: { value: 1 } };
          if (method === 'Page.captureScreenshot') return { data: png.toString('base64') };
          return {};
        },
      },
      scripting: {
        async executeScript(request) {
          calls.push({ name: request.func.name, args: request.args, target: request.target, world: request.world });
          // extra.refuse(name, nth) picks the scripts the page will not run,
          // in the words Chrome has for its error pages; nth counts the
          // calls of that name.
          if (extra && extra.refuse) {
            const nth = calls.filter((call) => call && call.name === request.func.name).length;
            if (extra.refuse(request.func.name, nth)) throw new Error(ERROR_PAGE);
          }
          if (extra && extra.answers && request.func.name === 'secretFieldsInPage' && request.args[0] in extra.answers) return extra.answers[request.args[0]];
          if (extra && extra.maskError && request.func.name === 'secretFieldsInPage' && request.args[0] === 'mask') throw new Error(extra.maskError);
          if (request.func.name === 'secretFieldsInPage' && request.args[0] === 'verify') {
            if (extra && extra.verifyError) throw new Error(extra.verifyError);
            return [{ result: extra && extra.slipped ? extra.slipped.shift() || 0 : 0 }];
          }
          return [{ result: 1 }];
        },
      },
      tabs: { get: async () => ({ id: 7, url: 'https://example.com/checkout' }) },
      crypto: { randomUUID: () => '00000000-0000-4000-8000-000000000001', subtle: { digest: async () => new Uint8Array(32).buffer } },
    }, (extra && extra.options) || {});
    const result = await engine.capture({}, 7, options);
    return { result, calls };
  };
  const masked = makeRegistry().registry;
  masked.note(7, [PASSWORD, CVV]);
  const run = await capture(masked);
  const pageCalls = run.calls.filter((call) => call && call.name === 'secretFieldsInPage');
  const masks = pageCalls.filter((call) => call.args[0] === 'mask');
  const unmasks = pageCalls.filter((call) => call.args[0] === 'unmask');
  const shotAt = run.calls.indexOf('Page.captureScreenshot');
  const verifies = pageCalls.filter((call) => call.args[0] === 'verify');
  check(run.result.success === true && masks.length === 2 && unmasks.length === 1, 'a capture draws the dots twice and puts them back once');
  check(verifies.length === 1 && run.calls.indexOf(verifies[0]) > shotAt && run.calls.indexOf(verifies[0]) < run.calls.indexOf(unmasks[0])
      && verifies[0].args[1] === masks[0].args[1], 'and checks the page right after the picture, before putting the fields back');
  check(masks.every((call) => call.target.tabId === 7 && JSON.stringify(call.target.frameIds) === '[0]' && call.target.allFrames !== true && call.world === 'ISOLATED')
      && masks[0].args[1] === masks[1].args[1] && unmasks[0].args[1] === masks[0].args[1],
  'in the tab\'s top frame only, in the content scripts\' world, under one token');
  check(run.calls.indexOf(masks[0]) < run.calls.findIndex((call) => call && call.name === 'settleScript')
      && run.calls.indexOf(masks[1]) < run.calls.indexOf('Page.getLayoutMetrics') && run.calls.indexOf(unmasks[0]) > shotAt,
  'once before the page settles, once just before the picture, and the dots come off after it');
  check(masks[0].args[2].includes(PASSWORD) && masks[0].args[2].includes(CVV) && !JSON.stringify(run.result).includes(PASSWORD),
    'the values go to the page for this call only, and none comes back in the result');
  const failedShot = await capture(masked, { failMethod: 'Page.captureScreenshot' });
  check(failedShot.result.success === false && failedShot.calls.some((call) => call && call.name === 'secretFieldsInPage' && call.args[0] === 'unmask'),
    'a capture that fails still puts the fields back');
  const empty = await capture(makeRegistry().registry);
  check(empty.result.success === true && !empty.calls.some((call) => call && call.name === 'secretFieldsInPage'),
    'with nothing filled on the tab, the page is not touched');
  const unreachable = await capture(masked, { maskError: 'Frame with ID 0 was removed.' });
  check(unreachable.result.success === false && unreachable.result.code === 'SCREENSHOT_CAPTURE_FAILED' && !unreachable.calls.includes('Page.captureScreenshot'),
    'a page FSB cannot reach to draw the dots gets no screenshot');
  check(unreachable.result.retryable === true && /could not hide the values it filled on this page/.test(unreachable.result.error),
    'and since the page ran the capture\'s other scripts, that may pass: the answer is retryable');
  const retaken = await capture(masked, { slipped: [2, 0] });
  const retakenShots = retaken.calls.filter((call) => call === 'Page.captureScreenshot').length;
  const retakenMasks = retaken.calls.filter((call) => call && call.name === 'secretFieldsInPage' && call.args[0] === 'mask').length;
  check(retaken.result.success === true && retakenShots === 2 && retakenMasks === 3,
    'when a field slipped through, the fields are dotted again and the picture taken again');
  const refused = await capture(masked, { slipped: [1, 1, 1, 1] });
  check(refused.result.success === false && refused.result.code === 'SCREENSHOT_CAPTURE_FAILED' && refused.result.retryable === true && !refused.result.image_data
      && refused.calls.filter((call) => call === 'Page.captureScreenshot').length === 3
      && refused.calls.some((call) => call && call.name === 'secretFieldsInPage' && call.args[0] === 'unmask'),
  'a page that keeps it up gets no screenshot after three pictures, and its fields are still put back');
  const unchecked = await capture(masked, { verifyError: 'Frame with ID 0 was removed.' });
  check(unchecked.result.success === false && unchecked.result.code === 'SCREENSHOT_CAPTURE_FAILED' && !unchecked.result.image_data,
    'a page that cannot be checked after the picture gets no screenshot either');
  // An answer that is no count: Safari's for a script it did not run (the
  // reason beside an empty result), an empty one, and none at all.
  for (const [label, answer] of [
    ['a reason', [{ result: null, frameId: 0, error: 'Failed to execute script. Extension does not have access to this frame.' }]],
    ['an empty result', [{ result: null }]],
    ['no result', []],
  ]) {
    const undotted = await capture(masked, { answers: { mask: answer } });
    check(undotted.result.success === false && undotted.result.retryable === true && !undotted.result.image_data && !undotted.calls.includes('Page.captureScreenshot'),
      'the dots script answered with ' + label + ': it did not finish, so no picture is taken');
    const undone = await capture(masked, { answers: { verify: answer } });
    check(undone.result.success === false && undone.result.retryable === true && !undone.result.image_data,
      'the check after the picture answered with ' + label + ': the picture is not returned');
  }
  const restricted = await capture(masked, { maskError: 'Cannot access a chrome:// URL' });
  check(restricted.result.success === true, 'a page Chrome keeps scripts off (where FSB filled nothing) is captured as before');

  console.log('\n--- screenshots: a page that refuses FSB\'s scripts still keeps a filled value out of the picture ---');
  const namesOf = (run) => run.calls.map((call) => (typeof call === 'string' ? call : (call.name === 'secretFieldsInPage' ? 'mask:' + call.args[0] : call.name)));
  const warned = (run) => ((run.result.metadata || {}).warnings || []).map((warning) => warning.code);
  // The overlay script alone is refused (both tries, the first, the second):
  // the dots are drawn all the same, twice before the picture, and the page
  // is checked after it.
  for (const [label, refuse, overlaysShow] of [
    ['on both tries', (name) => name === 'overlayInstallScript', true],
    ['on the first try', (name, nth) => name === 'overlayInstallScript' && nth === 1, false],
    ['on the second try', (name, nth) => name === 'overlayInstallScript' && nth === 2, true],
  ]) {
    const run = await capture(masked, { refuse });
    const names = namesOf(run);
    const shot = names.indexOf('Page.captureScreenshot');
    const masksBefore = names.slice(0, shot).filter((name) => name === 'mask:mask').length;
    check(run.result.success === true && shot > 0 && masksBefore === 2
        && names.indexOf('mask:mask') < names.indexOf('settleScript')
        && names.lastIndexOf('mask:mask') > names.lastIndexOf('overlayInstallScript') && names.lastIndexOf('mask:mask') < names.indexOf('Page.getLayoutMetrics')
        && names.indexOf('mask:verify') > shot && names.indexOf('mask:unmask') > names.indexOf('mask:verify'),
    'the overlay script refused ' + label + ': the dots are still drawn before the settle wait and again just before the picture, checked after it, then put back');
    check(warned(run).includes('SCREENSHOT_OVERLAYS_NOT_HIDDEN') === overlaysShow,
      'the overlay script refused ' + label + ': ' + (overlaysShow ? 'the result says the overlays may show' : 'the overlays were hidden for the picture, so no warning'));
  }
  // The browser's error page for the site FSB filled the value on: every
  // script is refused there, the one that draws the dots among them.
  const errorPage = await capture(masked, { refuse: () => true });
  check(errorPage.result.success === false && errorPage.result.code === 'SCREENSHOT_CAPTURE_FAILED' && !errorPage.result.image_data
      && !errorPage.calls.includes('Page.captureScreenshot') && !errorPage.calls.includes('Page.getLayoutMetrics'),
  'a page that runs no script, on a site FSB filled a value on, gets no screenshot');
  check(errorPage.result.retryable === false && /^This page runs no script, so FSB cannot hide the values it filled on this site/.test(errorPage.result.error)
      && errorPage.result.error.endsWith('Reason: ' + ERROR_PAGE),
  'and the answer says the page runs no script and is not retryable: a second try would find the same page');
  // Any other refusal passes, however the overlay script was refused: Chrome
  // says "was removed" to every script while the tab changes page.
  const once = await capture(masked, { refuse: (name) => name === 'overlayInstallScript', maskError: 'Frame with ID 0 was removed.' });
  check(once.result.success === false && once.result.retryable === true && !once.calls.includes('Page.captureScreenshot')
      && /could not hide the values it filled on this page/.test(once.result.error),
  'a dots script refused because the tab changes page stays a retryable failure');
  const mended = await capture(masked, { refuse: (name, nth) => name === 'overlayInstallScript' ? nth === 1 : name === 'secretFieldsInPage' && nth === 2 });
  check(mended.result.success === false && mended.result.retryable === false,
    'and one refused by an error page is final, also when the overlay script ran just before the tab came to it');
  check(!/maskFilledSecrets|allFrames: true, func: secret/.test(read('extension/utils/screenshot-capture.js')),
    'the capture no longer asks the content script to redraw dots it drew at fill time');
}

// A page with text for secretFieldsInPage: elements with text and element
// children, textContent, parent links, shadow roots, a document with a body
// and a TreeWalker over text nodes, and (watch) a MutationObserver the test
// drives by hand. Styles and the style attribute behave as makePage's.
function makeDomPage(options) {
  const base = makePage(options);
  const { Style } = base;
  let doc = null;
  class Text {
    constructor(data) { this.nodeType = 3; this.data = data; this.parentNode = null; }
    get textContent() { return this.data; }
    get ownerDocument() { return doc; }
  }
  class Node {
    constructor(tag, attrs) {
      this.tagName = tag ? tag.toUpperCase() : undefined;
      this.nodeType = 1;
      this.childNodes = [];
      this.parentNode = null;
      this.shadowRoot = null;
      this.style = new Style();
      this.styleAttribute = false;
      const extra = Object.assign({}, attrs || {});
      if (extra.inline) {
        this.style = new Style(extra.inline.value, extra.inline.priority);
        this.styleAttribute = true;
      }
      delete extra.inline;
      Object.assign(this, extra);
    }
    get children() { return this.childNodes.filter((node) => node.nodeType === 1); }
    get textContent() { return this.childNodes.filter((node) => node.nodeType === 1 || node.nodeType === 3).map((node) => node.textContent).join(''); }
    get ownerDocument() { return doc; }
    append(...nodes) {
      nodes.forEach((node) => { node.parentNode = this; this.childNodes.push(node); });
      return this;
    }
    syncStyle() { if (this.style && this.style.dirty) { this.styleAttribute = true; this.style.dirty = false; } }
    hasAttribute(name) { if (name === 'style') { this.syncStyle(); return this.styleAttribute === true; } return Object.prototype.hasOwnProperty.call(this, name); }
    getAttribute(name) {
      if (name === 'style') { this.syncStyle(); return this.styleAttribute ? Object.keys(this.style.props).map((key) => key + ': ' + this.style.props[key].value).join('; ') : null; }
      return Object.prototype.hasOwnProperty.call(this, name) ? String(this[name]) : null;
    }
    removeAttribute(name) {
      if (name !== 'style') return;
      this.style.props = {};
      if (this.styleAttribute) { this.styleAttribute = false; this.style.dirty = false; }
    }
    querySelectorAll() {
      const out = [];
      const walk = (node) => node.children.forEach((child) => { out.push(child); walk(child); });
      walk(this);
      return out;
    }
  }
  const textsUnder = (start) => {
    const out = [];
    const walk = (node) => (node.childNodes || []).forEach((child) => {
      if (child.nodeType === 3) out.push(child);
      else if (child.nodeType === 1) walk(child);
    });
    walk(start);
    return out;
  };
  const documentElement = new Node('html');
  const body = new Node('body');
  documentElement.append(body);
  doc = {
    nodeType: 9,
    documentElement,
    body,
    querySelectorAll: () => [documentElement].concat(documentElement.querySelectorAll()),
    querySelector: (selector) => documentElement.querySelectorAll().find((element) => '#' + element.id === selector) || null,
    addEventListener: () => {},
    removeEventListener: () => {},
    createTreeWalker(start, what) {
      const list = what === 4 ? textsUnder(start) : [];
      let at = -1;
      return { nextNode: () => (at + 1 < list.length ? list[++at] : null) };
    },
  };
  base.context.document = doc;
  const el = (tag, attrs, ...children) => new Node(tag, attrs).append(...children);
  const text = (data) => new Text(data);
  const attachShadow = (host, children, closed) => {
    const root = new Node(null);
    root.nodeType = 11;
    root.host = host;
    root.append(...children);
    if (closed) base.closedRoots.set(host, root);
    else host.shadowRoot = root;
    return root;
  };
  return Object.assign(base, { el, text, body, doc, attachShadow });
}

const dotted = (element) => element.style.getPropertyValue('-webkit-text-security') === 'disc'
  && element.style.getPropertyPriority('-webkit-text-security') === 'important';

async function checkCaptureText() {
  console.log('\n--- screenshots: page text showing a filled value is dots for the capture only ---');
  const values = [CARD_NUMBER, CVV, PASSWORD, '202612'];
  const dom = makeDomPage();
  const { el, text } = dom;
  const pvNum = el('div', { id: 'pv-num' }, text('4111 1111 1111 1111'));
  const pvCvc = el('span', { id: 'pv-cvc' }, text('737'));
  const cvcLine = el('div', { id: 'cvc-line' }, text('CVC '), pvCvc);
  const preview = el('div', { id: 'preview' }, pvNum, cvcLine);
  const groups = el('div', { id: 'groups' }, el('span', {}, text('4111')), text(' '), el('span', {}, text('1111')), text(' '),
    el('span', {}, text('1111')), text(' '), el('span', {}, text('1111')));
  const price = el('p', { id: 'price' }, text('Total: $737.00, order 2026-12-01, CVC 737 on file'));
  const sentence = el('p', { id: 'sentence' }, text('Your password is ' + PASSWORD + ', keep it'), el('b', {}, text('safe')));
  const script = el('script', {}, text('var card = "' + CARD_NUMBER + '";'));
  const option = el('select', {}, el('option', {}, text('737')));
  const openHost = el('div', { id: 'open-host' });
  const inOpen = el('span', { id: 'open-cvc' }, text(' 737 '));
  dom.attachShadow(openHost, [inOpen], false);
  const closedHost = el('div', { id: 'closed-host' });
  const inClosed = el('div', { id: 'closed-card' }, text('Card ' + CARD_NUMBER));
  dom.attachShadow(closedHost, [inClosed], true);
  const field = el('input', { id: 'ccnum', value: CARD_NUMBER });
  const own = el('span', { id: 'own', inline: { value: 'disc' } }, text('737'));
  dom.body.append(preview, groups, price, sentence, script, option, openHost, closedHost, field, own);

  const count = runInPage(dom, 'mask', 'tx', values, null);
  check(dotted(pvNum) && dotted(pvCvc) && !dotted(preview) && !dotted(cvcLine),
    'a card preview beside the fields: the element showing the card number and the one whose text is the security code are dots, not their containers');
  check(dotted(groups) && groups.children.every((span) => !dotted(span)),
    'a card number spread over several elements (one per group of four) dots the element that holds all of it');
  check(!dotted(price) && !dotted(dom.body) && !dotted(sentence.children[0]) && dotted(sentence),
    'an element whose own text holds a long value is dotted; a price, a date holding a code\'s digits and "CVC 737" inside longer text are not (the stated limit)');
  check(!dotted(script) && !dotted(option.children[0]), 'script text and a select\'s options are left alone');
  check(dotted(inOpen) && dotted(inClosed), 'text in open and closed shadow roots too');
  check(dotted(field) && dotted(own) && count === 8, 'fields as before, and a page\'s own inline dots get FSB\'s for the capture as well');
  check(runInPage(dom, 'verify', 'tx', values, null) === 0, 'checked after the picture, nothing shows');
  const late = el('div', { id: 'late' }, text('Card 4111-1111-1111-1111 on file'));
  dom.body.append(late);
  check(runInPage(dom, 'verify', 'tx', values, null) === 1 && dotted(late), 'text the page put in after the dots counts as showing, and is dotted');
  const restored = runInPage(dom, 'unmask', 'tx', null, null);
  const all = [pvNum, pvCvc, groups, sentence, inOpen, inClosed, field, late];
  check(restored === 9 && all.every((element) => element.style.getPropertyValue('-webkit-text-security') === '' && element.hasAttribute('style') === false),
    'after the capture every element is put back, with no style attribute left where there was none');
  check(own.style.getPropertyValue('-webkit-text-security') === 'disc' && own.style.getPropertyPriority('-webkit-text-security') === '',
    'and a page\'s own dots come back exactly');
  check(runInPage(dom, 'holds', null, values, null) === 0, 'the page holds no call that names which values it shows');
  check(runInPage(dom, 'mask', 'away', values, null, 'https://other.example') === 0 && runInPage(dom, 'verify', 'away', values, null, 'https://other.example') === 0
      && !dotted(pvNum) && !dotted(field) && runInPage(dom, 'protects', null, values, '#ccnum', 'https://other.example') === false,
  'sent for another origin than the page\'s own, a call does nothing');
  check(runInPage(dom, 'protects', null, values, '#ccnum', PAGE_ORIGIN) === true, 'and for the page\'s own origin it runs as before');

  console.log('\n--- screenshots: text the page changes while the picture is taken ---');
  {
    const live = makeDomPage({ watch: true });
    const cvcText = live.text('•••');
    const cvcBox = live.el('span', { id: 'cvc-box' }, cvcText);
    const panel = live.el('div', { id: 'panel' }, cvcBox);
    live.body.append(panel);
    runInPage(live, 'mask', 'lt', values, null);
    const observer = live.observers[0];
    check(observer && observer.targets.some((entry) => entry.target === live.doc && entry.init.characterData === true),
      'while a capture is under way the page call watches text as well');
    cvcText.data = '737';
    live.mutate([{ type: 'characterData', target: cvcText }]);
    check(dotted(cvcBox), 'text the page changes to a value is dotted as it changes, before the page draws again');
    const added = live.el('div', { id: 'pv' }, live.text('4111 1111 1111 1111'));
    panel.append(added);
    live.mutate([{ type: 'childList', target: panel, addedNodes: [added] }]);
    check(dotted(added) && !dotted(panel), 'an element the page adds showing a card number is dotted, not its container');
    added.style.removeProperty('-webkit-text-security');
    live.mutate([{ type: 'attributes', target: added, attributeName: 'style' }]);
    check(dotted(added), 'dots the page takes off its text go back on');
    runInPage(live, 'unmask', 'lt', null, null);
    check(!dotted(cvcBox) && !dotted(added) && observer.disconnected === true, 'and everything is put back when the capture ends');
  }

  console.log('\n--- screenshots: a style the page sets during the capture is what goes back ---');
  {
    // The page's own Show PIN button, pressed while the picture is taken.
    const live = makePage({ watch: true });
    const pin = live.field('4821', { id: 'pin' }, { value: 'disc' });
    live.context.document = live.rootOf([pin]);
    runInPage(live, 'mask', 'show', ['4821'], null);
    pin.style.setProperty('-webkit-text-security', 'none', '');
    live.mutate([{ type: 'attributes', target: pin, attributeName: 'style' }]);
    const during = dotted(pin);
    runInPage(live, 'unmask', 'show', null, null);
    check(during && pin.style.getPropertyValue('-webkit-text-security') === 'none' && pin.style.getPropertyPriority('-webkit-text-security') === '',
      'a field the page shows during the capture is dotted again for the picture, and afterwards keeps the page\'s change, not the style from before');
  }
  {
    const page = makePage();
    const pin = page.field('4821', { id: 'pin' }, { value: 'disc' });
    page.context.document = page.rootOf([pin]);
    runInPage(page, 'mask', 'v', ['4821'], null);
    pin.style.setProperty('-webkit-text-security', 'none', '');
    const bare = runInPage(page, 'verify', 'v', ['4821'], null);
    runInPage(page, 'unmask', 'v', null, null);
    check(bare === 1 && pin.style.getPropertyValue('-webkit-text-security') === 'none',
      'so does one the check after the picture finds shown: dotted for a retake, then the page\'s own style goes back');
  }
}

async function checkRegistryKeepsShownValues() {
  console.log('\n--- a value counts until its tab closes, whatever the page shows meanwhile ---');
  const flush = async () => { for (let i = 0; i < 20; i += 1) await new Promise((resolve) => setImmediate(resolve)); };
  const TTL = SecretRegistry.TTL_MS;
  const dots = (element) => element.style.getPropertyValue('-webkit-text-security') === 'disc';
  const snapshot = 'e3: textbox "Card number" = "' + CARD_NUMBER + '"\ne5: textbox "CVC" = "' + CVV + '"';
  const hiddenSnapshot = 'e3: textbox "Card number" = "[hidden]"\ne5: textbox "CVC" = "[hidden]"';
  {
    // The page takes the values away (another checkout step, the last four
    // only, a page it left) while time passes, then shows them again
    // (Continue, focus, Back to a page Chrome kept).
    const page = makePage();
    const cardField = page.field(CARD_NUMBER, { id: 'ccnum' });
    const cvcField = page.field(CVV, { id: 'cvc' });
    page.context.document = page.rootOf([cardField, cvcField]);
    const calls = [];
    const t = makeRegistry({ chrome: { scripting: pageScripting(page, calls) } });
    t.registry.note(7, [CARD_NUMBER, CVV, PASSWORD], PAGE_ORIGIN);
    cardField.value = '•••• 1111';
    cvcField.value = '';
    for (let i = 0; i < 6; i += 1) {
      t.advance(TTL + 1000);
      await flush();
      t.registry.hasAny();
    }
    t.clock.now += TTL * 100;
    await flush();
    check(calls.length === 0 && t.registry.hasAny() === true && t.timers.size === 0,
      'hours later, with no field holding them, the values are still kept, and the page is never asked what it shows');
    cardField.value = CARD_NUMBER;
    cvcField.value = CVV;
    check(t.registry.scrub(7, { snapshot }).snapshot === hiddenSnapshot && t.registry.scrubFrame({ id: 1, payload: { snapshot } }).payload.snapshot === hiddenSnapshot,
      'shown again, the card number and security code read as [hidden], for the tab and in an MCP frame');
    const token = await t.registry.maskForCapture(7);
    check(!!token && dots(cardField) && dots(cvcField), 'a screenshot draws them as dots');
    await t.registry.unmaskAfterCapture(7, token);
    const refusal = await t.registry.attributeWriteRefusal(7, '#ccnum', 'type');
    check(refusal && refusal.errorCode === 'vault_field_protected', 'and set_attribute on the field is refused');
    t.registry.forgetTab(7);
    check(t.registry.hasAny() === false && t.repeats.size === 0 && t.registry.scrub(7, { snapshot }).snapshot === snapshot,
      'closing the tab forgets them, and the worker may sleep again');
  }

  console.log('\n--- page calls carry values only into pages of the origin they were filled on ---');
  {
    const page = makePage();
    const cardField = page.field(CARD_NUMBER, { id: 'ccnum' });
    page.context.document = page.rootOf([cardField]);
    const urls = { 7: PAGE_ORIGIN + '/checkout', 8: 'https://other.example/', 9: PAGE_ORIGIN + '/account' };
    const navigation = {
      async getFrame({ tabId, frameId }) {
        if (frameId !== 0) throw new Error('only the top frame is asked for');
        if (!urls[tabId]) throw new Error('No tab with id: ' + tabId + '.');
        return { frameId: 0, url: urls[tabId], documentId: 'doc-' + tabId + '-' + urls[tabId].length };
      },
    };
    const calls = [];
    const t = makeRegistry({ chrome: { scripting: pageScripting(page, calls), webNavigation: navigation } });
    t.registry.note(7, [CARD_NUMBER, CVV, PASSWORD], PAGE_ORIGIN);
    const sent = (tabId) => calls.filter((call) => call.target.tabId === tabId && call.args[0] !== 'unmask');
    check(await t.registry.maskForCapture(8) === null && sent(8).length === 0,
      'a capture of a tab on another origin is not sent the values filled into this one, and its page is not called');
    urls[7] = 'https://other.example/away';
    check(await t.registry.maskForCapture(7) === null && await t.registry.recheckAfterCapture(7, 'token') === 0
        && await t.registry.attributeWriteRefusal(7, '#ccnum', 'type') === null && sent(7).length === 0,
    'once the tab itself shows another origin, its page is sent nothing either');
    check(t.registry.hasAny() === true && t.registry.scrub(7, { v: CVV }).v === '[hidden]', 'and the values are kept, and still scrubbed from what tools return');
    urls[7] = PAGE_ORIGIN + '/checkout';
    const token = await t.registry.maskForCapture(7);
    const mask = sent(7)[0];
    check(!!token && mask && JSON.stringify(mask.target) === JSON.stringify({ tabId: 7, documentIds: ['doc-7-29'] })
        && mask.args[2].length === 3 && mask.args[4] === PAGE_ORIGIN,
    'back on the origin, the values go to the very document Chrome names as the top frame, with the origin they are for');
    await t.registry.unmaskAfterCapture(7, token);
    const unmask = calls.find((call) => call.args[0] === 'unmask');
    check(unmask && unmask.args[2] === null && JSON.stringify(unmask.target.frameIds) === '[0]', 'putting the dots back carries no value');
    await t.registry.maskForCapture(9);
    const other = sent(9)[0];
    check(other && other.args[2].includes(CARD_NUMBER) && other.args[2].includes(PASSWORD) && !other.args[2].includes(CVV),
      'another tab on the same origin gets the long values, not the short ones');
    t.registry.note(8, ['4321'], 'https://other.example');
    calls.length = 0;
    await t.registry.maskForCapture(8);
    check(sent(8).length === 1 && JSON.stringify(sent(8)[0].args[2]) === '["4321"]', 'a tab gets only what was filled on its page\'s origin');
    check(await t.registry.maskForCapture(10) === null, 'a tab that is gone has nothing to hide');
    t.registry.note(9, ['ownpin'], null);
    urls[9] = 'https://third.example/';
    calls.length = 0;
    await t.registry.maskForCapture(9);
    check(sent(9).length === 1 && JSON.stringify(sent(9)[0].args[2]) === '["ownpin"]', 'a value noted with no origin goes only to its own tab, on any page');

    const blind = makeRegistry({ chrome: { scripting: pageScripting(page), webNavigation: undefined } });
    blind.registry.note(7, [PASSWORD], PAGE_ORIGIN);
    check(await blind.registry.maskForCapture(7).then(() => false, () => true),
      'a capture where FSB cannot tell which page the tab shows is refused, not sent the values');
    const fromTab = [];
    const byTab = makeRegistry({ chrome: { scripting: pageScripting(page, fromTab), webNavigation: undefined, tabs: { get: async () => ({ url: PAGE_ORIGIN + '/x' }) } } });
    byTab.registry.note(7, [PASSWORD], PAGE_ORIGIN);
    await byTab.registry.maskForCapture(7);
    check(fromTab.length === 1 && JSON.stringify(fromTab[0].target.frameIds) === '[0]' && fromTab[0].args[4] === PAGE_ORIGIN,
      'with no webNavigation, the tab\'s URL tells the origin, and the page checks it again before it acts');
    // A page that turns itself into a blob: document it built: Chrome names
    // no frame for it, and the tab's URL is blob:https://shop.example/...
    const blobCalls = [];
    const blobUrl = { url: 'blob:' + PAGE_ORIGIN + '/6f1c2d3e-uuid' };
    const blob = makeRegistry({ chrome: { scripting: pageScripting(page, blobCalls), webNavigation: { async getFrame() { return null; } },
      tabs: { get: async () => ({ url: blobUrl.url }) } } });
    blob.registry.note(7, [CARD_NUMBER, CVV], PAGE_ORIGIN);
    const blobToken = await blob.registry.maskForCapture(7);
    check(!!blobToken && blobCalls.length === 1 && JSON.stringify(blobCalls[0].target.frameIds) === '[0]' && blobCalls[0].args[4] === PAGE_ORIGIN
        && blobCalls[0].args[2].includes(CARD_NUMBER) && blobCalls[0].args[2].includes(CVV),
    'a blob: document the page built (blob:https://shop.example/...) counts as the page\'s origin: the capture dots it');
    await blob.registry.unmaskAfterCapture(7, blobToken);
    blobCalls.length = 0;
    for (const url of ['blob:https://other.example/6f1c', 'blob:null/6f1c', 'about:blank']) {
      blobUrl.url = url;
      check(await blob.registry.maskForCapture(7) === null && blobCalls.length === 0, 'a tab showing ' + url + ' is sent nothing');
    }
  }

  console.log('\n--- the scrub stays linear on long numbers and runs of backslashes ---');
  {
    const { registry } = makeRegistry();
    registry.note(7, [CARD_NUMBER, CVV, PASSWORD, '482913'], PAGE_ORIGIN);
    const timed = (fn) => { const start = process.hrtime.bigint(); const out = fn(); return { out, ms: Number(process.hrtime.bigint() - start) / 1e6 }; };
    const array = JSON.stringify(new Array(50000).fill(737));
    const arrayRun = timed(() => registry.scrub(7, array));
    check(array.length >= 200000 && arrayRun.ms < 150 && !/\b737\b/.test(arrayRun.out) && JSON.parse(arrayRun.out).every((v) => v === '[hidden]'),
      'a 200 KB JSON array of the security code is scrubbed in ' + arrayRun.ms.toFixed(1) + ' ms (under 150), every entry hidden, still JSON');
    const nested = JSON.stringify({ r: JSON.stringify({ list: new Array(2000).fill(1), cvc: 737 }) });
    check(JSON.parse(JSON.parse(registry.scrub(7, nested)).r).cvc === '[hidden]', 'one inside a JSON string gets the escaped quote, after a long array');
    const slashes = '\\'.repeat(100000);
    const slashRun = timed(() => registry.scrub(7, slashes + '"737"'));
    check(slashRun.ms < 150 && slashRun.out === slashes + '"[hidden]"', '100 000 backslashes take ' + slashRun.ms.toFixed(1) + ' ms (under 150), and the value after them is still hidden');
    check(registry.scrub(7, 'x \\"737\\" y') === 'x \\"[hidden]\\" y' && registry.scrub(7, 'x \\\\\\"737\\\\\\" y') === 'x \\\\\\"[hidden]\\\\\\" y'
        && registry.scrub(7, 'a\\\\"737" b') === 'a\\\\"[hidden]" b',
    'quotes escaped once or twice, and a plain quote after an escaped backslash, still match');
    let threw = null;
    const digits = timed(() => { try { return registry.scrub(7, '4'.repeat(10000000)); } catch (error) { threw = error; return null; } });
    check(threw === null && typeof digits.out === 'string', 'a string of ten million digits is scrubbed without throwing (' + digits.ms.toFixed(0) + ' ms)');
  }
}

// ---- 3. set_attribute on a field holding a filled value -----------------------------

// A scripting API that runs the record's page calls in a small page.
function pageScripting(page, calls) {
  return {
    async executeScript(request) {
      if (calls) calls.push({ name: request.func.name, args: request.args, target: request.target });
      return [{ result: runInPage(page, ...request.args) }];
    },
  };
}

async function checkAttributeRefusal() {
  console.log('\n--- set_attribute will not unmask a field holding a filled value ---');
  const page = makePage();
  const swapped = page.field(PASSWORD, { id: 'pw', type: 'text' });
  const shortPin = page.field('4321', { id: 'pin' });
  const user = page.field('ann', { id: 'user' });
  const label = page.node('label', { id: 'lbl', value: PASSWORD });
  page.context.document = page.rootOf([swapped, shortPin, user, label]);
  page.context.FSB = { querySelectorWithShadow: (selector) => (selector === '#shadowpw' ? swapped : null) };
  check(runInPage(page, 'protects', null, [PASSWORD, '4321'], '#pw') === true && runInPage(page, 'protects', null, [PASSWORD], '#shadowpw') === true,
    'the page call finds the field as set_attribute does (FSB.querySelectorWithShadow, then the selector itself)');
  check(runInPage(page, 'protects', null, [PASSWORD, '4321'], '#pin') === true && runInPage(page, 'protects', null, [PASSWORD, '4321'], '#user') === false
      && runInPage(page, 'protects', null, [PASSWORD], '#lbl') === false && runInPage(page, 'protects', null, [PASSWORD], '#nope') === false,
  'a field holding a filled value is protected, a short PIN as its whole value included; other fields and elements are not');

  const calls = [];
  const t = makeRegistry({ chrome: { scripting: pageScripting(page, calls) } });
  t.registry.note(41, [PASSWORD, '4321'], PAGE_ORIGIN);
  const refusals = {};
  for (const attribute of ['type', 'style', 'value', ' TYPE ', 'class', 'aria-label']) {
    refusals[attribute] = await t.registry.attributeWriteRefusal(41, '#pw', attribute);
  }
  check(['type', 'style', 'value', ' TYPE '].every((name) => refusals[name] && refusals[name].success === false
      && refusals[name].errorCode === 'vault_field_protected' && refusals[name].hadEffect === false),
  'type, style and value are refused with vault_field_protected, by value, after any swap');
  check(/its type attribute stays as it is while it holds that value; nothing was changed/.test(refusals.type.error)
      && !JSON.stringify(refusals).includes(PASSWORD), 'the refusal names the attribute and holds no secret');
  const pageCallsBefore = calls.length;
  check(refusals.class === null && refusals['aria-label'] === null && calls.length === pageCallsBefore,
    'other attributes are left alone, without asking the page');
  check(calls.every((call) => JSON.stringify(call.target.frameIds) === '[0]'), 'the check runs in the tab\'s top frame only');
  check(await t.registry.attributeWriteRefusal(41, '#user', 'type') === null && await t.registry.attributeWriteRefusal(7, '#pw', 'style') !== null
      && await t.registry.attributeWriteRefusal(7, '#pin', 'style') === null,
  'a field holding no filled value may change; a long value counts on every tab on its origin, a short one only where it was filled');
  const failing = makeRegistry({ chrome: { scripting: { async executeScript() { throw new Error('No frame'); } } } }).registry;
  failing.note(41, PASSWORD);
  check(await failing.attributeWriteRefusal(41, '#pw', 'type') === null, 'a page that cannot be asked is left to the screenshot\'s own masking');

  // MCP's action path refuses before anything reaches the page.
  const definitions = require('../extension/ai/tool-definitions.js');
  const start = BRIDGE.indexOf('  async _handleExecuteAction(payload) {');
  const method = BRIDGE.slice(start, BRIDGE.indexOf('\n  /**\n   * Handle background-routed tools directly', start));
  const sent = [];
  const context = {
    getToolByNameOrVerb: definitions.getToolByNameOrVerb,
    MCP_DISPATCHER_SYNTHETIC_CHANGE_REPORT_TOOLS: new Set(),
    wrapWithChangeReport: async ({ execute }) => execute(),
    resolveAgentTabOrError: async () => ({ success: true, tabId: 41 }),
    fsbSecretRegistry: t.registry,
  };
  context.globalThis = context;
  const handler = vm.runInNewContext(`({${method}})._handleExecuteAction`, context);
  const client = {
    _recordVisualSessionTickIfPresent: async () => {},
    _resolveMcpSessionRecordTarget: async () => null,
    _recordMcpSessionAction() {},
    _clearVisualSessionIfFinal: async () => {},
    _sendToContentScript: async (tabId, message) => { sent.push(message); return { success: true }; },
  };
  const mcpRefused = await handler.call(client, { tool: 'setAttribute', params: { selector: '#pw', attribute: 'type', value: 'text' } });
  check(mcpRefused.errorCode === 'vault_field_protected' && sent.length === 0, 'MCP\'s set_attribute on such a field is refused before it reaches the page');
  const mcpAllowed = await handler.call(client, { tool: 'set_attribute', params: { selector: '#user', attribute: 'type', value: 'email' } });
  check(mcpAllowed.success === true && sent.length === 1, 'and on any other field it goes through');
  const action = BRIDGE.slice(start);
  const refusalAt = action.indexOf("if (toolDef.name === 'set_attribute' && secretRegistry");
  check(refusalAt > action.indexOf('if (sheetRefusal) return sheetRefusal;') && refusalAt < action.indexOf('await this._recordVisualSessionTickIfPresent(tabId, agentId, payload);'),
    'the refusal comes right after the tab is resolved, before anything runs');

  // Autopilot's executor too.
  const saved = { fsbSecretRegistry: global.fsbSecretRegistry, chrome: global.chrome };
  const pageMessages = [];
  global.fsbSecretRegistry = t.registry;
  global.chrome = { tabs: { async sendMessage(_tabId, message) { pageMessages.push(message); return { success: true }; } } };
  const { executeTool } = require('../extension/ai/tool-executor.js');
  const autoRefused = plain(await executeTool('set_attribute', { selector: '#pw', attribute: 'style', value: '' }, 41, {}));
  check(autoRefused.success === false && autoRefused.hadEffect === false && autoRefused.result.errorCode === 'vault_field_protected' && pageMessages.length === 0,
    'autopilot\'s set_attribute on such a field is refused the same way');
  const autoAllowed = plain(await executeTool('set_attribute', { selector: '#pw', attribute: 'class', value: 'wide' }, 41, {}));
  check(autoAllowed.success === true && pageMessages.length === 1, 'and other attributes still go through');
  global.chrome = saved.chrome;
  if (saved.fsbSecretRegistry === undefined) delete global.fsbSecretRegistry; else global.fsbSecretRegistry = saved.fsbSecretRegistry;
}

// ---- select_text_range on an element showing a filled value -------------------------

async function checkSelection() {
  console.log('\n--- select_text_range returns no piece of a filled value ---');
  const SPACED = '4111 1111 1111 1111';
  const pick = (text, start, end, shown) => ({ success: true, selectedText: (shown || text).slice(start, end), startOffset: start, endOffset: end,
    totalLength: text.length, selector: '#pv', containerText: shown ? [text, shown] : [text], tool: 'selectTextRange', executionTime: 1 });

  // The content script sends the element's text beside the selection.
  const method = ACTIONS.slice(ACTIONS.indexOf('  selectTextRange: (params) => {'), ACTIONS.indexOf('  // Focus on element with auto-wait'));
  const contentPick = (textContent, innerText, start, end) => {
    const element = { textContent, innerText };
    const textNode = { nodeType: 3, textContent };
    let selected = '';
    const context = {
      FSB: { querySelectorWithShadow: (selector) => (selector === '#pv' ? element : null) },
      NodeFilter: { SHOW_TEXT: 4 },
      document: {
        createTreeWalker: () => { let done = false; return { currentNode: element, nextNode: () => (done ? null : ((done = true), textNode)) }; },
        createRange: () => { const range = { setStart(_node, at) { range.start = at; }, setEnd(_node, at) { range.end = at; } }; return range; },
      },
      window: { getSelection: () => ({ removeAllRanges() {}, addRange(range) { selected = textContent.slice(range.start, range.end); }, toString: () => selected }) },
    };
    return vm.runInNewContext(`({${method}}).selectTextRange`, context, { filename: 'content/actions.js' })({ selector: '#pv', startOffset: start, endOffset: end });
  };
  const fromPage = contentPick(SPACED, SPACED, 1, 19);
  const drawnApart = contentPick('4111\n      1111\n      1111\n      1111', SPACED, 2, 9);
  check(fromPage.success === true && fromPage.selectedText === SPACED.slice(1, 19) && JSON.stringify(fromPage.containerText) === JSON.stringify([SPACED])
      && JSON.stringify(drawnApart.containerText) === JSON.stringify(['4111\n      1111\n      1111\n      1111', SPACED]),
  'the content script sends the element\'s text with the selection, as its nodes hold it and, where that differs, as it is drawn');

  const t = makeRegistry();
  const { registry } = t;
  const before = registry.scrubSelection(7, pick(SPACED, 1, 19));
  check(before.selectedText === SPACED.slice(1, 19) && !('containerText' in before) && before.totalLength === 19,
    'with nothing filled, a selection reads as it is, and the element\'s text goes no further than the worker');
  registry.note(7, [CARD_NUMBER, CVV, PASSWORD], PAGE_ORIGIN);
  const pieces = [pick(SPACED, 1, 19), pick(SPACED, 0, 1), pick(SPACED, 5, 9), pick(CARD_NUMBER, 3, 8), pick(PASSWORD, 1, 22), pick(PASSWORD, 3, 5),
    pick(CVV, 1, 3), pick('Card ' + SPACED + ' on file', 6, 10), pick('4111\n      1111\n      1111\n      1111', 2, 9, SPACED), fromPage, drawnApart];
  const out = pieces.map((piece) => registry.scrubSelection(7, piece));
  check(out.every((r) => r.selectedText === '[hidden]' && !('containerText' in r) && r.success === true && r.selector === '#pv'),
    'any piece of a card number, a password or a security code an element shows reads as [hidden], down to one character, the element drawn apart from its nodes too');
  check(!/1111|111 |Secret|up3r|"3?7"/.test(JSON.stringify(out)), 'and nothing of the value is left in the result');
  check(registry.scrubSelection(7, pick('Order 1111 shipped', 6, 10)).selectedText === '1111'
      && registry.scrubSelection(7, pick('CVC 737 on the back', 4, 7)).selectedText === '[hidden]'
      && registry.scrubSelection(7, pick('CVC 737 on the back', 4, 6)).selectedText === '73',
  'an element that shows no filled value reads as it is; a short value inside longer text is hidden only where the selection is that value, as the scrub does');
  check(registry.scrubSelection(8, pick(SPACED, 1, 19)).selectedText === '[hidden]' && registry.scrubSelection(8, pick(CVV, 1, 3)).selectedText === '37',
    'a long value counts on every tab, a short one on the tab it was filled on');
  const untouched = { success: true, text: 'plain' };
  check(registry.scrubSelection(7, untouched) === untouched && registry.scrubSelection(7, null) === null
      && registry.scrubSelection(7, pick(SPACED, 3, 3)).selectedText === '',
  'any other result is left as it is, and an empty selection stays empty');

  // MCP: every content action the worker delivers goes through background.js
  // sendMessageWithRetry (mcp-bridge-client.js _sendToContentScript).
  const BACKGROUND = readWorkerSource();
  const start = BACKGROUND.indexOf('async function sendMessageWithRetry(');
  const end = BACKGROUND.indexOf('\n// Domain keyword map', start);
  const answers = [];
  const context = {
    Date,
    chrome: { tabs: { get: async () => ({ url: PAGE_ORIGIN + '/checkout' }), sendMessage: async () => answers.shift() } },
    checkContentScriptHealth: async () => true,
    contentScriptHealth: new Map(),
    fsbSecretRegistry: registry,
  };
  const send = vm.runInNewContext(`${BACKGROUND.slice(start, end)}\nsendMessageWithRetry`, context);
  answers.push(pick(SPACED, 1, 19), pick(PASSWORD, 1, 22), { success: true, text: 'Order 1111 shipped' });
  const message = { action: 'executeAction', tool: 'selectTextRange', params: { selector: '#pv', startOffset: 1, endOffset: 19 } };
  const mcpCard = await send(7, message);
  const mcpPassword = await send(7, message);
  const mcpOther = await send(7, { action: 'executeAction', tool: 'getText', params: { selector: '#o' } });
  check(mcpCard.selectedText === '[hidden]' && mcpPassword.selectedText === '[hidden]' && !('containerText' in mcpCard) && mcpOther.text === 'Order 1111 shipped',
    'MCP\'s select_text_range on an element showing a filled value returns [hidden], straight from the page, before anything records it');
  check(BRIDGE.indexOf('return await sendMessageWithRetry(tabId, message, 3, { onDeliveryState });') > BRIDGE.indexOf('  async _sendToContentScript(tabId, message) {'),
    'MCP\'s content actions take that path');

  // Autopilot's executor.
  const saved = { fsbSecretRegistry: global.fsbSecretRegistry, chrome: global.chrome };
  global.fsbSecretRegistry = registry;
  global.chrome = { tabs: { async sendMessage(_tabId, sent) { return sent.tool === 'selectTextRange' ? answers.shift() : { success: true }; } } };
  const { executeTool } = require('../extension/ai/tool-executor.js');
  answers.push(pick(SPACED, 1, 19), pick('Order 1111 shipped', 6, 10));
  const autoCard = plain(await executeTool('select_text_range', { selector: '#pv', startOffset: 1, endOffset: 19 }, 7, {}));
  const autoOther = plain(await executeTool('select_text_range', { selector: '#o', startOffset: 6, endOffset: 10 }, 7, {}));
  check(autoCard.success === true && autoCard.result.selectedText === '[hidden]' && !('containerText' in autoCard.result)
      && autoOther.result.selectedText === '1111' && !('containerText' in autoOther.result),
  'autopilot\'s select_text_range returns [hidden] the same way, and any other selection as it is, without the element\'s text');
  global.chrome = saved.chrome;
  if (saved.fsbSecretRegistry === undefined) delete global.fsbSecretRegistry; else global.fsbSecretRegistry = saved.fsbSecretRegistry;
}

// ---- 4. the probe pages ------------------------------------------------------------

// ---- the pages earlier rounds broke the node-following guard with --------------------

// Each case is the page as it stands after the page did its trick: the
// fields it holds, and the tools' results read off it (get_text,
// get_attribute, a snapshot, a change report). What a filled value looks
// like in those results, in a screenshot and to set_attribute depends on
// the value alone, so none of the tricks moves it.
async function checkProbeScenarios() {
  console.log('\n--- the probe pages: every trick that beat node following, against the value check ---');
  const TYPED = 'Typed-By-User-Pw9';
  const OTP_CODE = '482913';
  const { registry } = makeRegistry();
  registry.note(41, [PASSWORD, CARD_NUMBER, CVV, OTP_CODE, '48213', '7302', 'admin']);
  const filled = [PASSWORD, CARD_NUMBER, '4111 1111 1111 1111', '4111-1111-1111-1111', OTP_CODE, '482 913'];
  const readsOf = (fields, report) => ({
    get_text: fields.map((field) => ({ success: true, text: field.value, value: field.value })),
    get_attribute: fields.map((field) => ({ success: true, attribute: 'value', value: field.value })),
    get_dom_snapshot: { elements: fields.map((field) => ({ id: field.id, type: field.type || 'text', value: field.value, attributes: { value: field.value } })) },
    change_report: report || null,
  });
  const leaked = (out) => {
    const text = JSON.stringify(out);
    return filled.filter((value) => text.includes(JSON.stringify(value).slice(1, -1)));
  };
  const cases = [
    ['a swap-type Show password button (a new text field under the same id)', [{ id: 'pw', type: 'text', value: PASSWORD }]],
    ['Vue\'s v-if renders the other input, v-model copying the value', [{ id: 'pw', name: 'password', type: 'text', value: PASSWORD }]],
    ['a swap under a new id and name', [{ id: 'pwshown', name: 'password_shown', type: 'text', value: PASSWORD }]],
    ['a swap to a textarea', [{ id: 'pw', tag: 'textarea', value: PASSWORD }]],
    ['a hidden twin the page keeps in step', [{ id: 'pw', type: 'password', value: PASSWORD }, { id: 'pw-plain', type: 'hidden', value: PASSWORD }]],
    ['a swap that focuses the new field and fires an input event', [{ id: 'pw', type: 'text', value: PASSWORD, focused: true }]],
    ['a clone of the filled field, without the dots', [{ id: 'pw-clone', type: 'text', value: PASSWORD }]],
    ['a copy into another field (notes)', [{ id: 'notes', type: 'text', value: PASSWORD }]],
    ['a type toggle on the same field', [{ id: 'pw', type: 'text', value: PASSWORD }]],
    ['the page takes its own dots off', [{ id: 'confirm', type: 'text', value: PASSWORD, inline: { value: 'none' } }]],
    ['a card number spaced, and one dashed', [{ id: 'ccnum', value: '4111 1111 1111 1111' }, { id: 'ccnum2', value: '4111-1111-1111-1111' }]],
    ['a one-time code, plain and spaced', [{ id: 'otp', value: OTP_CODE }, { id: 'otp2', value: '482 913' }]],
    ['the user appends a character to a filled password', [{ id: 'pw', type: 'text', value: PASSWORD + 'X' }]],
  ];
  for (const [label, specs] of cases) {
    const page = makePage();
    const fields = specs.map((spec) => page.field(spec.value, Object.assign({}, spec), spec.inline));
    const openHost = page.node('div', {}, []);
    page.context.document = page.rootOf(fields.concat([openHost]));
    const report = { inputs_changed: Object.fromEntries(fields.map((field) => [field.id, { before: '', after: field.value }])) };
    const out = registry.scrub(41, readsOf(fields, report));
    const visible = fields.filter((field) => field.type !== 'hidden');
    runInPage(page, 'mask', 'scenario', registry.valuesForPage(41), null);
    const dotted = visible.every((field) => field.style.getPropertyValue('-webkit-text-security') === 'disc');
    runInPage(page, 'unmask', 'scenario', null, null);
    const restored = fields.every((field, i) => field.style.getPropertyValue('-webkit-text-security') === ((specs[i].inline && specs[i].inline.value) || ''));
    page.context.FSB = null;
    const refused = await makeRegistryOn(page, registry).attributeWriteRefusal(41, '#' + visible[0].id, 'type');
    check(leaked(out).length === 0 && dotted && restored && refused && refused.errorCode === 'vault_field_protected',
      `${label}: the results hide it, a screenshot shows dots, the page is put back after, and set_attribute is refused`);
  }

  // Shadow roots.
  {
    const page = makePage();
    const open = page.node('div', {}, []);
    const openField = page.field(PASSWORD, { id: 'open' });
    open.shadowRoot = page.rootOf([openField]);
    const closed = page.node('div', {}, []);
    const closedField = page.field(CVV, { id: 'closed' });
    page.closedRoots.set(closed, page.rootOf([closedField]));
    page.context.document = page.rootOf([open, closed]);
    const out = registry.scrub(41, readsOf([openField, closedField]));
    runInPage(page, 'mask', 's', registry.valuesForPage(41), null);
    check(leaked(out).length === 0 && !JSON.stringify(out).includes('"737"')
        && openField.style.getPropertyValue('-webkit-text-security') === 'disc' && closedField.style.getPropertyValue('-webkit-text-security') === 'disc',
    'fields in open and closed shadow roots: hidden in results and dotted for a screenshot');
  }

  // Short PINs: hidden where they are a field's whole value, on their tab.
  {
    const pins = ['48213', '7302', CVV].map((value) => ({ id: 'pin' + value, value }));
    const out = registry.scrub(41, { fields: pins.map((pin) => ({ value: pin.value })), text: 'PIN 7302 accepted for order 48213' });
    check(out.fields.every((field) => field.value === '[hidden]'), 'a 3-5 digit PIN or security code that is a field\'s whole value is hidden');
    check(out.text === 'PIN 7302 accepted for order 48213', 'inside longer text it is not (the stated limit, so prices and order numbers stay readable)');
    check(registry.scrub(7, { value: '7302' }).value === '7302', 'and on another tab a field holding the same digits is the page\'s own');
    const page = makePage();
    const pinField = page.field('7302', { id: 'pin' });
    const qty = page.field('17302', { id: 'qty' });
    page.context.document = page.rootOf([pinField, qty]);
    runInPage(page, 'mask', 'p', registry.valuesForPage(41), null);
    check(pinField.style.getPropertyValue('-webkit-text-security') === 'disc' && qty.style.getPropertyValue('-webkit-text-security') === '',
      'a screenshot dots the PIN field, not a field that merely contains its digits');
  }

  // admin/admin: the username is the password.
  {
    const page = makePage();
    const user = page.field('admin', { id: 'user' });
    const search = page.field('admin tools', { id: 'search' });
    page.context.document = page.rootOf([user, search]);
    const out = registry.scrub(41, readsOf([user, search]));
    runInPage(page, 'mask', 'a', registry.valuesForPage(41), null);
    const during = user.style.getPropertyValue('-webkit-text-security');
    runInPage(page, 'unmask', 'a', null, null);
    check(out.get_text[0].text === '[hidden]' && out.get_text[1].text === 'admin tools',
      'admin/admin: a username equal to the filled password reads as [hidden] (it is the password); longer text holding it does not');
    check(during === 'disc' && user.style.getPropertyValue('-webkit-text-security') === '',
      'and it is dotted for the screenshot only, never left dotted on the page');
  }

  // A page's own dots survive a capture.
  {
    const page = makePage();
    const own = page.field(PASSWORD, { id: 'confirm' }, { value: 'disc' });
    const ownImportant = page.field(PASSWORD, { id: 'pin' }, { value: 'disc', priority: 'important' });
    page.context.document = page.rootOf([own, ownImportant]);
    runInPage(page, 'mask', 'o', registry.valuesForPage(41), null);
    runInPage(page, 'unmask', 'o', null, null);
    check(own.style.getPropertyValue('-webkit-text-security') === 'disc' && own.style.getPropertyPriority('-webkit-text-security') === ''
        && ownImportant.style.getPropertyPriority('-webkit-text-security') === 'important',
    'a page\'s own inline dots come back exactly after a screenshot');
  }

  // The limits, stated.
  {
    const edited = PASSWORD.slice(0, 4) + 'X' + PASSWORD.slice(5);
    const out = registry.scrub(41, { edited, typed: TYPED, split: ['4', '8', '2', '9', '1', '3'] });
    check(out.edited === edited && out.typed === TYPED && out.split.join('') === OTP_CODE,
      'not covered, as the docs say: a filled value the user changed a character of, a password FSB never filled, a code split over one-digit boxes');
    const shortened = registry.scrub(41, { cut: PASSWORD.slice(0, -1), appended: PASSWORD + 'X' });
    check(shortened.cut === '[hidden]' && shortened.appended === '[hidden]X',
      'a filled value with characters taken off its end, or added to it, still reads as hidden (it holds the value, or reads as cut short)');
  }
}

// A registry whose page calls run in the given small page.
function makeRegistryOn(page, source) {
  return {
    attributeWriteRefusal: (tabId, selector, attribute) => {
      const scoped = makeRegistry({ chrome: { scripting: pageScripting(page) } }).registry;
      scoped.note(tabId, source.valuesForPage(tabId));
      return scoped.attributeWriteRefusal(tabId, selector, attribute);
    },
  };
}

// ---- 5. what FSB's own page reads hide, as the page is now ---------------------------

function checkContentReads() {
  console.log('\n--- FSB\'s page reads hide fields that look secret now, and remember nothing ---');
  const { FSB, input, context } = makeContentContext();
  const password = input({ type: 'password' });
  password.value = 'hunter2';
  const empty = input({ type: 'password' });
  const text = input({ type: 'text' });
  text.value = 'plain text';
  const inlineDots = input({ type: 'text' });
  inlineDots.value = '4321';
  inlineDots.style.setProperty('-webkit-text-security', 'disc');
  const noDots = input({ type: 'text' });
  noDots.value = 'x';
  noDots.style.setProperty('-webkit-text-security', 'none');
  const classDots = input({ type: 'text', class: 'masked' });
  classDots.value = '9876';
  context.window.getComputedStyle = (element) => ({
    getPropertyValue: (name) => (name === '-webkit-text-security' && element.getAttribute('class') === 'masked' ? 'disc' : 'none'),
  });
  check(FSB.HIDDEN_VALUE === '[hidden]' && FSB.readableValue(password) === '[hidden]', 'a password box reads as [hidden]');
  check(FSB.readableValue(empty) === '', 'an empty password box reads as empty');
  check(FSB.readableValue(inlineDots) === '[hidden]' && FSB.readableValue(classDots) === '[hidden]' && FSB.readableValue(noDots) === 'x',
    'a field the page draws as dots, inline or from its style sheet, reads as [hidden]; "none" is no dots');
  check(FSB.readableValue(text) === 'plain text' && FSB.isSecretField(text) === false && FSB.readableValue(null) === '',
    'an ordinary field reads as it is, and nothing breaks on a missing element');
  password.setAttribute('type', 'text');
  check(FSB.readableValue(password) === 'hunter2',
    'nothing is remembered: once the page shows a field, the content script reads it as shown (a value FSB filled is scrubbed out of the result in the worker)');
  check(!('markFilledSecret' in FSB) && !('maskFilledSecrets' in FSB) && !('attributeWriteRefusal' in FSB),
    'the content script keeps no record of fills, draws no dots and refuses nothing itself');
  check(!/filledSecrets|followKey|MIN_FOLLOWED|seenKeys|seenPasswordBoxes|followEdits|typedValues|maskByChance|unmaskByChance|takesPlaceOf|watchFilledValues|__fsbSeenPassword/.test(UTILS + ACTIONS + DISPATCHER),
    'none of the node-following machinery is left in the content scripts or the change report');
}

// ---- 6. the fills ---------------------------------------------------------------------

function loadFills(env, purposes) {
  const start = ACTIONS.indexOf('  const OTP_FIELD_PATTERN');
  const end = ACTIONS.indexOf('  FSB.clickAtCoordinates = clickAtCoordinates;');
  const tools = {};
  env.context.tools = tools;
  env.FSB.inferElementPurpose = (element) => purposes.get(element) || null;
  vm.runInNewContext(ACTIONS.slice(start, end), env.context, { filename: 'content/actions.js' });
  return tools;
}

async function checkFills() {
  console.log('\n--- the fills type values and leave the page\'s styles alone ---');
  {
    const env = makeContentContext();
    const purposes = new Map();
    const user = env.input({ type: 'email', name: 'email' });
    const pass = env.input({ type: 'password', name: 'password' });
    pass.style.setProperty('-webkit-text-security', 'circle', 'important');
    purposes.set(user, { role: 'credential-input', intent: 'username' });
    purposes.set(pass, { role: 'credential-input', intent: 'password' });
    const tools = loadFills(env, purposes);
    const result = await tools.fillCredentialFields({ username: 'ann', password: 'hunter2', expectedOrigin: 'https://example.com' });
    check(result.success === true && user.value === 'ann' && pass.value === 'hunter2' && !JSON.stringify(result).includes('hunter2'),
      'a login fill types the username and password and reports neither');
    check(Object.keys(user.styleProps).length === 0 && pass.styleProps['-webkit-text-security'] === 'circle !important',
      'it draws no dots of its own, and a page\'s own dots stay exactly as they were');
  }
  {
    const env = makeContentContext();
    const code = env.input({ type: 'text', name: 'otp', autocomplete: 'one-time-code' });
    const tools = loadFills(env, new Map());
    await tools.fillCredentialFields({ oneTimeCode: '123456', expectedOrigin: 'https://example.com' });
    check(code.value === '123456' && Object.keys(code.styleProps).length === 0, 'a one-time code is typed, with no style written');
  }
  {
    const env = makeContentContext();
    const group = env.wrapper();
    const boxes = Array.from({ length: 6 }, () => env.input({ type: 'tel', maxlength: '1' }, null, group));
    const tools = loadFills(env, new Map());
    await tools.fillCredentialFields({ oneTimeCode: '654321', expectedOrigin: 'https://example.com' });
    check(boxes.map((box) => box.value).join('') === '654321' && boxes.every((box) => Object.keys(box.styleProps).length === 0),
      'so is a code split over one-digit boxes');
  }
  {
    const env = makeContentContext();
    const purposes = new Map();
    const fields = {};
    for (const intent of ['cc-number', 'cc-csc', 'cc-exp', 'cc-name']) {
      fields[intent] = env.input({ type: 'text', name: intent });
      purposes.set(fields[intent], { role: 'payment-input', intent });
    }
    const tools = loadFills(env, purposes);
    const result = await tools.fillPaymentFields({
      expectedOrigin: 'https://example.com', cardNumber: CARD_NUMBER, cvv: CVV, expiryMonth: '08', expiryYear: '2031', cardholderName: 'Ann Lee',
    });
    check(result.success === true && fields['cc-number'].value === CARD_NUMBER && fields['cc-csc'].value === CVV
        && Object.values(fields).every((field) => Object.keys(field.styleProps).length === 0) && !/4111|737/.test(JSON.stringify(result)),
    'a card fill types the card, writes no style, and reports no number');
  }
  const fillSource = ACTIONS.slice(ACTIONS.indexOf('  const OTP_FIELD_PATTERN'), ACTIONS.indexOf('  FSB.clickAtCoordinates = clickAtCoordinates;'));
  check(!/guardFilled|markFilledSecret|-webkit-text-security|style\.setProperty/.test(fillSource),
    'the fill tools keep no record and touch no style');
}

function checkGetReads() {
  console.log('\n--- get_text and get_attribute ---');
  const slice = (name) => {
    const start = ACTIONS.indexOf(`  ${name}: (params) => {`);
    const end = ACTIONS.indexOf('\n  },\n', start) + 4;
    return ACTIONS.slice(start, end);
  };
  const env = makeContentContext();
  const pass = env.input({ type: 'password', value: 'mirrored-secret', 'data-value': 'hunter2' });
  pass.value = 'hunter2';
  pass.innerText = '';
  pass.textContent = '';
  const name = env.input({ type: 'text', value: 'Ann' });
  name.value = 'Ann';
  name.innerText = '';
  name.textContent = '';
  const bySelector = { '#pass': pass, '#name': name };
  env.FSB.querySelectorWithShadow = (selector) => bySelector[selector] || null;
  const readTools = vm.runInNewContext(`({${slice('getText')},\n${slice('getAttribute')}})`, env.context);
  check(readTools.getText({ selector: '#pass' }).text === '[hidden]' && readTools.getText({ selector: '#name' }).text === 'Ann',
    'get_text hides a secret field and reads an ordinary one');
  check(readTools.getAttribute({ selector: '#pass', attribute: 'value' }).value === '[hidden]'
      && readTools.getAttribute({ selector: '#pass', attribute: 'VALUE' }).value === '[hidden]'
      && readTools.getAttribute({ selector: '#name', attribute: 'value' }).value === 'Ann'
      && readTools.getAttribute({ selector: '#pass', attribute: 'type' }).value === 'password',
  'get_attribute hides a value a page mirrored into a secret field\'s attribute, and nothing else');
  check(readTools.getAttribute({ selector: '#pass', attribute: 'data-value' }).value === '[hidden]',
    'and any other attribute holding the secret field\'s value');
  // A text field holding a value FSB filled reads as it is in the content
  // script; the result is scrubbed in the worker on its way out.
  const { registry } = makeRegistry();
  registry.note(41, CARD_NUMBER);
  const shown = env.input({ type: 'text', value: CARD_NUMBER });
  shown.value = CARD_NUMBER;
  shown.innerText = '';
  shown.textContent = '';
  bySelector['#card'] = shown;
  const raw = { text: readTools.getText({ selector: '#card' }), attribute: readTools.getAttribute({ selector: '#card', attribute: 'value' }) };
  const out = registry.scrub(41, raw);
  check(raw.text.text === CARD_NUMBER && out.text.text === '[hidden]' && out.text.value === '[hidden]' && out.attribute.value === '[hidden]',
    'a text field holding a filled card number: get_text and get_attribute come back [hidden] once the worker scrubs them');
}

async function checkTypeReadBack() {
  console.log('\n--- type_text reports no filled value back ---');
  const env = makeContentContext();
  const purposes = new Map();
  const fields = {};
  for (const intent of ['cc-number', 'cc-csc', 'cc-name']) {
    fields[intent] = env.input({ type: 'text', name: intent });
    purposes.set(fields[intent], { role: 'payment-input', intent });
  }
  const user = env.input({ type: 'text', name: 'username' });
  const password = env.input({ type: 'password', name: 'password' });
  purposes.set(user, { role: 'credential-input', intent: 'username' });
  purposes.set(password, { role: 'credential-input', intent: 'password' });
  const fills = loadFills(env, purposes);
  await fills.fillPaymentFields({
    expectedOrigin: 'https://example.com', cardNumber: CARD_NUMBER, cvv: CVV, expiryMonth: '08', expiryYear: '2031', cardholderName: 'Ann Lee',
  });
  const { registry } = makeRegistry();
  registry.note(41, [CARD_NUMBER, CVV]);
  // A password the user typed into the page themselves.
  password.value = 'Typed-By-User-Pw9';
  const rejecting = env.input({ type: 'password', name: 'pin' });
  rejecting.value = 'Kept-Secret-1';
  rejecting.dispatchEvent = (event) => { if (event.type === 'input') rejecting.value = 'Kept-Secret-1'; return true; };
  // Two pages that write what is typed in capitals: one in a password box, one in an ordinary field.
  const capitals = (field) => { field.dispatchEvent = (event) => { if (event.type === 'input') field.value = field.value.toUpperCase(); return true; }; return field; };
  const code = capitals(env.input({ type: 'password', name: 'code' }));
  const plate = capitals(env.input({ type: 'text', name: 'plate' }));
  const type = loadTypeTool(env, {
    '#ccnum': fields['cc-number'], '#cvc': fields['cc-csc'], '#name': fields['cc-name'], '#user': user, '#pw': password, '#pin': rejecting,
    '#code': code, '#plate': plate,
  });
  const secrets = /4111|"737|737"|Typed-By|Kept-Secret/;
  const card = await type({ selector: '#ccnum', text: 'x', clear_first: false });
  const cardOut = registry.scrub(41, card);
  check(card.success === true && fields['cc-number'].value === CARD_NUMBER + 'x', 'appending to a filled card number still types');
  check(cardOut.actualValue === '[hidden]x' && cardOut.elementInfo.previousValue === '[hidden]' && !secrets.test(JSON.stringify(cardOut)),
    'what comes back, once scrubbed, shows the number as [hidden] and only the character typed');
  const cvc = registry.scrub(41, await type({ selector: '#cvc', text: '', clear_first: false }));
  check(!secrets.test(JSON.stringify(cvc)), 'nor the security code, a whole short value');
  const typed = await type({ selector: '#pw', text: 'x', clear_first: false });
  check(typed.success === true && typed.actualValue === '[hidden]' && !secrets.test(JSON.stringify(typed)),
    'a password box reports [hidden] in the content script itself, a password the user typed included');
  const refused = await type({ selector: '#pin', text: 'x', clear_first: false });
  check(refused.success === false && refused.actualValue === '[hidden]' && refused.expectedValue === '[hidden]'
      && !secrets.test(JSON.stringify(refused)), 'and so does a password box that refused the text, expected text included');
  const rewritten = await type({ selector: '#code', text: 'ab12' });
  const shown = await type({ selector: '#plate', text: 'ab12' });
  check(shown.success === true && shown.actualValue === 'AB12' && /reformatted/.test(shown.note || ''),
    'an ordinary field the page rewrote counts as typed, and shows what it holds');
  check(code.value === 'AB12' && rewritten.success === false && rewritten.outcome === 'unknown' && rewritten.actualValue === '[hidden]'
      && !JSON.stringify(rewritten).includes('AB12'), 'a password box the page rewrote does not: what it holds cannot be shown, so nothing is confirmed');
  const name = registry.scrub(41, await type({ selector: '#name', text: ' Jr', clear_first: false }));
  check(name.success === true && name.actualValue === 'Ann Lee Jr' && name.elementInfo.previousValue === 'Ann Lee',
    'an ordinary field (the cardholder name) still reports its text');
}

// ---- change reports ------------------------------------------------------------------

function harvestSource() {
  const start = DISPATCHER.indexOf('function _fsbHarvestStartInPage(');
  const stop = DISPATCHER.indexOf('function _fsbHarvestStopInPage(');
  return DISPATCHER.slice(start, DISPATCHER.indexOf('\n// Page-context harvest stop', start))
    + DISPATCHER.slice(stop, DISPATCHER.indexOf('\n// Wait for DOM-stable', stop));
}

// The page-world halves of MCP's change report (mcp-tool-dispatcher.js), run
// over a small page, then the report built from what they return
// (utils/action-verification.js) and scrubbed, as the bridge does.
async function checkChangeReport() {
  console.log('\n--- change reports carry no filled value ---');
  const field = (attrs, value, dots) => ({
    tagName: 'INPUT',
    type: attrs.type || 'text',
    id: attrs.id,
    name: '',
    value,
    textContent: '',
    className: '',
    offsetWidth: 100,
    style: { getPropertyValue: (name) => (dots && name === '-webkit-text-security' ? 'disc' : '') },
    getAttribute: (name) => (name === 'id' ? attrs.id : null),
  });
  const card = field({ id: 'ccnum' }, CARD_NUMBER, false);
  const password = field({ id: 'pw', type: 'password' }, PASSWORD, false);
  const pin = field({ id: 'pin' }, '4321', true);
  const name = field({ id: 'ccname' }, 'Ann Lee', false);
  const inputs = [card, password, pin, name];
  const observers = [];
  const root = { tagName: 'FORM', className: '', textContent: '', parentElement: null, getAttribute: () => null };
  const context = {
    window: { location: { href: 'https://shop.test/checkout' } },
    document: {
      documentElement: root, title: 'Checkout', activeElement: null,
      querySelector: () => null, querySelectorAll: (selector) => (selector === '*' ? [] : inputs),
    },
    MutationObserver: class { constructor(callback) { this.callback = callback; observers.push(this); } observe() {} disconnect() {} },
    Date, String,
    setTimeout: () => ({}), clearTimeout() {},
  };
  const page = vm.runInNewContext(`${harvestSource()}\n({ start: _fsbHarvestStartInPage, stop: _fsbHarvestStopInPage })`, context);
  const started = page.start(null, 't', Date.now() + 1000);
  card.value += 'x';
  password.value += 'x';
  name.value += ' Jr';
  observers[0].callback([
    { type: 'attributes', attributeName: 'value', oldValue: PASSWORD, target: password },
    { type: 'attributes', attributeName: 'data-value', oldValue: CARD_NUMBER, target: card },
    { type: 'attributes', attributeName: 'class', oldValue: 'empty', target: password },
  ]);
  const stopped = page.stop('t');
  check(started.ok && started.beforeState.inputValues.pw === '[hidden]' && started.beforeState.inputValues.pin === '[hidden]'
      && started.beforeState.inputValues.ccname === 'Ann Lee', 'in the page, a password box and a field drawn as dots read as [hidden]; the name as it is');
  const old = stopped.mutations.map((record) => record.oldValue);
  check(old[0] === '[hidden]' && old[2] === 'empty', "a password box's mirrored value attribute loses its earlier value; its class keeps it");
  const { buildChangeReport } = require('../extension/utils/action-verification.js');
  const { registry } = makeRegistry();
  registry.note(41, [CARD_NUMBER, PASSWORD]);
  const report = registry.scrub(null, buildChangeReport(started.beforeState, stopped.afterState, stopped.mutations, { settleMs: 0 }));
  check(!/4111|Sup3r|Passw0rd/.test(JSON.stringify(report)) && report.inputs_changed.ccname && report.inputs_changed.ccnum
      && report.inputs_changed.ccnum.before === '[hidden]' && report.inputs_changed.ccnum.after === '[hidden]x',
  'scrubbed, the report the agent reads holds no filled value, in a field FSB does not see as secret too, and still shows the changes');
}

function checkActionStates() {
  console.log("\n--- a click's result carries no filled value ---");
  const env = makeContentContext();
  const fields = { card: env.input({ type: 'text', name: 'cardnumber' }), pw: env.input({ type: 'password', name: 'password' }), name: env.input({ type: 'text', name: 'ccname' }) };
  fields.card.value = CARD_NUMBER;
  fields.pw.value = PASSWORD;
  fields.name.value = 'Ann Lee';
  const source = ACTIONS.slice(ACTIONS.indexOf('// ACTION VERIFICATION UTILITIES'), ACTIONS.indexOf('function diagnoseElementFailure('));
  Object.assign(env.context, {
    getComputedStyle: () => ({ display: 'block', visibility: 'visible', opacity: '1' }),
    CSS: { escape: (value) => String(value) },
  });
  Object.assign(env.context.document, { activeElement: { tagName: 'INPUT' }, querySelector: () => null });
  env.context.document.body.innerText = 'Checkout';
  env.context.window.location.href = 'https://example.com/checkout';
  env.FSB.getClassName = () => '';
  for (const field of Object.values(fields)) {
    Object.assign(field, { isConnected: true, innerText: '', textContent: '', isContentEditable: false, nextElementSibling: null, querySelector: () => null });
  }
  const states = vm.runInNewContext(`${source}\n({ captureActionState, verifyActionEffect })`, env.context, { filename: 'content/actions.js' });
  const preType = states.captureActionState(fields.pw, 'type');
  fields.pw.value += 'x';
  const typedState = states.captureActionState(fields.pw, 'type');
  const typed = states.verifyActionEffect(preType, typedState, 'type');
  check(typed.changes.valueChanged === true && typed.verified === true && typedState.element.value === '[hidden]',
    'typing into a password box still verifies (the real values are compared inside the content script), and its state shows [hidden]');
  const { registry } = makeRegistry();
  registry.note(41, CARD_NUMBER);
  const preCard = states.captureActionState(fields.card, 'click');
  const clicked = registry.scrub(41, { preState: preCard, verification: states.verifyActionEffect(preCard, states.captureActionState(fields.card, 'click'), 'click') });
  check(preCard.element.value === CARD_NUMBER && clicked.preState.element.value === '[hidden]' && !JSON.stringify(clicked).includes(CARD_NUMBER),
    'a filled card number in a text field: the click result, scrubbed in the worker, shows it as [hidden]');
  check(states.captureActionState(fields.name, 'click').element.value === 'Ann Lee', 'an ordinary field keeps its value in the state');
}

// ---- type_text on a filled field ---------------------------------------------------

// The type tool from actions.js, run over the small field model with the
// real utils.js helpers, so it sees fields as FSB's other reads do.
function loadTypeTool(env, bySelector) {
  for (const element of Object.values(bySelector)) {
    element.click = () => {};
    element.getRootNode = () => ({ activeElement: element });
  }
  Object.assign(env.FSB, {
    sessionId: 'test',
    querySelectorWithShadow: (selector) => bySelector[selector] || null,
    smartEnsureReady: async () => ({ ready: true }),
    isCanvasBasedEditor: () => false,
    detectCodeEditor: () => ({ isCodeEditor: false }),
    getClassName: () => '',
    openOrClosedShadowRoot: () => null,
  });
  Object.assign(env.context.window.location, { hostname: 'example.com', pathname: '/checkout' });
  Object.assign(env.context, {
    logger: { logActionExecution() {}, debug() {}, warn() {}, error() {} },
    KeyboardEvent: class KeyboardEvent { constructor(type, options) { this.type = type; Object.assign(this, options); } },
    waitForStability: async () => {},
    waitForPageStability: async () => {},
    captureActionState: () => ({}),
    verifyActionEffect: () => ({ verified: true, changes: {} }),
    captureElementDetails: () => ({}),
    actionRecorder: { record() {} },
    fsbEffectReached: () => true,
    fsbAwaitLateEffect: async () => false,
    cdpRefusedBeforeInput: () => null,
  });
  const helpers = ACTIONS.slice(ACTIONS.indexOf('  function normalizeEditorText('), ACTIONS.indexOf('// COORDINATE FALLBACK UTILITIES'));
  const method = ACTIONS.slice(ACTIONS.indexOf('  type: async (params) => {'),
    ACTIONS.indexOf('  // Press Enter key on an element with verification'));
  return vm.runInNewContext(`${helpers}\n({${method}}).type`, env.context, { filename: 'content/actions.js' });
}


function checkHiddenOnBothSides() {
  console.log('\n--- a field hidden on one side of a change report is hidden on both ---');
  const { buildChangeReport } = require('../extension/utils/action-verification.js');
  const changes = (before, after) => buildChangeReport({ url: 'u', inputValues: before }, { url: 'u', inputValues: after }, [], {}).inputs_changed;
  check(!changes({ pw: '[hidden]' }, { pw: 'Sup3r-Secret-Passw0rd!' }).pw, 'a field that turned readable after reading as [hidden] is not reported with its value');
  check(!changes({ pw: 'Typed-By-User-Pw9' }, { pw: '[hidden]' }).pw, 'nor one that turned hidden, with its value before');
  const first = changes({ pw: '' }, { pw: '[hidden]' }).pw;
  check(first && first.before === '' && first.after === '[hidden]', 'an empty field that now holds a secret still shows the change');
  const plain = changes({ name: 'Ann' }, { name: 'Ann Lee' }).name;
  check(plain && plain.before === 'Ann' && plain.after === 'Ann Lee', 'an ordinary field still shows its change');

  class HTMLInputElement extends FakeElement {
    get value() { return this._value || ''; }
    set value(next) { this._value = String(next); }
    get type() { return (this.getAttribute('type') || 'text').toLowerCase(); }
    get id() { return this.getAttribute('id') || ''; }
    get name() { return ''; }
  }
  const box = new HTMLInputElement({ type: 'password', id: 'pw' }, null, 'input');
  box.value = 'Typed-By-User-Pw9';
  box.className = '';
  box.textContent = '';
  const window = { location: { href: 'https://example.com/signup' }, __FSB_SKIP_INIT__: false };
  const context = vm.createContext({
    window,
    document: {
      documentElement: { tagName: 'HTML', className: '', textContent: '', parentElement: null, getAttribute: () => null },
      title: 'Sign up', activeElement: null,
      querySelector: () => null, querySelectorAll: (selector) => (selector === '*' ? [] : [box]),
    },
    MutationObserver: class { observe() {} disconnect() {} },
    HTMLInputElement, HTMLTextAreaElement: HTMLInputElement, Date, String, console,
    setTimeout: () => ({}), clearTimeout() {},
  });
  const harvest = vm.runInContext(`${harvestSource()}\n({ start: _fsbHarvestStartInPage, stop: _fsbHarvestStopInPage })`, context);
  const started = harvest.start(null, 't', Date.now() + 1000);
  box.setAttribute('type', 'text');
  const stopped = harvest.stop('t');
  const report = buildChangeReport(started.beforeState, stopped.afterState, stopped.mutations, {});
  check(started.beforeState.inputValues.pw === '[hidden]' && stopped.afterState.inputValues.pw === 'Typed-By-User-Pw9' && !report.inputs_changed.pw,
    'with no content script loaded, a password box the page turns into a text field mid-action is still left out of the report');
}

// ---- mirrored attributes and copied HTML ------------------------------------------

// A small element tree that serialises as Chrome does: attributes in order,
// values in double quotes with & and " escaped, inputs as void elements.
class HtmlNode {
  constructor(tagName, attrs, children) {
    this.tagName = String(tagName).toUpperCase();
    this.attributes = Object.entries(attrs || {}).map(([name, value]) => ({ name, value: String(value) }));
    this.children = children || [];
    this._value = undefined;
  }
  getAttribute(name) {
    const found = this.attributes.find((attribute) => attribute.name === String(name).toLowerCase());
    return found ? found.value : null;
  }
  setAttribute(name, value) {
    const found = this.attributes.find((attribute) => attribute.name === String(name).toLowerCase());
    if (found) found.value = String(value);
    else this.attributes.push({ name: String(name).toLowerCase(), value: String(value) });
  }
  get value() { return this._value !== undefined ? this._value : (this.getAttribute('value') || ''); }
  set value(next) { this._value = String(next); }
  get type() { return (this.getAttribute('type') || 'text').toLowerCase(); }
  querySelectorAll(selector) {
    if (selector !== 'input') throw new Error('unexpected selector ' + selector);
    const found = [];
    const walk = (node) => node.children.forEach((child) => {
      if (child.tagName === 'INPUT') found.push(child);
      walk(child);
    });
    walk(this);
    return found;
  }
  get outerHTML() {
    const tag = this.tagName.toLowerCase();
    const attrs = this.attributes.map((a) => ` ${a.name}="${a.value.replace(/&/g, '&amp;').replace(/"/g, '&quot;')}"`).join('');
    if (tag === 'input') return `<${tag}${attrs}>`;
    return `<${tag}${attrs}>${this.children.map((child) => child.outerHTML).join('')}</${tag}>`;
  }
}

function copyNode(node) {
  const copy = new HtmlNode(node.tagName, {}, node.children.map(copyNode));
  copy.attributes = node.attributes.map((attribute) => ({ name: attribute.name, value: attribute.value }));
  copy._value = node._value;
  return copy;
}

function makeHtmlContext(options) {
  const imports = [];
  const document = {
    body: {},
    documentElement: {},
    querySelectorAll: () => [],
    implementation: {
      createHTMLDocument() {
        return {
          importNode(node, deep) {
            imports.push(deep);
            if (options && options.failImport) throw new Error('no copy');
            return copyNode(node);
          },
        };
      },
    },
  };
  const env = makeContentContext({ document });
  return Object.assign(env, { imports });
}

// A React-style login form: the value attribute follows what is typed.
function reactLogin(FSB, password) {
  const email = new HtmlNode('input', { type: 'email', name: 'email', value: 'ann@example.com' });
  email.value = 'ann@example.com';
  const pass = new HtmlNode('input', { type: 'password', name: 'password', value: password, 'data-value': password });
  pass.value = password;
  const button = new HtmlNode('button', { type: 'submit' }, []);
  const form = new HtmlNode('form', { id: 'login' }, [new HtmlNode('div', {}, [email]), new HtmlNode('div', {}, [pass]), button]);
  return { form, email, pass };
}

function checkMirroredAttributes() {
  console.log('\n--- attributes and HTML a page mirrored a secret into ---');
  const SECRET = 'Tr41l&"walnut';
  {
    const env = makeHtmlContext();
    const { FSB, imports } = env;
    const { form, email, pass } = reactLogin(FSB, SECRET);
    check(FSB.readableAttribute(pass, 'value', SECRET) === '[hidden]' && FSB.readableAttribute(pass, 'VALUE', SECRET) === '[hidden]',
      'a password box\'s mirrored value attribute reads as [hidden]');
    check(FSB.readableAttribute(pass, 'data-value', SECRET) === '[hidden]' && FSB.readableAttribute(pass, 'name', 'password') === 'password',
      'so does any attribute holding its value; others read as they are');
    check(FSB.readableAttribute(email, 'value', 'ann@example.com') === 'ann@example.com', 'an ordinary field keeps its value attribute');
    const html = FSB.secretSafeOuterHTML(form);
    const escaped = SECRET.replace(/&/g, '&amp;').replace(/"/g, '&quot;');
    check(!html.includes(escaped) && !html.includes('walnut') && (html.match(/\svalue="\[hidden\]"/g) || []).length === 1
        && html.includes('data-value="[hidden]"'), 'the form\'s HTML carries [hidden] in place of the mirrored password');
    check(html.includes('value="ann@example.com"') && html.includes('name="password"') && html.startsWith('<form id="login">'),
      'and everything else as it was');
    check(pass.getAttribute('value') === SECRET && pass.getAttribute('data-value') === SECRET, 'the page\'s own field is left as it was');
    check(imports.length === 1 && imports[0] === true, 'the copy is made in a document of its own');
    check(FSB.secretSafeOuterHTML(pass) === '<input type="password" name="password" value="[hidden]" data-value="[hidden]">',
      'the field\'s own HTML hides it too');
    const plainForm = new HtmlNode('form', {}, [new HtmlNode('input', { type: 'text', value: 'hello' })]);
    const before = imports.length;
    check(FSB.secretSafeOuterHTML(plainForm) === plainForm.outerHTML && imports.length === before,
      'HTML with no secret in it is returned as it is, with no copy made');
  }
  {
    // A card number FSB filled into a text field that mirrors it: the
    // content script copies the field as it is, and the worker scrubs the
    // number out of the copy by value.
    const env = makeHtmlContext();
    const card = new HtmlNode('input', { type: 'text', name: 'cardnumber', value: CARD_NUMBER });
    card.value = CARD_NUMBER;
    const box = new HtmlNode('div', { class: 'pay' }, [card]);
    const { registry } = makeRegistry();
    registry.note(41, CARD_NUMBER);
    const html = env.FSB.secretSafeOuterHTML(box);
    check(html.includes(CARD_NUMBER) && registry.scrub(41, { html }).html === '<div class="pay"><input type="text" name="cardnumber" value="[hidden]"></div>',
      'a card field mirroring its filled number: the HTML FSB returns carries [hidden] once scrubbed');
  }
  {
    const env = makeHtmlContext({ failImport: true });
    const { form } = reactLogin(env.FSB, SECRET);
    const html = env.FSB.secretSafeOuterHTML(form);
    check(!html.includes('walnut') && !html.includes('ann@example.com') && html.includes('data-value="[hidden]"')
        && html.includes(' name="password" value="[hidden]"'),
      'if no copy can be made, every value attribute, and whatever else holds the secret, is hidden');
  }

  console.log('\n--- triggers ---');
  {
    const env = makeHtmlContext();
    const { pass, email } = reactLogin(env.FSB, SECRET);
    const sandbox = env.context;
    sandbox.module = { exports: {} };
    sandbox.MutationObserver = class { observe() {} disconnect() {} };
    sandbox.window.addEventListener = () => {};
    vm.runInNewContext(read('extension/content/trigger-observe.js'), sandbox, { filename: 'content/trigger-observe.js' });
    const observe = sandbox.module.exports;
    check(observe.readValue(pass, 'text').text === '[hidden]' && observe.readValue(pass, 'attribute', 'value').text === '[hidden]',
      'a trigger on a secret field reports [hidden], for its value and its value attribute');
    check(observe.readValue(email, 'text').text === 'ann@example.com', 'a trigger on an ordinary field reports its value');
  }
}

// ---- 3. dom-analysis.js ------------------------------------------------------------

function checkDomAnalysis() {
  console.log('\n--- FSB\'s page snapshots ---');
  const fnSource = (name) => {
    const start = DOM_ANALYSIS.indexOf(`  function ${name}(`);
    const end = DOM_ANALYSIS.indexOf('\n  }\n', start) + 4;
    return start >= 0 ? DOM_ANALYSIS.slice(start, end) : '';
  };
  const helperSources = ['readableValue', 'readableAttribute', 'secretSafeOuterHTML'].map(fnSource);
  const helpers = helperSources.join('\n');
  const loadHelpers = (context) => vm.runInNewContext(
    `(function () { ${helpers}\n return { readableValue, readableAttribute, secretSafeOuterHTML }; })()`, context);
  const withGuard = makeContentContext();
  const secret = withGuard.input({ type: 'text' });
  secret.value = '4321';
  secret.style.setProperty('-webkit-text-security', 'disc');
  check(loadHelpers(withGuard.context).readableValue(secret) === '[hidden]', 'the snapshot helper asks the content script (a field drawn as dots)');
  const fallback = loadHelpers({ FSB: {} });
  check(fallback.readableValue({ type: 'password', value: 'hunter2' }) === '[hidden]' && fallback.readableValue({ type: 'text', value: 'a' }) === 'a',
    'without the guard it still hides password boxes');
  check(fallback.readableAttribute({ type: 'password' }, 'value', 'hunter2') === '[hidden]'
      && fallback.secretSafeOuterHTML({ outerHTML: '<input type="password" value="hunter2">' }) === '<input type="password" value="[hidden]">',
    'and their value attributes, in attributes and HTML');

  // The snapshot code itself, run on a React-style form after a fill.
  const env = makeHtmlContext();
  const { form, pass, email } = reactLogin(env.FSB, 'hunter2-react');
  const guard = loadHelpers(env.context);
  const attributeStart = DOM_ANALYSIS.indexOf('        // Add attributes\n        if (includeAllAttributes) {');
  const attributeBlock = DOM_ANALYSIS.slice(attributeStart, DOM_ANALYSIS.indexOf('        // Form relationships', attributeStart));
  const copyAttributes = vm.runInNewContext(`(function (node, includeAllAttributes, readableAttribute) {
    const elementData = { attributes: {}, dataAttributes: {} };
    ${attributeBlock}
    return elementData;
  })`, {});
  const listed = copyAttributes(pass, false, guard.readableAttribute);
  const everything = copyAttributes(pass, true, guard.readableAttribute);
  check(attributeStart > 0 && listed.attributes.value === '[hidden]' && listed.attributes.name === 'password',
    'get_dom_snapshot\'s attributes show [hidden] for a mirrored password');
  check(everything.attributes.value === '[hidden]' && everything.dataAttributes['data-value'] === '[hidden]'
      && !JSON.stringify(everything).includes('hunter2-react'), 'with every attribute copied too, data-* included');
  check(copyAttributes(email, false, guard.readableAttribute).attributes.value === 'ann@example.com', 'an ordinary field keeps its value attribute');

  const formsStart = DOM_ANALYSIS.indexOf('(() => {\n          let html = secretSafeOuterHTML(form);');
  const formsCode = DOM_ANALYSIS.slice(formsStart, DOM_ANALYSIS.indexOf('})()', formsStart) + 4);
  const formHtml = vm.runInNewContext(`(function (form, secretSafeOuterHTML) { return ${formsCode}; })`, {})(form, guard.secretSafeOuterHTML);
  check(formsStart > 0 && !formHtml.includes('hunter2-react') && formHtml.includes('value="[hidden]"'),
    'the page context\'s form HTML shows [hidden] in place of the mirrored password');

  const relevantStart = DOM_ANALYSIS.indexOf('          let elementHTML = secretSafeOuterHTML(element);');
  const relevantCode = DOM_ANALYSIS.slice(relevantStart, DOM_ANALYSIS.indexOf('          // PERFORMANCE FIX', relevantStart));
  const elementHtml = vm.runInNewContext(`(function (element, secretSafeOuterHTML) { ${relevantCode}\n return elementHTML; })`, {})(pass, guard.secretSafeOuterHTML);
  check(relevantStart > 0 && elementHtml === '<input type="password" name="password" value="[hidden]">',
    'so does the HTML of each relevant element (data-* stripped as before)');

  check(DOM_ANALYSIS.includes('          value: readableValue(field)')
      && /const shownValue = String\(readableValue\(node\)\);\n\s+const truncVal = shownValue\.length > 40/.test(DOM_ANALYSIS)
      && DOM_ANALYSIS.includes("          elementData.value = readableValue(node) || '';"),
  'the forms, the snapshot\'s "= value" and each element\'s value all read through it');
  check(!/field\.type === 'password' \? '\[hidden\]' : field\.value/.test(DOM_ANALYSIS)
      && !/const truncVal = node\.value\.length > 40/.test(DOM_ANALYSIS)
      && !/elementData\.value = node\.value \|\| ''/.test(DOM_ANALYSIS), 'no raw value read is left at those places');
  const outsideHelpers = helperSources.reduce((source, helper) => source.replace(helper, ''), DOM_ANALYSIS);
  check(!/\.outerHTML\b/.test(outsideHelpers) && (outsideHelpers.match(/secretSafeOuterHTML\((element|form|h)\)/g) || []).length === 3,
    'every HTML copy (relevant elements, forms, headings) goes through secretSafeOuterHTML');
  check(!/attributes\[[a-z.]+\] = (attr\.value|node\.getAttribute\(attr\))/.test(outsideHelpers)
      && (DOM_ANALYSIS.match(/readableAttribute\(node, attr/g) || []).length === 3,
    'every attribute copy (listed, all, overlay options) goes through readableAttribute');

  // The snapshot's own value line on a checkout page whose fields have
  // <label for> (so the field is its own line), and on a long password the
  // page's Show button turned into text, then scrubbed as it leaves.
  const valueStart = DOM_ANALYSIS.indexOf('    // Form values for inputs/selects');
  const valueBlock = DOM_ANALYSIS.slice(valueStart, DOM_ANALYSIS.indexOf("    if (tag === 'select' && node.value) {", valueStart));
  const valueLine = vm.runInNewContext(`(function (node, readableValue) { const tag = 'input'; const parts = ['e5: textbox "CVC"']; ${valueBlock}\n return parts.join(' '); })`, {});
  const shown = (value) => valueLine({ value, type: 'text', dataset: {} }, (node) => node.value);
  const { registry } = makeRegistry();
  registry.note(5, [CVV, LONG_PASSWORD, CARD_NUMBER]);
  check(valueStart > 0 && shown(CVV) === 'e5: textbox "CVC" = "737"' && registry.scrub(5, shown(CVV)) === 'e5: textbox "CVC" = "[hidden]"',
    'a label-for CVC field\'s snapshot line `= "737"` leaves FSB as `= "[hidden]"`');
  check(shown(LONG_PASSWORD).endsWith('= "' + LONG_PASSWORD.slice(0, 37) + '..."') && registry.scrub(5, shown(LONG_PASSWORD)) === 'e5: textbox "CVC" = "[hidden]..."',
    'a long password the snapshot cuts to 37 characters leaves FSB as [hidden]');
  check(registry.scrub(5, shown('1')) === 'e5: textbox "CVC" = "1"' && registry.scrub(5, shown('$737.00')) === 'e5: textbox "CVC" = "$737.00"',
    'a field holding other text, or a price with the code\'s digits, reads as it is');
}


// ---- 6. vault_sheet_open --------------------------------------------------------------

async function checkSheetGuard() {
  console.log('\n--- while the vault sheet asks, nothing clicks, types or captures there ---');
  const h = makeHarness();
  check(h.fill.sheetGuard(h.TAB, 'click', false) === null, 'with no sheet open, nothing is refused');
  const pending = h.fillLogin();
  await idle();
  const refused = (tool, readOnly) => plain(h.fill.sheetGuard(h.TAB, tool, readOnly));
  for (const tool of ['click', 'click_at', 'type_text', 'insert_text', 'press_key', 'press_enter', 'execute_js', 'navigate', 'drag', 'scroll_at']) {
    const out = refused(tool, false);
    check(out && out.success === false && out.errorCode === 'vault_sheet_open', `${tool} is refused with vault_sheet_open`);
  }
  check(refused('capture_screenshot', true).errorCode === 'vault_sheet_open', 'capture_screenshot is refused although it only reads');
  check(h.fill.sheetGuard(h.TAB, 'read_page', true) === null && h.fill.sheetGuard(h.TAB, 'get_dom_snapshot', true) === null,
    'read-only tools still work: the sheet is an extension frame they cannot read');
  check(h.fill.sheetGuard(7, 'click', false) === null, 'other tabs are left alone');
  check(h.fill.sheetOpenOn(h.TAB) === true && !JSON.stringify(refused('click', false)).match(/example\.com|nonce|requestId/),
    'the refusal names no site, request or nonce');
  // A wire verb is judged as the tool it names (the bridge passes the
  // tool's own name and read-only flag).
  const { getToolByNameOrVerb } = require('../extension/ai/tool-definitions.js');
  const verbTool = getToolByNameOrVerb('cdpCaptureScreenshot');
  check(verbTool && verbTool.name === 'capture_screenshot' && verbTool._readOnly === true
      && refused(verbTool.name, verbTool._readOnly === true).errorCode === 'vault_sheet_open'
      && /capture_screenshot waits until they answer/.test(refused(verbTool.name, true).error),
  'cdpCaptureScreenshot is capture_screenshot to the guard, and refused by that name');

  // The capture_screenshot route in the dispatcher.
  const savedGlobals = { chrome: global.chrome, resolveAgentTabOrError: global.resolveAgentTabOrError, fsbVaultFill: global.fsbVaultFill, FsbScreenshotCapture: global.FsbScreenshotCapture };
  global.chrome = {
    storage: { local: { get(_key, callback) { callback({}); } }, onChanged: { addListener() {} } },
    tabs: { async get(tabId) { return { id: tabId, url: 'https://example.com/login' }; }, async query() { return []; } },
  };
  global.resolveAgentTabOrError = async () => ({ tabId: h.TAB, ownershipToken: null, skipGate: true });
  global.fsbVaultFill = h.fill;
  let captures = 0;
  global.FsbScreenshotCapture = { async capture() { captures += 1; return { success: true, image_data: 'x', metadata: {} }; } };
  const dispatcher = require('../extension/ws/mcp-tool-dispatcher.js');
  const shot = plain(await dispatcher.dispatchMcpMessageRoute({ type: 'mcp:capture-screenshot', payload: { agentId: 'agent-1' } }));
  check(shot.errorCode === 'vault_sheet_open' && captures === 0, 'the capture_screenshot route refuses the tab while the sheet asks');

  // run_task: autopilot would click and type on the tab.
  let automations = 0;
  savedGlobals.handleStartAutomation = global.handleStartAutomation;
  global.handleStartAutomation = (_request, _sender, respond) => { automations += 1; respond({ success: true, sessionId: 's1' }); };
  const activeTabClient = { async _getActiveTab() { return { id: h.TAB, url: 'https://example.com/login' }; } };
  const task = plain(await dispatcher.dispatchMcpMessageRoute({ type: 'mcp:start-automation', payload: { task: 'sign in' }, client: activeTabClient }));
  check(task.errorCode === 'vault_sheet_open' && automations === 0 && /run_task waits/.test(task.error),
    'run_task on the tab is refused while the sheet asks');

  // Capabilities: one that writes acts as the user; one that reads may run.
  let invokes = 0;
  let sideEffect = 'write';
  savedGlobals.FsbCapabilityRouter = global.FsbCapabilityRouter;
  savedGlobals.FsbCapabilityCatalog = global.FsbCapabilityCatalog;
  global.FsbCapabilityRouter = { async invoke() { invokes += 1; return { success: true }; } };
  global.FsbCapabilityCatalog = { resolve: () => ({ tier: 'T1a', descriptor: { sideEffectClass: sideEffect, service: 'example' } }) };
  const invoke = () => dispatcher.dispatchMcpMessageRoute({ type: 'mcp:capabilities-invoke', payload: { slug: 'example.post', tab_id: h.TAB, params: {} } }).then(plain);
  const writes = await invoke();
  check(writes.errorCode === 'vault_sheet_open' && invokes === 0, 'a capability that writes is refused while the sheet asks');
  sideEffect = 'read';
  const reads = await invoke();
  check(reads.success === true && invokes === 1, 'a capability that only reads still runs');
  sideEffect = 'write';

  // Autopilot: a run going on the tab, or started there before the sheet
  // opened, goes through ai/tool-executor.js executeTool, as
  // ai/loop-tools.js calls it. It may not click, type or capture there
  // either, or a run could approve the sheet for the user.
  const pageMessages = [];
  const cdpCalls = [];
  global.chrome.tabs.sendMessage = async (_tabId, message) => { pageMessages.push(message); return { success: true }; };
  const { executeTool } = require('../extension/ai/tool-executor.js');
  const autopilot = (name, args) => executeTool(name, args || {}, h.TAB, {
    cdpHandler: async (verb) => { cdpCalls.push(verb); return { success: true }; },
    dataHandler: async () => ({ success: true }),
  }).then(plain);
  for (const [name, args] of [['click_at', { x: 1184, y: 183 }], ['click', { selector: '#cardGo' }], ['type_text', { selector: '#pin', text: '1' }],
    ['press_key', { key: 'Enter' }], ['execute_js', { code: '1' }], ['capture_screenshot', { include_fsb_overlays: true }]]) {
    const out = await autopilot(name, args);
    check(out.success === false && out.hadEffect === false && out.result && out.result.errorCode === 'vault_sheet_open',
      `autopilot's ${name} is refused with vault_sheet_open`);
  }
  check(pageMessages.length === 0 && cdpCalls.length === 0, 'and none of them reached the page or the debugger');
  const autopilotWrite = await autopilot('invoke_capability', { slug: 'example.post', params: {} });
  check(autopilotWrite.result && autopilotWrite.result.errorCode === 'vault_sheet_open' && invokes === 1,
    "autopilot's capability that writes is refused too");
  const autopilotCard = await autopilot('fill_payment_method', { paymentMethodId: 'a'.repeat(32) });
  check(autopilotCard.result && autopilotCard.result.errorCode === 'vault_sheet_open', "so is autopilot's card fill on that tab");
  const autopilotRead = await autopilot('read_page', {});
  check(autopilotRead.success === true && pageMessages.length === 1, 'autopilot can still read the page');

  const sheet = h.openSheet();
  await sheet.ready();
  const busy = h.hold('status');
  await sheet.post({ type: 'submit', username: 'ann', password: 'pw-1', save: true });
  check(refused('click', false).errorCode === 'vault_sheet_open', 'the guard holds while a step of the ask is working');
  busy();
  await idle();
  await sheet.post({ type: 'not_now' });
  await pending;
  check(h.fill.sheetGuard(h.TAB, 'click', false) === null && h.fill.sheetOpenOn(h.TAB) === false, 'once the ask ends, the guard lifts');
  const after = plain(await dispatcher.dispatchMcpMessageRoute({ type: 'mcp:capture-screenshot', payload: { agentId: 'agent-1' } }));
  check(after.success === true && captures === 1, 'and screenshots work again');
  const taskAfter = plain(await dispatcher.dispatchMcpMessageRoute({ type: 'mcp:start-automation', payload: { task: 'sign in' }, client: activeTabClient }));
  const writesAfter = await invoke();
  check(taskAfter.success === true && automations === 1 && writesAfter.success === true && invokes === 2,
    'and so do run_task and capabilities that write');
  const autopilotAfter = await autopilot('click_at', { x: 1184, y: 183 });
  check(autopilotAfter.success === true && cdpCalls.length === 1, "and autopilot's clicks");
  Object.assign(global, savedGlobals);

  // The action path in mcp-bridge-client.js: refused after the tab is
  // resolved, before the visual-session tick and before anything runs.
  const action = BRIDGE.slice(BRIDGE.indexOf('  async _handleExecuteAction(payload) {'));
  const guardAt = action.indexOf('vaultFill.sheetGuard(tabId, toolDef.name, toolDef._readOnly === true)');
  check(guardAt > action.indexOf('const tab = { id: tabId };') && guardAt < action.indexOf('await this._recordVisualSessionTickIfPresent(tabId, agentId, payload);')
      && guardAt < action.indexOf('const rawExecuteFn = async () => {') && action.indexOf('if (sheetRefusal) return sheetRefusal;') > guardAt,
  'manual tools on the tab are refused right after the tab is resolved, before they run');
  check(guardAt > 0 && /const vaultFill = typeof globalThis !== 'undefined' \? globalThis\.fsbVaultFill : null;/.test(action.slice(0, guardAt))
      && !action.slice(0, action.indexOf('if (sheetRefusal) return sheetRefusal;')).includes('sheetGuard(tabId, toolName'),
  'the guard is the fill layer\'s, told the tool\'s own name and whether it only reads');
  const route = DISPATCHER.slice(DISPATCHER.indexOf('async function handleCaptureScreenshotMessageRoute('));
  const routeGuard = route.indexOf("vaultSheetRefusal(resolved.tabId, 'capture_screenshot', true)");
  check(routeGuard > 0 && routeGuard < route.indexOf('return engine.capture(payload, resolved.tabId);'),
    'the screenshot route asks the guard before it captures');
}

let finished = false;
process.on('exit', (code) => {
  if (finished || code !== 0) return;
  console.error('  FAIL: the run stopped before its last check');
  process.exitCode = 1;
});

async function run() {
  checkScrubRules();
  checkScrubForms();
  checkRecordingScrub();
  checkRegistryLifetime();
  await checkFillsNoteSecrets();
  await checkEgressPaths();
  await checkCaptureMasking();
  await checkCaptureText();
  await checkRegistryKeepsShownValues();
  await checkAttributeRefusal();
  await checkSelection();
  await checkProbeScenarios();
  checkContentReads();
  await checkFills();
  checkGetReads();
  await checkTypeReadBack();
  await checkChangeReport();
  checkActionStates();
  checkHiddenOnBothSides();
  checkMirroredAttributes();
  checkDomAnalysis();
  await checkSheetGuard();
  finished = true;
  console.log(`\nvault-read-guard: ${passed} passed, ${failed} failed`);
  process.exit(failed > 0 ? 1 : 0);
}

run().catch((error) => {
  console.error(error);
  process.exit(1);
});
