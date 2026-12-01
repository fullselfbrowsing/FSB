'use strict';

/**
 * The read-back guard around vault fills.
 *
 *   1. extension/content/utils.js: fields FSB filled with a secret, and
 *      every password box, read as '[hidden]' in FSB's own reads; filled
 *      code, card-number and security-code fields are drawn as dots
 *      (-webkit-text-security), so a screenshot shows none of them. Pages
 *      that mirror what is typed into a field's value attribute (React
 *      does, password boxes included) get that attribute, and any other
 *      that holds the value, hidden in attributes and HTML FSB copies.
 *   2. extension/content/actions.js: the login and card fills mark what they
 *      filled (password, one-time code, card number, security code) and
 *      draw every one of them as dots, password boxes included, so a
 *      page's Show password button shows none of it in a screenshot.
 *      get_text and get_attribute('value') read them as '[hidden]'; so does
 *      the text type_text reports back after typing into one, or into any
 *      password box, and the states a click's result carries
 *      (verification.preState/postState), while typing into one still
 *      verifies. set_attribute will not change the type, style or value
 *      attribute of a filled field (vault_field_protected) until it is
 *      emptied. MCP's change report (mcp-tool-dispatcher.js) runs in the
 *      content scripts' world and asks their record of filled fields, so
 *      a filled field reads as [hidden] before and after even once the
 *      page turns it into a text field or drops its dots, as does every
 *      password box; the earlier value of a mirrored value attribute on
 *      one is dropped, and a field hidden on one side of the report is
 *      hidden on both (utils/action-verification.js buildChangeReport).
 *      A Show password button that puts a new field in the old one's
 *      place (Vue's v-if, a Svelte {#if}, a clone) gets the same
 *      treatment: a field holding a filled value, or wearing FSB's dots,
 *      counts as filled, is drawn as dots as soon as it appears, and
 *      before a screenshot every frame draws the dots again
 *      (maskFilledSecrets, utils/screenshot-capture.js). What a filled
 *      field holds now is followed, so an edit (the user's typing or
 *      FSB's own) does not shake it off; a number of fewer than 6 digits
 *      is followed only into a field that takes its field's place (same
 *      id, name or parent, once the old one left the page), so a field
 *      elsewhere that holds the security code's digits is left alone, and
 *      a field typed into that holds a followed value by chance is hidden
 *      only while it holds it, its next value not followed. A password
 *      box FSB has seen, the change report included, stays secret after
 *      the page makes it a text field, and what it holds now is followed
 *      into a field that replaces it, under a new id too.
 *   3. extension/content/dom-analysis.js: the forms in the page context
 *      (their fields and HTML), the snapshot's "= value", each element's
 *      value and attributes, and the HTML of the page's relevant elements
 *      read the same way; so do triggers (content/trigger-observe.js).
 *   4. While FSB's vault sheet asks on a tab, tools that could click, type
 *      or capture there are refused with vault_sheet_open
 *      (fsbVaultFill.sheetGuard): mcp-bridge-client.js's action path, judged
 *      by the tool a wire verb names, the capture_screenshot route, run_task
 *      and capabilities that write, and autopilot's own tools
 *      (ai/tool-executor.js executeTool); read-only tools and other tabs are
 *      left alone, and the guard lifts once the ask ends.
 *   5. extension/vault/secret-registry.js: every fill notes the secrets it
 *      types into a tab (vault-fill.js, background.js sendMessageWithRetry
 *      and autopilot's sign-in), in the worker's memory for 30 minutes,
 *      until the tab closes or the vault is reset; and every way a tool
 *      result leaves FSB scrubs them by value: MCP's socket frames, its
 *      action and route results, autopilot's tool results and provider
 *      requests, session replay records, the automation log and the
 *      diagnostics ring. Before a screenshot, fields on the tab holding a
 *      value it would hide are drawn as dots, in the top frame's shadow
 *      roots and same-origin frames too, and put back exactly as they were
 *      after the capture (utils/screenshot-capture.js); a page FSB cannot
 *      reach for that gets no screenshot. set_attribute, from MCP or
 *      autopilot, may not change the type, style or value attribute of a
 *      field holding such a value (vault_field_protected).
 *
 * Run: node tests/vault-read-guard.test.js
 */

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const { makeHarness, plain, idle } = require('./helpers/vault-fill-harness');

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

// ---- 1. utils.js ------------------------------------------------------------------

function checkUtils() {
  console.log('\n--- what FSB\'s reads show of a secret field ---');
  const { FSB, input } = makeContentContext();
  const password = input({ type: 'password' });
  password.value = 'hunter2';
  const empty = input({ type: 'password' });
  const text = input({ type: 'text' });
  text.value = 'plain text';
  const code = input({ type: 'text' });
  code.value = '123456';
  check(FSB.HIDDEN_VALUE === '[hidden]' && FSB.readableValue(password) === '[hidden]', 'a password box reads as [hidden]');
  check(FSB.readableValue(empty) === '', 'an empty password box reads as empty');
  check(FSB.readableValue(text) === 'plain text' && FSB.isSecretField(text) === false, 'an ordinary field reads as it is');
  FSB.markFilledSecret(code, { mask: true });
  check(FSB.isSecretField(code) && FSB.readableValue(code) === '[hidden]', 'a field FSB filled with a secret reads as [hidden]');
  check(code.styleProps['-webkit-text-security'] === 'disc !important', 'and is drawn as dots, so a screenshot shows none of it');
  const unmasked = input({ type: 'password' });
  FSB.markFilledSecret(unmasked, { mask: false });
  check(!('-webkit-text-security' in unmasked.styleProps), 'a password box keeps its own dots');
  const frozen = input({ type: 'text' });
  frozen.frozenStyle = true;
  frozen.value = '737';
  let threw = false;
  try { FSB.markFilledSecret(frozen, { mask: true }); } catch (_e) { threw = true; }
  check(!threw && FSB.readableValue(frozen) === '[hidden]', 'a page that froze the style still gets the value hidden from reads');
  FSB.markFilledSecret(null);
  FSB.markFilledSecret('not an element');
  check(FSB.readableValue(null) === '', 'nothing breaks on a missing element');
}

// ---- 2. actions.js fills and reads ------------------------------------------------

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
  console.log('\n--- the fills mark what they filled ---');
  {
    const env = makeContentContext();
    const purposes = new Map();
    const user = env.input({ type: 'email', name: 'email' });
    const pass = env.input({ type: 'password', name: 'password' });
    purposes.set(user, { role: 'credential-input', intent: 'username' });
    purposes.set(pass, { role: 'credential-input', intent: 'password' });
    const tools = loadFills(env, purposes);
    const result = await tools.fillCredentialFields({ username: 'ann', password: 'hunter2', expectedOrigin: 'https://example.com' });
    check(result.success === true && env.FSB.isSecretField(pass) && !env.FSB.isSecretField(user), 'a login fill marks the password, not the username');
    check(env.FSB.readableValue(user) === 'ann' && env.FSB.readableValue(pass) === '[hidden]', 'reads show the username and hide the password');
    check(pass.styleProps['-webkit-text-security'] === 'disc !important' && !user.styleProps['-webkit-text-security'],
      'a password box is drawn as dots too, so the page\'s Show password button leaves dots in a screenshot');
    pass.setAttribute('type', 'text');
    check(env.FSB.readableValue(pass) === '[hidden]' && pass.styleProps['-webkit-text-security'] === 'disc !important',
      'once the page makes it a text field, it still reads as [hidden] and is still drawn as dots');
  }
  {
    // A password field that is not a password box (a "show password" toggle
    // left on): drawn as dots and hidden from reads.
    const env = makeContentContext();
    const purposes = new Map();
    const shown = env.input({ type: 'text', name: 'password' });
    purposes.set(shown, { role: 'credential-input', intent: 'password' });
    const tools = loadFills(env, purposes);
    await tools.fillCredentialFields({ password: 'hunter2', expectedOrigin: 'https://example.com' });
    check(env.FSB.readableValue(shown) === '[hidden]' && shown.styleProps['-webkit-text-security'] === 'disc !important',
      'a password filled into a text field is hidden from reads and drawn as dots');
  }
  {
    const env = makeContentContext();
    const code = env.input({ type: 'text', name: 'otp', autocomplete: 'one-time-code' });
    const tools = loadFills(env, new Map());
    await tools.fillCredentialFields({ oneTimeCode: '123456', expectedOrigin: 'https://example.com' });
    check(env.FSB.readableValue(code) === '[hidden]' && code.styleProps['-webkit-text-security'] === 'disc !important',
      'a one-time code field is marked and drawn as dots');
  }
  {
    const env = makeContentContext();
    const group = env.wrapper();
    const boxes = Array.from({ length: 6 }, () => env.input({ type: 'tel', maxlength: '1' }, null, group));
    const tools = loadFills(env, new Map());
    await tools.fillCredentialFields({ oneTimeCode: '654321', expectedOrigin: 'https://example.com' });
    check(boxes.every((box) => env.FSB.readableValue(box) === '[hidden]' && box.styleProps['-webkit-text-security']),
      'split code boxes are each marked and drawn as dots');
  }
  {
    const env = makeContentContext();
    const purposes = new Map();
    const fields = {};
    for (const intent of ['cc-number', 'cc-csc', 'cc-exp', 'cc-name', 'billing-postal-code']) {
      fields[intent] = env.input({ type: 'text', name: intent });
      purposes.set(fields[intent], { role: 'payment-input', intent });
    }
    const tools = loadFills(env, purposes);
    const result = await tools.fillPaymentFields({
      expectedOrigin: 'https://example.com', cardNumber: '4111111111111111', cvv: '737', expiryMonth: '08', expiryYear: '2031',
      cardholderName: 'Ann Lee', billingAddress: { postalCode: '60601' },
    });
    check(result.success === true && env.FSB.readableValue(fields['cc-number']) === '[hidden]' && env.FSB.readableValue(fields['cc-csc']) === '[hidden]',
      'a card fill marks the card number and the security code');
    check(fields['cc-number'].styleProps['-webkit-text-security'] === 'disc !important' && fields['cc-csc'].styleProps['-webkit-text-security'] === 'disc !important',
      'and draws both as dots');
    check(env.FSB.readableValue(fields['cc-exp']) === '08/31' && env.FSB.readableValue(fields['cc-name']) === 'Ann Lee'
        && !fields['cc-name'].styleProps['-webkit-text-security'], 'expiry, name and billing stay readable');
  }
  {
    // Without utils.js (the fills on their own) nothing breaks.
    const purposes = new Map();
    const env = makeContentContext();
    delete env.FSB.markFilledSecret;
    const pass = env.input({ type: 'password' });
    purposes.set(pass, { role: 'credential-input', intent: 'password' });
    const tools = loadFills(env, purposes);
    const result = await tools.fillCredentialFields({ password: 'hunter2', expectedOrigin: 'https://example.com' });
    check(result.success === true, 'a fill still works where the guard is not loaded');
  }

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
    cdpRefusedBeforeInput: () => null,
  });
  const helpers = ACTIONS.slice(ACTIONS.indexOf('  function normalizeEditorText('), ACTIONS.indexOf('// COORDINATE FALLBACK UTILITIES'));
  const method = ACTIONS.slice(ACTIONS.indexOf('  type: async (params) => {'),
    ACTIONS.indexOf('  // Press Enter key on an element with verification'));
  return vm.runInNewContext(`${helpers}\n({${method}}).type`, env.context, { filename: 'content/actions.js' });
}

async function checkTypeReadBack() {
  console.log('\n--- type_text reports no secret back ---');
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
    expectedOrigin: 'https://example.com', cardNumber: '4111111111111111', cvv: '737', expiryMonth: '08', expiryYear: '2031', cardholderName: 'Ann Lee',
  });
  // A password the user typed into the page themselves.
  password.value = 'Sup3r-Secret-Passw0rd!';
  const rejecting = env.input({ type: 'password', name: 'pin' });
  rejecting.value = 'Kept-Secret-1';
  rejecting.dispatchEvent = (event) => { if (event.type === 'input') rejecting.value = 'Kept-Secret-1'; return true; };
  const type = loadTypeTool(env, {
    '#ccnum': fields['cc-number'], '#cvc': fields['cc-csc'], '#name': fields['cc-name'], '#user': user, '#pw': password, '#pin': rejecting,
  });
  const secrets = /4111|737|Sup3r|Secret|Passw0rd/;

  const card = await type({ selector: '#ccnum', text: 'x', clear_first: false });
  check(card.success === true && fields['cc-number'].value === '4111111111111111x', 'appending to a filled card number still types');
  check(card.actualValue === '[hidden]' && card.final_text === '[hidden]' && card.finalTextContent === '[hidden]'
      && card.elementInfo.previousValue === '[hidden]', 'but its text and earlier value come back as [hidden]');
  check(!secrets.test(JSON.stringify(card)), 'nothing in the result holds the card number');
  const cvc = await type({ selector: '#cvc', text: 'x', clear_first: false });
  check(cvc.success === true && !secrets.test(JSON.stringify(cvc)), 'nor the security code');
  const typed = await type({ selector: '#pw', text: 'x', clear_first: false });
  check(typed.success === true && typed.actualValue === '[hidden]' && !secrets.test(JSON.stringify(typed)),
    'a password the user typed themselves comes back as [hidden] too');
  const refused = await type({ selector: '#pin', text: 'x', clear_first: false });
  check(refused.success === false && refused.actualValue === '[hidden]' && refused.expectedValue === '[hidden]'
      && !secrets.test(JSON.stringify(refused)), 'and so does a field that refused the text, expected text included');
  const name = await type({ selector: '#name', text: ' Jr', clear_first: false });
  check(name.success === true && name.actualValue === 'Ann Lee Jr' && name.elementInfo.previousValue === 'Ann Lee',
    'an ordinary field (the cardholder name) still reports its text');
  const plainUser = await type({ selector: '#user', text: 'ann' });
  check(plainUser.success === true && plainUser.final_text === 'ann', 'and so does a username');
}

// ---- change reports --------------------------------------------------------------

// The page-world halves of MCP's change report (mcp-tool-dispatcher.js), run
// over a small page, then the report built from what they return
// (utils/action-verification.js), as the dispatcher does.
async function checkChangeReport() {
  console.log('\n--- change reports carry no secret ---');
  const start = DISPATCHER.indexOf('function _fsbHarvestStartInPage(');
  const stop = DISPATCHER.indexOf('function _fsbHarvestStopInPage(');
  const source = DISPATCHER.slice(start, DISPATCHER.indexOf('\n// Page-context harvest stop', start))
    + DISPATCHER.slice(stop, DISPATCHER.indexOf('\n// Wait for DOM-stable', stop));
  const field = (attrs, value, masked) => ({
    tagName: 'INPUT',
    type: attrs.type || 'text',
    id: attrs.id,
    name: '',
    value,
    textContent: '',
    className: '',
    offsetWidth: 100,
    style: { getPropertyValue: (name) => (masked && name === '-webkit-text-security' ? 'disc' : '') },
    getAttribute: (name) => (name === 'id' ? attrs.id : null),
  });
  const card = field({ id: 'ccnum' }, '4111111111111111', true);
  const password = field({ id: 'pw', type: 'password' }, 'Sup3r-Secret-Passw0rd!', false);
  const name = field({ id: 'ccname' }, 'Ann Lee', false);
  const inputs = [card, password, name];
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
  const page = vm.runInNewContext(`${source}\n({ start: _fsbHarvestStartInPage, stop: _fsbHarvestStopInPage })`, context);
  const started = page.start(null, 't', Date.now() + 1000);
  card.value += 'x';
  password.value += 'x';
  name.value += ' Jr';
  observers[0].callback([
    { type: 'attributes', attributeName: 'value', oldValue: 'Sup3r-Secret-Passw0rd!', target: password },
    { type: 'attributes', attributeName: 'data-value', oldValue: '4111111111111111', target: card },
    { type: 'attributes', attributeName: 'class', oldValue: 'empty', target: password },
  ]);
  const stopped = page.stop('t');
  const secrets = /4111|Sup3r|Passw0rd/;
  check(started.ok && started.beforeState.inputValues.ccnum === '[hidden]' && started.beforeState.inputValues.pw === '[hidden]'
      && started.beforeState.inputValues.ccname === 'Ann Lee', 'before: a filled card number and a password box read as [hidden]; the name as it is');
  check(stopped.afterState.inputValues.ccnum === '[hidden]' && stopped.afterState.inputValues.pw === '[hidden]'
      && stopped.afterState.inputValues.ccname === 'Ann Lee Jr', 'after: the same');
  const old = stopped.mutations.map((record) => record.oldValue);
  check(old[0] === '[hidden]' && old[1] === '[hidden]' && old[2] === 'empty',
    "a secret field's mirrored value attributes lose their earlier value; its class keeps it");
  const { buildChangeReport } = require('../extension/utils/action-verification.js');
  const report = buildChangeReport(started.beforeState, stopped.afterState, stopped.mutations, { settleMs: 0 });
  check(!secrets.test(JSON.stringify(report)) && report.inputs_changed.ccname && !report.inputs_changed.ccnum,
    'so the report the agent reads holds no secret, and still shows the ordinary field changing');
}

// ---- set_attribute on a filled field ---------------------------------------------

// A filled card and login, made by the real fills over the field model.
async function filledCheckout() {
  const env = makeContentContext();
  const purposes = new Map();
  const fields = {};
  for (const intent of ['cc-number', 'cc-csc', 'cc-name']) {
    fields[intent] = env.input({ type: 'text', name: intent, id: intent });
    purposes.set(fields[intent], { role: 'payment-input', intent });
  }
  fields.user = env.input({ type: 'text', name: 'username', id: 'user' });
  fields.pw = env.input({ type: 'password', name: 'password', id: 'pw' });
  purposes.set(fields.user, { role: 'credential-input', intent: 'username' });
  purposes.set(fields.pw, { role: 'credential-input', intent: 'password' });
  const fills = loadFills(env, purposes);
  const card = await fills.fillPaymentFields({
    expectedOrigin: 'https://example.com', cardNumber: '4111111111111111', cvv: '737', expiryMonth: '08', expiryYear: '2031', cardholderName: 'Ann Lee',
  });
  const login = await fills.fillCredentialFields({ username: 'ann', password: 'Sup3r-Secret-Passw0rd!', expectedOrigin: 'https://example.com' });
  return { env, fields, filled: card.success === true && login.success === true };
}

const SECRETS = /4111111111111111|Sup3r|Passw0rd|(^|[^0-9])737([^0-9]|$)/;

async function checkFieldGuard() {
  console.log('\n--- set_attribute cannot unmask a filled field ---');
  const { env, fields, filled } = await filledCheckout();
  const { FSB } = env;
  const refusal = FSB.attributeWriteRefusal(fields.pw, 'type');
  check(filled && refusal && refusal.success === false && refusal.errorCode === 'vault_field_protected' && refusal.hadEffect === false
      && /type attribute/.test(refusal.error) && !SECRETS.test(JSON.stringify(refusal)),
  'a filled password box keeps its type: refused with vault_field_protected, naming no secret');
  check(['style', 'value', 'TYPE', ' Style '].every((name) => FSB.attributeWriteRefusal(fields['cc-number'], name)
      && FSB.attributeWriteRefusal(fields['cc-csc'], name)), 'so do a filled card number and security code, their style and value too, in any case');
  check(['class', 'data-state', 'aria-label', 'placeholder'].every((name) => FSB.attributeWriteRefusal(fields.pw, name) === null),
    'other attributes of a filled field may still change');
  check(FSB.attributeWriteRefusal(fields['cc-name'], 'style') === null && FSB.attributeWriteRefusal(fields.user, 'type') === null,
    'fields that hold no secret (the name on the card, the username) are left alone');
  const untouched = env.input({ type: 'password', name: 'other' });
  untouched.value = 'typed-by-the-user';
  check(FSB.attributeWriteRefusal(untouched, 'type') === null && FSB.attributeWriteRefusal(null, 'type') === null,
    'a password box FSB did not fill, or no element, is not refused');

  // The set_attribute tool itself (actions.js setAttribute).
  const start = ACTIONS.indexOf('  setAttribute: (params) => {');
  const end = ACTIONS.indexOf('\n  },\n', start) + 4;
  const bySelector = { '#pw': fields.pw, '#ccnum': fields['cc-number'], '#cvc': fields['cc-csc'], '#name': fields['cc-name'] };
  FSB.querySelectorWithShadow = (selector) => bySelector[selector] || null;
  const setAttribute = vm.runInNewContext(`({${ACTIONS.slice(start, end)}}).setAttribute`, env.context);
  const typeOut = setAttribute({ selector: '#pw', attribute: 'type', value: 'text' });
  check(start > 0 && typeOut.success === false && typeOut.errorCode === 'vault_field_protected' && fields.pw.getAttribute('type') === 'password',
    'set_attribute type=text on the filled password is refused and the field stays a password box');
  const styleOut = setAttribute({ selector: '#ccnum', attribute: 'style', value: '' });
  const cvcOut = setAttribute({ selector: '#cvc', attribute: 'style', value: '-webkit-text-security: none' });
  check(styleOut.errorCode === 'vault_field_protected' && cvcOut.errorCode === 'vault_field_protected'
      && fields['cc-number'].getAttribute('style') === null && fields['cc-csc'].getAttribute('style') === null
      && fields['cc-number'].styleProps['-webkit-text-security'] === 'disc !important',
  'set_attribute style on the filled card number or security code is refused; the dots stay');
  const valueOut = setAttribute({ selector: '#pw', attribute: 'value', value: 'x' });
  check(valueOut.errorCode === 'vault_field_protected' && fields.pw.getAttribute('value') === null, 'so is set_attribute value');
  const other = setAttribute({ selector: '#pw', attribute: 'data-x', value: '1' });
  const name = setAttribute({ selector: '#name', attribute: 'style', value: 'color: red' });
  check(other.success === true && fields.pw.getAttribute('data-x') === '1' && name.success === true && fields['cc-name'].getAttribute('style') === 'color: red',
    'other attributes, and fields with no secret, still change');
  fields['cc-csc'].value = '';
  const emptied = setAttribute({ selector: '#cvc', attribute: 'style', value: 'color: red' });
  check(emptied.success === true && fields['cc-csc'].getAttribute('style') === 'color: red',
    'once the field is emptied (clear_input, or the user) nothing of the secret is left, and the refusal lifts');
  check(FSB.readableValue(fields.pw) === '[hidden]' && FSB.readableValue(fields['cc-number']) === '[hidden]', 'reads still hide the filled values');
}

// ---- the states a click's result carries -------------------------------------------

async function checkActionStates() {
  console.log("\n--- a click's result carries no filled value ---");
  const { env, fields } = await filledCheckout();
  const source = ACTIONS.slice(ACTIONS.indexOf('// ACTION VERIFICATION UTILITIES'), ACTIONS.indexOf('function diagnoseElementFailure('));
  Object.assign(env.context, {
    getComputedStyle: () => ({ display: 'block', visibility: 'visible', opacity: '1' }),
    CSS: { escape: (value) => String(value) },
  });
  Object.assign(env.context.document, {
    activeElement: { tagName: 'INPUT' },
    querySelector: () => null,
  });
  env.context.document.body.innerText = 'Checkout';
  env.context.window.location.href = 'https://example.com/checkout';
  env.FSB.getClassName = () => '';
  for (const field of Object.values(fields)) {
    Object.assign(field, { isConnected: true, innerText: '', textContent: '', isContentEditable: false, nextElementSibling: null, querySelector: () => null });
  }
  const states = vm.runInNewContext(`${source}\n({ captureActionState, verifyActionEffect })`, env.context, { filename: 'content/actions.js' });
  const preCard = states.captureActionState(fields['cc-number'], 'click');
  fields['cc-number'].attrs.class = 'touched';
  env.FSB.getClassName = (element) => element.attrs.class || '';
  const postCard = states.captureActionState(fields['cc-number'], 'click');
  const clicked = states.verifyActionEffect(preCard, postCard, 'click');
  check(preCard.element.value === '[hidden]' && postCard.element.value === '[hidden]' && clicked.verified === true,
    'a click on the filled card number still verifies, and its states show the number as [hidden]');
  const prePw = states.captureActionState(fields.pw, 'click');
  check(!SECRETS.test(JSON.stringify({ preCard, postCard, clicked, prePw })), 'nothing in those states holds the card number or the password');
  const preType = states.captureActionState(fields.pw, 'type');
  fields.pw.value += 'x';
  const typedState = states.captureActionState(fields.pw, 'type');
  const typed = states.verifyActionEffect(preType, typedState, 'type');
  check(typed.changes.valueChanged === true && typed.verified === true && typedState.element.value === '[hidden]',
    'typing into the filled password still verifies (the real values are compared inside the content script)');
  const unchanged = states.verifyActionEffect(states.captureActionState(fields.pw, 'type'), states.captureActionState(fields.pw, 'type'), 'type');
  check(unchanged.changes.valueChanged === false, 'and nothing typed reads as no change');
  const nameState = states.captureActionState(fields['cc-name'], 'click');
  check(nameState.element.value === 'Ann Lee', 'an ordinary field keeps its value in the state');
}

// ---- change reports after the page unmasks a field ----------------------------------

// MCP's change report, end to end: wrapWithChangeReport injects the harvest
// with chrome.scripting.executeScript, which here compiles the function
// again inside a page whose content scripts' world holds the real
// utils.js record of the fills (as Chrome serialises func). The MAIN world
// has no FSB in it, so a harvest sent there would not see the record.
async function checkChangeReportAfterUnmasking() {
  console.log('\n--- change reports after the page shows a filled field ---');
  const savedChrome = global.chrome;
  const worlds = [];
  let page = null;
  global.chrome = {
    storage: { local: { get(_key, callback) { callback({}); } }, onChanged: { addListener() {} } },
    tabs: { async get(tabId) { return { id: tabId, url: 'https://example.com/checkout' }; } },
    scripting: {
      async executeScript(options) {
        worlds.push(options.world);
        if (options.func.name === '_fsbWaitStableInPage') return [{ result: true }];
        const world = options.world === 'ISOLATED' ? page.isolated : page.main;
        const func = vm.runInContext(`(${options.func.toString()})`, world);
        return [{ result: JSON.parse(JSON.stringify(func(...(options.args || [])))) }];
      },
    },
  };
  const dispatcher = require('../extension/ws/mcp-tool-dispatcher.js');
  dispatcher._setChangeReportsEnabledForTest(true);

  const scenario = async (label, act, options) => {
    const { env, fields } = await filledCheckout();
    const inputs = [fields['cc-name'], fields['cc-number'], fields['cc-csc'], fields.user, fields.pw];
    const observers = [];
    const pageGlobals = (withFsb) => {
      const context = {
        window: { location: { href: 'https://example.com/checkout' } },
        document: {
          documentElement: { tagName: 'HTML', className: '', textContent: '', parentElement: null, getAttribute: () => null },
          title: 'Checkout', activeElement: null,
          querySelector: () => null, querySelectorAll: (selector) => (selector === '*' ? [] : inputs),
        },
        MutationObserver: class { constructor(callback) { this.callback = callback; observers.push(this); } observe() {} disconnect() {} },
        Date, String, JSON,
        setTimeout: () => ({}), clearTimeout() {},
      };
      if (withFsb) context.window.FSB = env.FSB;
      context.globalThis = context;
      return vm.createContext(context);
    };
    page = { isolated: pageGlobals(!(options && options.noContentScript)), main: pageGlobals(false) };
    const response = await dispatcher.wrapWithChangeReport({
      toolName: options && options.tool ? options.tool : 'click',
      tabId: 42,
      params: { selector: '#showpw' },
      execute: async () => {
        const records = act(fields, inputs, env) || [];
        observers.forEach((observer) => observer.callback(records));
        return { success: true };
      },
    });
    return { response, fields, inputs };
  };

  // The page's own Show password button, which an agent clicked.
  {
    const { response, fields } = await scenario('toggle', (f) => {
      f.pw.setAttribute('type', 'text');
      return [{ type: 'attributes', attributeName: 'type', oldValue: 'password', target: f.pw },
        { type: 'attributes', attributeName: 'value', oldValue: 'Sup3r-Secret-Passw0rd!', target: f.pw }];
    });
    const report = response.change_report;
    check(worlds.length > 0 && worlds.every((world) => world === 'ISOLATED'), "the harvest runs in the content scripts' world, never the page's");
    check(report && fields.pw.type === 'text' && !SECRETS.test(JSON.stringify(response)) && !report.inputs_changed.pw,
      "after the page's Show password button made the filled password a text field, the report holds no password (before and after [hidden])");
    const typeChange = (report.attrs_changed || []).find((change) => change.attr === 'type');
    const valueChange = (report.attrs_changed || []).find((change) => change.attr === 'value');
    check(typeChange && typeChange.before === 'password' && (!valueChange || valueChange.before === '[hidden]'),
      'the type change itself is reported; the mirrored value attribute is not');
  }
  // A page script that drops the dots of the card fields.
  {
    const { response } = await scenario('style', (f) => {
      for (const field of [f['cc-number'], f['cc-csc']]) {
        delete field.styleProps['-webkit-text-security'];
        field.value += ' ';
      }
      return [];
    });
    check(response.change_report && !SECRETS.test(JSON.stringify(response)),
      'after a page script drops the dots of the filled card number and security code, the report still holds neither');
  }
  // An ordinary field still shows its change.
  {
    const { response } = await scenario('name', (f) => { f['cc-name'].value = 'Ann Lee Jr'; });
    const change = response.change_report && response.change_report.inputs_changed['cc-name'];
    check(change && change.before === 'Ann Lee' && change.after === 'Ann Lee Jr', 'an ordinary field still shows its change');
  }
  // Where FSB's content script is not loaded, the dots every fill now draws
  // still mark a password the page turned into a text field.
  {
    const { response } = await scenario('fallback', (f) => { f.pw.setAttribute('type', 'text'); }, { noContentScript: true });
    check(response.change_report && !SECRETS.test(JSON.stringify(response)),
      "without the content script's record, the dots on the filled password still hide it");
  }
  // A Show password button that puts a new text field in the old one's
  // place (Vue's v-if, a Svelte {#if} block), the value carried over.
  const swapIn = (f, inputs, env) => {
    const fresh = env.input({ type: 'text', id: 'pw', name: 'password' });
    fresh.value = f.pw.value;
    inputs[inputs.indexOf(f.pw)] = fresh;
    return { fresh, records: [{ type: 'childList', target: f.pw.parentElement, addedNodes: [fresh], removedNodes: [f.pw] }] };
  };
  {
    let fresh = null;
    const { response } = await scenario('swap', (f, inputs, env) => {
      const swapped = swapIn(f, inputs, env);
      fresh = swapped.fresh;
      return swapped.records;
    });
    const report = response.change_report;
    check(report && !SECRETS.test(JSON.stringify(response)) && !report.inputs_changed.pw,
      'after the page swaps the filled password box for a new text field holding the password, the report holds no password');
    check(fresh && fresh.styleProps['-webkit-text-security'] === 'disc !important',
      'and the new field is drawn as dots once the report has met it');
  }
  {
    const { response } = await scenario('swap-fallback', (f, inputs, env) => swapIn(f, inputs, env).records, { noContentScript: true });
    const report = response.change_report;
    check(report && !SECRETS.test(JSON.stringify(response)) && !report.inputs_changed.pw,
      "without the content script, a field that read as [hidden] before the swap reads as [hidden] after it too (buildChangeReport)");
  }
  // An edit to the filled password, then the swap: the report follows what
  // the field holds now.
  {
    let fresh = null;
    const { response } = await scenario('edit-swap', (f, inputs, env) => {
      env.edit(f.pw, f.pw.value + 'x');
      const swapped = swapIn(f, inputs, env);
      fresh = swapped.fresh;
      return swapped.records;
    });
    const report = response.change_report;
    check(report && !SECRETS.test(JSON.stringify(response)) && !report.inputs_changed.pw
        && fresh && fresh.styleProps['-webkit-text-security'] === 'disc !important',
    'after an edit to the filled password and a swap, the report holds neither the password nor the edit, and the new field gets the dots');
  }
  global.chrome = savedChrome;
}

// ---- a new field that takes over a filled value ------------------------------------

// Show password buttons that render a new field (Vue's v-if, a Svelte
// {#if} block, a clone of the old field) instead of changing the type of
// the old one: the field holding a filled value is treated as filled.
async function checkReplacementFields() {
  console.log('\n--- a new field holding a filled value counts as filled ---');
  const { env, fields } = await filledCheckout();
  const { FSB } = env;
  const swapped = env.input({ type: 'text', id: 'pw', name: 'password', value: 'Sup3r-Secret-Passw0rd!' });
  swapped.value = 'Sup3r-Secret-Passw0rd!';
  check(FSB.isSecretField(swapped) && FSB.readableValue(swapped) === '[hidden]'
      && FSB.readableAttribute(swapped, 'value', 'Sup3r-Secret-Passw0rd!') === '[hidden]',
  'a new text field holding the filled password reads as [hidden], its mirrored value attribute too');
  check(swapped.styleProps['-webkit-text-security'] === 'disc !important', 'and is drawn as dots from then on');
  check(['type', 'style', 'value'].every((name) => {
    const refusal = FSB.attributeWriteRefusal(swapped, name);
    return refusal && refusal.errorCode === 'vault_field_protected';
  }), 'set_attribute cannot change its type, style or value attribute either');
  swapped.value = 'something else';
  check(FSB.readableValue(swapped) === '[hidden]', 'it stays filled after its value changes, as the filled field itself does');

  const spaced = env.input({ type: 'text', id: 'cardnumber' });
  spaced.value = '4111 1111 1111 1111';
  check(FSB.readableValue(spaced) === '[hidden]', 'a card number the page spaces out is followed too');
  // A number of fewer than 6 digits is not followed: a quantity, a tip or
  // a PIN that holds the same digits as the security code stays the page's.
  const tip = env.input({ type: 'text', id: 'tip' });
  tip.value = '737';
  check(FSB.readableValue(tip) === '737' && !tip.styleProps['-webkit-text-security'] && FSB.attributeWriteRefusal(tip, 'value') === null,
    'a field holding the digits of the security code reads as it is, gets no dots and may still be changed');
  check(FSB.readableValue(fields['cc-csc']) === '[hidden]' && FSB.attributeWriteRefusal(fields['cc-csc'], 'style') !== null,
    'the filled security code field itself still reads as [hidden] and keeps its style');

  // A clone of a filled field keeps FSB's dots; an edit to its value does
  // not make it ordinary.
  const clone = env.input({ type: 'text', id: 'pw2' });
  clone.styleProps['-webkit-text-security'] = 'disc !important';
  clone.value = 'Sup3r-Secret-Passw0rd!x';
  check(FSB.readableValue(clone) === '[hidden]' && FSB.attributeWriteRefusal(clone, 'style') !== null,
    "a field wearing FSB's dots (a clone of a filled field) is treated as filled");

  const name = env.input({ type: 'text', id: 'name2' });
  name.value = 'Ann Lee';
  const expiry = env.input({ type: 'text', id: 'exp2' });
  expiry.value = '08/31';
  const user = env.input({ type: 'text', id: 'user2' });
  user.value = 'ann';
  check([name, expiry, user].every((field) => FSB.isSecretField(field) === false && !field.styleProps['-webkit-text-security']),
    'fields holding what is not a secret (the name, the expiry, the username) are left alone');
  const notAField = new FakeElement({}, null, 'span');
  notAField.value = 'Sup3r-Secret-Passw0rd!';
  check(FSB.isSecretField(notAField) === false, 'only fields are followed (a copy into page text is a known limit)');

  // One box of a split code holds one digit; that digit is not followed.
  const split = makeContentContext();
  const group = split.wrapper();
  Array.from({ length: 6 }, () => split.input({ type: 'tel', maxlength: '1' }, null, group));
  await loadFills(split, new Map()).fillCredentialFields({ oneTimeCode: '654321', expectedOrigin: 'https://example.com' });
  const quantity = split.input({ type: 'number', id: 'qty' });
  quantity.value = '6';
  check(split.FSB.readableValue(quantity) === '6', 'a field holding one digit of a split code stays readable');

  // The page's own dots mark a secret field for reads, as the change report
  // already counted them, but do not make it a filled field.
  const pageMasked = env.input({ type: 'text', id: 'pin' });
  pageMasked.styleProps['-webkit-text-security'] = 'circle';
  pageMasked.value = '2468';
  check(FSB.readableValue(pageMasked) === '[hidden]' && FSB.attributeWriteRefusal(pageMasked, 'style') === null,
    "a field the page draws as dots reads as [hidden]; set_attribute is still allowed on it");

  // A password the user typed: once FSB has seen the field as a password
  // box, the page's Show password button does not make it readable.
  const typed = env.input({ type: 'password', id: 'newpw' });
  typed.value = 'Typed-By-User-Pw9';
  check(FSB.readableValue(typed) === '[hidden]', 'a password box the user typed into reads as [hidden]');
  typed.setAttribute('type', 'text');
  check(FSB.readableValue(typed) === '[hidden]', 'and still does after the page turns it into a text field');
  check(fields.pw.styleProps['-webkit-text-security'] === 'disc !important', 'the filled password itself keeps its dots');
}

// ---- an edited value is followed ------------------------------------------------

// What a filled field, or a password box, holds now is followed, not only
// what FSB filled: an edit by the user or by FSB's own typing moves it, so
// the field a swap-type Show password button renders afterwards is still
// treated as the old one.
async function checkEditedValues() {
  console.log('\n--- an edited value is followed into the field that replaces it ---');
  const PW = 'Sup3r-Secret-Passw0rd!';
  const swapIn = (env, value, attrs) => {
    const fresh = env.input(Object.assign({ type: 'text', id: 'pw', name: 'password' }, attrs || {}));
    fresh.value = value;
    return fresh;
  };
  // Read as [hidden], drawn as dots, and set_attribute refused.
  const treatedAsFilled = (FSB, field) => FSB.readableValue(field) === '[hidden]'
    && field.styleProps['-webkit-text-security'] === 'disc !important'
    && ['type', 'style', 'value'].every((name) => {
      const refusal = FSB.attributeWriteRefusal(field, name);
      return refusal && refusal.errorCode === 'vault_field_protected';
    });

  // Edit, then swap: type_text appends to the filled password, then the
  // page's Show password button renders a new text field.
  {
    const { env, fields } = await filledCheckout();
    check(env.listeners.some((entry) => entry.type === 'input' && entry.capture === true),
      "the content script follows the page's input events, in the capture phase");
    env.edit(fields.pw, PW + 'x');
    check(treatedAsFilled(env.FSB, swapIn(env, PW + 'x')),
      'after an edit to the filled password, the new text field holding the edited value reads as [hidden], gets the dots and keeps its type, style and value');
  }
  // Show, type, hide, show: every toggle renders a new field.
  {
    const { env } = await filledCheckout();
    const shown = swapIn(env, PW);
    check(treatedAsFilled(env.FSB, shown), 'the first new field, holding the filled password, is treated as filled');
    env.edit(shown, PW + 'x');
    const hidden = swapIn(env, PW + 'x', { type: 'password' });
    const again = swapIn(env, PW + 'x');
    check(treatedAsFilled(env.FSB, hidden) && treatedAsFilled(env.FSB, again),
      'after typing into it, the password box the next toggle renders, and the text field after that, are treated as filled too');
  }
  // The user retypes the whole password; a page script sets a value with
  // no input event, and FSB meets the field before the swap.
  {
    const { env, fields } = await filledCheckout();
    env.edit(fields.pw, 'Brand-New-Pass-42');
    check(treatedAsFilled(env.FSB, swapIn(env, 'Brand-New-Pass-42')), 'a whole new password typed into the filled field is followed');
    fields.pw.value = 'Set-By-Page-Script-1';
    env.FSB.readableValue(fields.pw);
    check(treatedAsFilled(env.FSB, swapIn(env, 'Set-By-Page-Script-1')), 'so is a value a page script set, once FSB has met the field');
  }
  // A field's earlier edits are replaced, not kept; the value FSB filled
  // is kept for the life of the page.
  {
    const { env, fields } = await filledCheckout();
    env.edit(fields.pw, PW + 'x');
    env.edit(fields.pw, PW + 'xy');
    const earlier = swapIn(env, PW + 'x', { id: 'a' });
    const latest = swapIn(env, PW + 'xy', { id: 'b' });
    const original = swapIn(env, PW, { id: 'c' });
    check(env.FSB.readableValue(earlier) === PW + 'x' && env.FSB.readableValue(latest) === '[hidden]' && env.FSB.readableValue(original) === '[hidden]',
      "a value typed on the way is not kept; the field's latest value and the value FSB filled are followed");
    env.edit(fields.pw, 'ab');
    const short = swapIn(env, 'ab', { id: 'd' });
    check(env.FSB.readableValue(short) === 'ab' && env.FSB.readableValue(fields.pw) === '[hidden]',
      'a value of fewer than 3 characters is not followed; the filled field itself stays hidden');
  }
  // Numbers: a one-time code of 6 digits is followed, spaced out too; a
  // security code is not, and neither is an edit to it.
  {
    const env = makeContentContext();
    const code = env.input({ type: 'text', name: 'otp', autocomplete: 'one-time-code' });
    await loadFills(env, new Map()).fillCredentialFields({ oneTimeCode: '482913', expectedOrigin: 'https://example.com' });
    const copy = env.input({ type: 'text', id: 'otp2' });
    copy.value = '482 913';
    check(env.FSB.readableValue(code) === '[hidden]' && env.FSB.readableValue(copy) === '[hidden]', 'a six-digit one-time code is followed, spaced out too');
    const { env: checkout, fields } = await filledCheckout();
    checkout.edit(fields['cc-csc'], '7370');
    const late = checkout.input({ type: 'text', id: 'late' });
    late.value = '7370';
    check(checkout.FSB.readableValue(late) === '7370' && checkout.FSB.readableValue(fields['cc-csc']) === '[hidden]',
      'a security code is not followed, edited or not; the filled field keeps its own protection');
  }
  // A password the user typed into a box FSB never read: the field a swap
  // renders in its place, under a new id, reads as [hidden] as the box
  // does. It is not a filled field, so it gets no dots and no refusal, as
  // a typed password box the page turns into a text field gets none.
  {
    const env = makeContentContext();
    const box = env.input({ type: 'password', id: 'pw', name: 'password' });
    env.edit(box, 'Typed-By-User-Pw');
    env.edit(box, 'Typed-By-User-Pw9');
    const renamed = swapIn(env, 'Typed-By-User-Pw9', { id: 'pwshown', name: 'password_shown' });
    const prefix = swapIn(env, 'Typed-By-User-Pw', { id: 'other' });
    check(env.FSB.readableValue(renamed) === '[hidden]' && !renamed.styleProps['-webkit-text-security']
        && env.FSB.attributeWriteRefusal(renamed, 'type') === null,
    'a typed password is followed into the field that replaces its box: [hidden] in reads, with no dots and no refusal');
    check(env.FSB.readableValue(prefix) === 'Typed-By-User-Pw', 'what the box held before the last keystroke is not followed');
    env.edit(renamed, 'Typed-By-User-Pw9!');
    const next = swapIn(env, 'Typed-By-User-Pw9!', { id: 'pw3' });
    check(env.FSB.readableValue(next) === '[hidden]', 'an edit to the field that took it over is followed in turn');
    // In an open shadow root the event reaches the document from the host;
    // composedPath() names the box itself.
    const host = env.wrapper();
    const inner = env.input({ type: 'password', id: 'inner' }, null, host);
    inner.value = 'Shadow-Typed-Pw-7';
    env.listeners.forEach((entry) => entry.listener({ type: 'input', target: host, composedPath: () => [inner, host] }));
    check(env.FSB.readableValue(swapIn(env, 'Shadow-Typed-Pw-7', { id: 'inner2' })) === '[hidden]',
      'a password typed into a box in a shadow root is followed too');
    const user = env.input({ type: 'text', id: 'user' });
    env.edit(user, 'ann@example.com');
    const copy = env.input({ type: 'text', id: 'user2' });
    copy.value = 'ann@example.com';
    check(env.FSB.readableValue(copy) === 'ann@example.com', 'what is typed into an ordinary field is not followed');
  }
}

// ---- short numbers ---------------------------------------------------------------

// Read as [hidden], drawn as dots, and set_attribute refused.
function treatedAsFilledField(FSB, field) {
  return FSB.readableValue(field) === '[hidden]'
    && field.styleProps['-webkit-text-security'] === 'disc !important'
    && ['type', 'style', 'value'].every((name) => {
      const refusal = FSB.attributeWriteRefusal(field, name);
      return refusal && refusal.errorCode === 'vault_field_protected';
    });
}

// Neither hidden, nor drawn as dots, nor kept from set_attribute.
function leftAlone(FSB, field, value) {
  return FSB.readableValue(field) === value && !field.styleProps['-webkit-text-security']
    && FSB.attributeWriteRefusal(field, 'value') === null;
}

// A login filled over the field model; the password box sits in a label of
// its own, as Vue's v-if renders it.
async function filledLogin(username, password, extra) {
  const env = makeContentContext(extra);
  const purposes = new Map();
  const user = env.input({ type: 'text', name: 'username', id: 'user' });
  const label = env.wrapper();
  const pw = env.input({ type: 'password', name: 'password', id: 'pw' }, null, label);
  purposes.set(user, { role: 'credential-input', intent: 'username' });
  purposes.set(pw, { role: 'credential-input', intent: 'password' });
  const result = await loadFills(env, purposes).fillCredentialFields({ username, password, expectedOrigin: 'https://example.com' });
  return { env, user, pw, label, filled: result.success === true };
}

// A swap-type Show password button: the old field leaves the document and
// a script gives a new one, in the old one's place unless told otherwise,
// its value.
function swapField(env, old, attrs, value, parent) {
  const place = old.parentElement;
  env.remove(old);
  const fresh = env.input(Object.assign({ type: 'text', id: old.id, name: old.name }, attrs || {}), null, parent || place);
  fresh.value = value === undefined ? old.value : value;
  return fresh;
}

// A number of fewer than 6 digits (a short numeric password, a PIN, a
// security code) is too short to tell from other numbers on the page, so
// it is followed only into a field that takes the place of the field
// holding it: with its id, its name or its parent, once that field has
// left the document.
async function checkShortNumbers() {
  console.log('\n--- a short number is followed into the field that takes its field\'s place ---');
  for (const pin of ['48213', '7302']) {
    const { env, user, pw, filled } = await filledLogin('ann', pin);
    const shown = swapField(env, pw);
    check(filled && treatedAsFilledField(env.FSB, shown) && env.FSB.readableValue(user) === 'ann',
      `a ${pin.length}-digit filled password is followed into the field a Show password button renders in its place: [hidden], dots, set_attribute refused`);
  }
  {
    const { env, pw } = await filledLogin('ann', '48213');
    const shown = swapField(env, pw);
    env.FSB.readableValue(shown);
    env.edit(shown, '482139');
    env.edit(shown, '4821');
    const hidden = swapField(env, shown, { type: 'password' });
    const again = swapField(env, hidden);
    check(treatedAsFilledField(env.FSB, again), 'Show, an edit, hide and Show again: the last field, holding the edited number, is treated as filled');
  }
  {
    const { env, pw, label } = await filledLogin('ann', '48213');
    const renamed = swapField(env, pw, { id: 'pwshown', name: 'password_shown' });
    check(treatedAsFilledField(env.FSB, renamed), 'a field put in the same place under a new id and name is followed too');
    const elsewhere = env.input({ type: 'text', id: 'zip', name: 'zip' }, null, env.wrapper());
    elsewhere.value = '48213';
    check(leftAlone(env.FSB, elsewhere, '48213') && label.contains(renamed),
      'a field elsewhere holding the same digits, with another id and name, is left alone');
  }
  {
    const { env, pw } = await filledLogin('ann', '48213');
    const zip = env.input({ type: 'text', id: 'zip', name: 'zip' });
    zip.value = '48213';
    check(leftAlone(env.FSB, zip, '48213') && env.FSB.readableValue(pw) === '[hidden]',
      'while the filled field is still on the page, no other field holding its digits is taken for it');
    const typed = env.input({ type: 'text', id: 'pw', name: 'password' }, null, env.wrapper());
    env.remove(pw);
    env.edit(typed, '48213');
    check(leftAlone(env.FSB, typed, '48213'), 'nor is a field the user typed the digits into');
  }
  {
    const { env, fields } = await filledCheckout();
    const tip = env.input({ type: 'text', id: 'tip', name: 'tip' }, null, env.wrapper());
    tip.value = '737';
    const csc = swapField(env, fields['cc-csc']);
    check(treatedAsFilledField(env.FSB, csc) && leftAlone(env.FSB, tip, '737'),
      'a security code field the page renders again holding the code is treated as filled; a tip of the same digits elsewhere is not');
  }
  {
    const env = makeContentContext();
    const box = env.input({ type: 'password', id: 'pin', name: 'pin' }, null, env.wrapper());
    env.edit(box, '7302');
    const shown = swapField(env, box);
    const other = env.input({ type: 'text', id: 'qty', name: 'qty' }, null, env.wrapper());
    other.value = '7302';
    check(env.FSB.readableValue(shown) === '[hidden]' && !shown.styleProps['-webkit-text-security']
        && env.FSB.attributeWriteRefusal(shown, 'type') === null && leftAlone(env.FSB, other, '7302'),
    'a short PIN the user typed into a password box is followed into the field that replaces the box, without dots or refusal; a quantity elsewhere is not');
  }
  {
    // Only a short number was filled: the page is still watched, and the
    // dots go on before a screenshot.
    const observers = [];
    const { env, pw } = await filledLogin('ann', '48213', {
      MutationObserver: class {
        constructor(callback) { this.callback = callback; observers.push(this); }
        observe(target, options) { this.target = target; this.options = options; }
        disconnect() {}
      },
      setTimeout: () => 0,
    });
    const shown = swapField(env, pw);
    shown.nodeType = 1;
    if (observers[0]) observers[0].callback([{ type: 'childList', addedNodes: [shown] }]);
    check(observers.length === 1 && shown.styleProps['-webkit-text-security'] === 'disc !important',
      'after a fill of only a short number the page is watched, and the field put in its place is drawn as dots at once');
    const { env: unwatched, pw: pw2 } = await filledLogin('ann', '7302');
    const unmet = swapField(unwatched, pw2);
    check(unwatched.FSB.maskFilledSecrets() >= 1 && unmet.styleProps['-webkit-text-security'] === 'disc !important',
      'before a screenshot, a field put in its place that FSB never met is drawn as dots');
  }
}

// ---- a field that holds a followed value by chance --------------------------------

// A field that holds a filled or password box value it was typed into (the
// user's typing, FSB's, a fill of the username) reads as [hidden] only
// while it holds that value, and what it holds afterwards is not followed,
// so other fields do not turn hidden through it.
async function checkChanceMatches() {
  console.log('\n--- a field that holds a followed value by chance does not pass it on ---');
  {
    const env = makeContentContext();
    const user = env.input({ type: 'text', id: 'user', name: 'username' });
    const pw = env.input({ type: 'password', id: 'pw', name: 'password' });
    const search = env.input({ type: 'text', id: 'search', name: 'q' });
    env.edit(user, 'admin');
    env.edit(pw, 'admin');
    check(env.FSB.readableValue(user) === '[hidden]' && !user.styleProps['-webkit-text-security'],
      'a username typed the same as the password reads as [hidden] while it holds it, without dots');
    env.edit(user, 'bob');
    check(env.FSB.readableValue(user) === 'bob', 'once retyped, it reads as it is');
    env.edit(search, 'bob');
    check(env.FSB.readableValue(search) === 'bob', 'and what it holds now does not hide another field holding the same');
    env.edit(pw, 'Real-Pass-993');
    const copy = env.input({ type: 'text', id: 'pwshown' });
    copy.value = 'Real-Pass-993';
    check(env.FSB.readableValue(user) === 'bob' && env.FSB.readableValue(copy) === '[hidden]',
      "after the password changes the username still reads as it is; the box's new value is still followed");
  }
  {
    const env = makeContentContext();
    const pw = env.input({ type: 'password', id: 'pw' });
    const note = env.input({ type: 'text', id: 'note' });
    const other = env.input({ type: 'text', id: 'other' });
    env.edit(pw, 'hunter22');
    env.edit(note, 'hunter22');
    check(env.FSB.readableValue(note) === '[hidden]', 'a field the password is typed into after the box reads as [hidden] while it holds it');
    env.edit(note, 'x-ray');
    env.edit(other, 'x-ray');
    check(env.FSB.readableValue(note) === 'x-ray' && env.FSB.readableValue(other) === 'x-ray', 'and its next value is its own, as is the same value elsewhere');
  }
  {
    const { env, user, pw, filled } = await filledLogin('admin', 'admin');
    check(filled && treatedAsFilledField(env.FSB, user), 'a username filled the same as the password is hidden, drawn as dots and kept from set_attribute while it holds it');
    env.edit(user, 'root');
    const other = env.input({ type: 'text', id: 'other' });
    env.edit(other, 'root');
    check(leftAlone(env.FSB, user, 'root') && leftAlone(env.FSB, other, 'root'),
      'once retyped, the dots come off, it reads as it is and set_attribute works; the same value elsewhere is left alone');
    env.FSB.maskFilledSecrets();
    check(!user.styleProps['-webkit-text-security'] && treatedAsFilledField(env.FSB, pw),
      'a screenshot does not draw the dots on it again; the password itself stays filled');
  }
  {
    const { env, user } = await filledLogin('admin', 'admin');
    delete user.styleProps['-webkit-text-security'];
    const masked = env.FSB.maskFilledSecrets();
    check(masked >= 2 && user.styleProps['-webkit-text-security'] === 'disc !important',
      'before a screenshot, a field holding the filled value by chance is drawn as dots too');
  }
  {
    // A page script that copies a filled value into a field the user typed
    // into earlier makes it the filled field's stand-in for good.
    const PW = 'Sup3r-Secret-Passw0rd!';
    const { env } = await filledCheckout();
    const twin = env.input({ type: 'text', id: 'twin' });
    env.edit(twin, 'draft');
    twin.value = PW;
    check(treatedAsFilledField(env.FSB, twin), 'a field the page copies the filled password into is treated as filled, even if it was typed into before');
    env.edit(twin, PW + '1');
    const next = env.input({ type: 'text', id: 'next' });
    next.value = PW + '1';
    check(treatedAsFilledField(env.FSB, twin) && treatedAsFilledField(env.FSB, next), 'and what it holds next is followed into the field after it');
  }
}

// Fields the page adds after a fill are checked as they appear, and again a
// moment later; before a screenshot the dots are drawn again.
async function checkFilledValueWatch() {
  console.log('\n--- new fields are watched; the dots are drawn again before a screenshot ---');
  const observers = [];
  const timers = [];
  const env = makeContentContext({
    MutationObserver: class {
      constructor(callback) { this.callback = callback; observers.push(this); }
      observe(target, options) { this.target = target; this.options = options; }
      disconnect() {}
    },
    setTimeout: (fn, ms) => { timers.push({ fn, ms }); return timers.length; },
    WeakRef,
  });
  const purposes = new Map();
  const card = env.input({ type: 'text', id: 'ccnum', name: 'cardnumber' });
  purposes.set(card, { role: 'payment-input', intent: 'cc-number' });
  const tools = loadFills(env, purposes);
  check(observers.length === 0, 'nothing is watched before a fill');
  await tools.fillPaymentFields({ expectedOrigin: 'https://example.com', cardNumber: '4111111111111111' });
  const watch = observers[0];
  check(observers.length === 1 && watch.target === env.context.document.documentElement && watch.options.childList === true
      && watch.options.subtree === true && watch.options.attributeFilter.join() === 'value',
  'after a fill, the page is watched for new fields and for value attributes it sets');
  if (!watch) return;
  const added = env.input({ type: 'text', id: 'ccnum' });
  added.nodeType = 1;
  added.value = '4111111111111111';
  const late = env.input({ type: 'text', id: 'ccnum-late' });
  late.nodeType = 1;
  const plainField = env.input({ type: 'text', id: 'note' });
  plainField.nodeType = 1;
  plainField.value = 'hello';
  watch.callback([{ type: 'childList', addedNodes: [added, late, plainField] }]);
  check(added.styleProps['-webkit-text-security'] === 'disc !important', 'a new field holding the filled card number is drawn as dots at once');
  check(timers.length === 1 && !late.styleProps['-webkit-text-security'], 'a new field still empty is checked again a moment later');
  late.value = '4111111111111111';
  timers[0].fn();
  check(late.styleProps['-webkit-text-security'] === 'disc !important' && !plainField.styleProps['-webkit-text-security'],
    'and drawn as dots once the page has given it the value; an ordinary field is left alone');
  const mirrored = env.input({ type: 'text', id: 'mirror' });
  mirrored.value = '4111111111111111';
  watch.callback([{ type: 'attributes', attributeName: 'value', target: mirrored }]);
  check(mirrored.styleProps['-webkit-text-security'] === 'disc !important', 'so is a field whose value attribute the page sets to it');

  // A page script takes the dots off; a field in a shadow root was never met.
  delete card.styleProps['-webkit-text-security'];
  delete added.styleProps['-webkit-text-security'];
  const unseen = env.input({ type: 'text', id: 'shadow-card' });
  unseen.value = '4111 1111 1111 1111';
  const emptied = env.input({ type: 'text', id: 'emptied' });
  emptied.value = '4111111111111111';
  env.FSB.isSecretField(emptied);
  emptied.value = '';
  delete emptied.styleProps['-webkit-text-security'];
  const masked = env.FSB.maskFilledSecrets();
  check(card.styleProps['-webkit-text-security'] === 'disc !important' && added.styleProps['-webkit-text-security'] === 'disc !important',
    'before a screenshot the dots are drawn again on filled fields a page script unmasked');
  check(unseen.styleProps['-webkit-text-security'] === 'disc !important' && !emptied.styleProps['-webkit-text-security'] && masked >= 4,
    'a field holding a filled value that was never met gets them too; an emptied one does not');
  const fresh = makeContentContext();
  check(fresh.FSB.maskFilledSecrets() === 0, 'with nothing filled there is nothing to draw');
}

// The change report keeps a field hidden on both sides, and a password box
// it meets before the content script loads stays secret to the content
// script afterwards.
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

  const start = DISPATCHER.indexOf('function _fsbHarvestStartInPage(');
  const stop = DISPATCHER.indexOf('function _fsbHarvestStopInPage(');
  const source = DISPATCHER.slice(start, DISPATCHER.indexOf('\n// Page-context harvest stop', start))
    + DISPATCHER.slice(stop, DISPATCHER.indexOf('\n// Wait for DOM-stable', stop));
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
  const harvest = vm.runInContext(`${source}\n({ start: _fsbHarvestStartInPage, stop: _fsbHarvestStopInPage })`, context);
  const started = harvest.start(null, 't', Date.now() + 1000);
  box.setAttribute('type', 'text');
  const stopped = harvest.stop('t');
  check(started.beforeState.inputValues.pw === '[hidden]' && stopped.afterState.inputValues.pw === '[hidden]',
    "with no content script loaded, a password box the harvest saw stays [hidden] after the page makes it a text field");
  window.FSB = { logger: {}, _modules: {} };
  vm.runInContext(UTILS, context, { filename: 'content/utils.js' });
  check(window.FSB.readableValue(box) === '[hidden]', 'and the content script, loaded afterwards, keeps it hidden too (one record)');
}

// A password the user typed, met by the change report before the content
// script loads, then a swap that gives the new field another id: the
// report shows the new field as [hidden], and so does the content script
// loaded afterwards, which shares the record.
function checkTypedPasswordSwapReport() {
  console.log('\n--- a typed password stays hidden in a field a swap renders under a new id ---');
  const { buildChangeReport } = require('../extension/utils/action-verification.js');
  const start = DISPATCHER.indexOf('function _fsbHarvestStartInPage(');
  const stop = DISPATCHER.indexOf('function _fsbHarvestStopInPage(');
  const source = DISPATCHER.slice(start, DISPATCHER.indexOf('\n// Page-context harvest stop', start))
    + DISPATCHER.slice(stop, DISPATCHER.indexOf('\n// Wait for DOM-stable', stop));
  class HTMLInputElement extends FakeElement {
    get value() { return this._value || ''; }
    set value(next) { this._value = String(next); }
    get type() { return (this.getAttribute('type') || 'text').toLowerCase(); }
    get id() { return this.getAttribute('id') || ''; }
    get name() { return ''; }
  }
  const field = (attrs, value) => {
    const element = new HTMLInputElement(attrs, null, 'input');
    element.value = value;
    element.className = '';
    element.textContent = '';
    return element;
  };
  const box = field({ type: 'password', id: 'pw' }, 'Typed-By-User-Pw9');
  const pin = field({ type: 'password', id: 'pin' }, '20261130');
  const qty = field({ type: 'text', id: 'qty' }, '2');
  const inputs = [box, pin, qty];
  const window = { location: { href: 'https://example.com/signup' }, __FSB_SKIP_INIT__: false };
  const context = vm.createContext({
    window,
    document: {
      documentElement: { tagName: 'HTML', className: '', textContent: '', parentElement: null, getAttribute: () => null },
      title: 'Sign up', activeElement: null,
      querySelector: () => null, querySelectorAll: (selector) => (selector === '*' ? [] : inputs.slice()),
    },
    MutationObserver: class { observe() {} disconnect() {} },
    HTMLInputElement, HTMLTextAreaElement: HTMLInputElement, Date, String, console,
    setTimeout: () => ({}), clearTimeout() {},
  });
  const harvest = vm.runInContext(`${source}\n({ start: _fsbHarvestStartInPage, stop: _fsbHarvestStopInPage })`, context);
  const started = harvest.start(null, 't', Date.now() + 1000);
  const shown = field({ type: 'text', id: 'pwshown' }, 'Typed-By-User-Pw9');
  const pinShown = field({ type: 'text', id: 'pinshown' }, '2026 1130');
  inputs[0] = shown;
  inputs[1] = pinShown;
  qty.value = '3';
  const stopped = harvest.stop('t');
  const report = buildChangeReport(started.beforeState, stopped.afterState, [], {});
  check(started.beforeState.inputValues.pw === '[hidden]' && stopped.afterState.inputValues.pwshown === '[hidden]'
      && !JSON.stringify(report).includes('Typed-By-User-Pw9'),
  'with no content script loaded, the field that replaced the box under a new id is [hidden] after the swap, and the report holds no password');
  check(report.inputs_changed.qty && report.inputs_changed.qty.after === '3', 'an ordinary field in the same report still shows its change');
  window.FSB = { logger: {}, _modules: {} };
  vm.runInContext(UTILS, context, { filename: 'content/utils.js' });
  check(stopped.afterState.inputValues.pinshown === '[hidden]', 'so is a field holding the digits of a numeric password, spaced out');
  check(window.FSB.readableValue(shown) === '[hidden]' && window.FSB.readableValue(pinShown) === '[hidden]' && window.FSB.readableValue(qty) === '3',
    'the content script, loaded afterwards, keeps those fields hidden too (one record, the same keys) and the ordinary field readable');
}

// Before a capture, every frame's content script draws the dots again.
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
  if (FSB) FSB.markFilledSecret(pass, { mask: false });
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
    // A card number FSB filled into a text field that mirrors it.
    const env = makeHtmlContext();
    const card = new HtmlNode('input', { type: 'text', name: 'cardnumber', value: '4111111111111111' });
    card.value = '4111111111111111';
    const box = new HtmlNode('div', { class: 'pay' }, [card]);
    check(env.FSB.secretSafeOuterHTML(box).includes('4111111111111111'), 'before a fill, a card field is an ordinary field');
    env.FSB.markFilledSecret(card, { mask: true });
    check(!env.FSB.secretSafeOuterHTML(box).includes('4111111111111111') && env.FSB.readableAttribute(card, 'value', '4111111111111111') === '[hidden]',
      'once FSB filled it, its mirrored number is hidden');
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
  secret.value = '4111111111111111';
  withGuard.FSB.markFilledSecret(secret, { mask: true });
  check(loadHelpers(withGuard.context).readableValue(secret) === '[hidden]', 'the snapshot helper hides a field FSB filled');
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
}

// ---- 5. the record of secret values FSB filled, and the scrub --------------------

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

// A registry on a test clock, with timers it can see.
function makeRegistry(extra) {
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
    chrome: {},
  }, extra || {}));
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
  check(out.code === 'code [hidden] sent', 'so does a one-time code of six digits or more');
  check(out.nested[0].change_report.inputs_changed[0].after === '[hidden]' && out.nested[1].attributes['data-value'] === '[hidden]'
      && out.nested[1].attributes.title === 'Card [hidden]', 'every string leaf is scrubbed, however deep (a change report, attributes)');
  check(Object.keys(out.keyed)[0] === '[hidden]', 'keys are scrubbed too');
  check(out.untouched === result.untouched, 'parts with nothing to hide are passed over, not copied');
  check(JSON.stringify(registry.scrub(1, out)) === JSON.stringify(out), 'a scrubbed result scrubs to itself');
  check(!/Sup3r|4111|123456|123 456/.test(JSON.stringify(out)), 'nothing of a filled value is left in the result');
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

function checkRegistryLifetime() {
  console.log('\n--- how long the record lasts ---');
  const t = makeRegistry();
  t.registry.note(3, PASSWORD);
  check(t.repeats.size === 1, 'while it holds a value, the worker is kept awake');
  t.tick();
  check(t.awake() === 1, 'by an API call on each beat');
  t.advance(SecretRegistry.TTL_MS - 60000);
  t.registry.note(3, CVV);
  t.advance(60001);
  check(t.registry.scrub(3, { v: PASSWORD }).v === PASSWORD && t.registry.scrub(3, { v: CVV }).v === '[hidden]',
    'a value is kept for 30 minutes from its fill, then forgotten');
  t.advance(SecretRegistry.TTL_MS);
  check(t.registry.hasAny() === false && t.repeats.size === 0 && t.timers.size === 0, 'once nothing is held, the worker may sleep again');
  t.registry.note(3, PASSWORD);
  t.registry.note(4, OTP);
  t.registry.forgetTab(3);
  check(t.registry.scrub(null, { v: PASSWORD }).v === PASSWORD && t.registry.scrub(null, { v: OTP }).v === '[hidden]',
    'a closed tab\'s values go with it, other tabs\' stay');
  t.registry.clear();
  check(t.registry.hasAny() === false && t.repeats.size === 0, 'clear() forgets everything');

  // The worker's own instance: chrome.tabs.onRemoved forgets a closed tab.
  const removed = [];
  const context = { chrome: { tabs: { onRemoved: { addListener: (fn) => removed.push(fn) } } }, console, setTimeout, clearTimeout, setInterval, clearInterval, Date };
  context.globalThis = context;
  vm.runInNewContext(REGISTRY_SOURCE, context, { filename: 'vault/secret-registry.js' });
  context.fsbSecretRegistry.note(11, PASSWORD);
  check(removed.length === 1 && context.fsbSecretRegistry.hasAny(), 'the worker listens for closed tabs as the file loads');
  removed[0](11, {});
  check(context.fsbSecretRegistry.hasAny() === false, 'and a closed tab\'s values are forgotten');

  check(!/chrome\.storage|localStorage|indexedDB|console\.|sendMessage\(|postMessage/.test(REGISTRY_SOURCE),
    'the record lives in memory only: no storage, no log line, no message carries it');
  const readers = ['extension/background.js', 'extension/ws/mcp-bridge-client.js', 'extension/ws/mcp-tool-dispatcher.js',
    'extension/ai/agent-loop.js', 'extension/ai/tool-executor.js', 'extension/utils/screenshot-capture.js', 'extension/vault/vault-fill.js']
    .filter((rel) => read(rel).includes('valuesForPage'));
  check(readers.length === 0, 'nothing outside the record reads its values (valuesForPage is for its own page calls and tests)');
}

async function checkFillsNoteSecrets() {
  console.log('\n--- every fill notes its secrets before they leave for the page ---');
  const events = [];
  let current = null;
  const fakeRegistry = {
    note(tabId, values) {
      events.push({ kind: 'note', tabId, values: values.filter((v) => typeof v === 'string' && v), fillsBefore: current ? current.fills.length : -1 });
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
    check(note && note.fillsBefore === 0 && h.fills.length === 1 && !note.values.includes('ann'),
      'a login typed in FSB\'s sheet is noted before the fill reaches the page');
  }
  {
    events.length = 0;
    const h = current = makeHarness({ secretRegistry: fakeRegistry, local: { enableSavedPayments: true }, tabUrl: 'https://shop.test/checkout', sidePanel: 'open' });
    await h.setupVault();
    const saved = await h.saveCard({ nickname: 'Travel card', cardholderName: 'Ann Lee', cardNumber: CARD_NUMBER, expiryMonth: '08', expiryYear: '2031', cvv: CVV });
    const pending = h.fillCard(saved.id, { vaultProtocol: undefined });
    await idle();
    h.answer('paymentFillApproved');
    const filled = plain(await pending);
    const note = events.find((e) => e.kind === 'note');
    check(filled.success === true && note && note.values.includes(CARD_NUMBER) && note.values.includes(CVV) && !note.values.includes('Ann Lee')
        && note.fillsBefore === 0, 'a card fill notes the card number and security code before the fill is sent');
  }
  const FILL = read('extension/vault/vault-fill.js');
  const sends = [...FILL.matchAll(/tool: '(fillCredentialFields|fillPaymentFields)'/g)].map((m) => m.index);
  check(sends.length === 3 && sends.every((at) => FILL.lastIndexOf('noteSecrets(', at) > FILL.lastIndexOf('async function', at)),
    'each of vault-fill.js\'s three fill sends notes its secrets first, in the same function');
  const BACKGROUND = read('extension/background.js');
  const retry = BACKGROUND.slice(BACKGROUND.indexOf('async function sendMessageWithRetry('));
  check(retry.indexOf('globalThis.fsbSecretRegistry?.noteFillMessage?.(tabId, message);') > 0
      && retry.indexOf('globalThis.fsbSecretRegistry?.noteFillMessage?.(tabId, message);') < retry.indexOf('chrome.tabs.get(tabId)'),
  'every fill message background.js delivers to a content script is noted before anything else');
  const direct = BACKGROUND.slice(BACKGROUND.indexOf('async function fillCredentialsOnPageDirect('));
  check(direct.indexOf('globalThis.fsbSecretRegistry?.note?.(tabId, [password]);') > 0
      && direct.indexOf('globalThis.fsbSecretRegistry?.note?.(tabId, [password]);') < direct.indexOf('chrome.scripting.executeScript'),
  'autopilot\'s own sign-in notes the password before it reaches the page');
  const loads = BACKGROUND.indexOf("importScripts('vault/secret-registry.js')");
  check(loads > 0 && loads < BACKGROUND.indexOf("'lib/xmldom.min.js'"), 'the worker loads the record on its own, ahead of the vault');
}

async function checkEgressPaths() {
  console.log('\n--- every way a tool result leaves FSB goes through the scrub ---');
  const { registry } = makeRegistry();
  registry.note(41, [PASSWORD, CVV]);
  const leaks = (value) => /Sup3r-Secret|"737"/.test(typeof value === 'string' ? value : JSON.stringify(value));

  // MCP: every frame on the socket.
  const sendSlice = BRIDGE.slice(BRIDGE.indexOf('  _send(data) {'), BRIDGE.indexOf('  async _sendExtensionState() {'));
  const frames = [];
  const bridgeContext = { WebSocket: { OPEN: 1 }, JSON, globalThis: null, fsbSecretRegistry: registry };
  bridgeContext.globalThis = bridgeContext;
  const fakeBridge = vm.runInNewContext(`({${sendSlice.replace(/\n  }\n\n  \/\/ Every secret/, '\n  },\n\n  // Every secret')}})`, bridgeContext);
  fakeBridge._ws = { readyState: 1, send: (text) => frames.push(text) };
  fakeBridge._send({ id: 'm1', type: 'mcp:result', payload: { success: true, text: PASSWORD, value: CVV } });
  fakeBridge._send({ id: 'm2', type: 'mcp:error', payload: { success: false, error: 'boom ' + PASSWORD } });
  check(frames.length === 2 && !leaks(frames[0]) && !leaks(frames[1]) && frames[0].includes('[hidden]'),
    'MCP: every frame the bridge sends (results, errors, progress) is scrubbed with every live value');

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

  // Autopilot: each tool result, and the request as it leaves.
  const LOOP = read('extension/ai/agent-loop.js');
  const pushAt = LOOP.indexOf('      result = _al_scrubSecrets(callTabId, result);\n      toolResults.push({ callId: call.id, name: call.name, result: result });');
  check(pushAt > 0 && LOOP.indexOf('var callTabId = session.tabId;') < pushAt
      && pushAt < LOOP.indexOf('var resultMsg = _formatToolResult('), 'autopilot: a tool result is scrubbed for its tab before it joins the conversation');
  const bodyAt = LOOP.indexOf('  requestBody = _al_scrubSecrets(null, requestBody);');
  check(bodyAt > LOOP.indexOf('async function callProviderWithTools(') && bodyAt < LOOP.indexOf('var bridgeResponse = await executeViaBridge('),
    'autopilot: the whole request is scrubbed again, with every live value, before it is sent');
  const PROVIDER = read('extension/ai/universal-provider.js');
  const sendAt = PROVIDER.indexOf('  async sendRequest(requestBody, options = {}) {');
  check(sendAt > 0 && PROVIDER.indexOf('requestBody = secretRegistry.scrub(null, requestBody);', sendAt) > sendAt
      && PROVIDER.indexOf('requestBody = secretRegistry.scrub(null, requestBody);', sendAt) < PROVIDER.indexOf('this.fetchWithTimeout(', sendAt),
  'the older provider path scrubs its request before it is sent too');
  const loopProbe = require('child_process').spawnSync(process.execPath, ['-e', `
    let body = null;
    globalThis.chrome = { runtime: { id: 't', sendMessage: async (e) => { if (e && e.type === 'lattice-provider-execute') { body = e.requestBody; return { ok: true, response: { rawResponse: {} } }; } } } };
    const R = require('./extension/vault/secret-registry.js');
    globalThis.fsbSecretRegistry.note(41, ${JSON.stringify(PASSWORD)});
    require('./extension/ai/lattice-provider-bridge.js');
    const { callProviderWithTools } = require('./extension/ai/agent-loop.js');
    callProviderWithTools({ config: { keyField: 'apiKey' }, settings: { apiKey: 'k' }, model: 'm' }, 'm', null,
      [{ role: 'system', content: 'task' }, { role: 'user', content: 'page says ${PASSWORD}' }], [], 'openai')
      .then(() => { console.log(JSON.stringify(body)); process.exit(0); }, (e) => { console.log('ERR ' + e.message); process.exit(0); });
  `], { cwd: path.join(__dirname, '..'), encoding: 'utf8', timeout: 20000 });
  const sentBody = String(loopProbe.stdout || '').trim().split('\n').pop();
  check(/page says \[hidden\]/.test(sentBody) && !sentBody.includes(PASSWORD), 'autopilot: what reaches the provider holds no filled value');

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
  logger._storeDOMSnapshot('s1', 1, { url: 'https://example.com', elements: [{ value: PASSWORD, text: 'x' }] });
  check(!leaks(logger.logs) && !leaks(logger.actionRecords) && !leaks(logger._domSnapshots),
    'the automation log, its action records and its stored page snapshots keep no filled value (get_logs reads these)');
}

// A small page for secretFieldsInPage (vault/secret-registry.js): elements
// with inline styles, open and closed shadow roots, and frames.
function makePage() {
  const timers = [];
  const closedRoots = new WeakMap();
  class Style {
    constructor(value, priority) { this.props = {}; if (value) this.props['-webkit-text-security'] = { value, priority: priority || '' }; this.frozen = false; }
    getPropertyValue(name) { return this.props[name] ? this.props[name].value : ''; }
    getPropertyPriority(name) { return this.props[name] ? this.props[name].priority : ''; }
    setProperty(name, value, priority) { if (this.frozen) throw new Error('frozen'); this.props[name] = { value, priority: priority || '' }; }
    removeProperty(name) { delete this.props[name]; }
  }
  const node = (tag, attrs, children) => {
    const element = Object.assign({ tagName: tag.toUpperCase(), children: children || [], style: new Style(), shadowRoot: null }, attrs || {});
    return element;
  };
  const field = (value, attrs, inline) => {
    const element = node((attrs && attrs.tag) || 'input', Object.assign({ value }, attrs || {}));
    if (inline) element.style = new Style(inline.value, inline.priority);
    return element;
  };
  const rootOf = (children) => ({
    children,
    querySelectorAll(selector) {
      const out = [];
      const walk = (list) => list.forEach((child) => { out.push(child); walk(child.children || []); });
      walk(this.children);
      return selector === '*' ? out : out.filter((element) => element.tagName === 'INPUT' || element.tagName === 'TEXTAREA');
    },
    querySelector(selector) { return this.querySelectorAll('*').find((element) => '#' + element.id === selector) || null; },
  });
  const context = {
    setTimeout: (fn, ms) => { timers.push({ fn, ms }); return timers.length; },
    clearTimeout: (id) => { if (timers[id - 1]) timers[id - 1].cleared = true; },
    chrome: { dom: { openOrClosedShadowRoot: (element) => closedRoots.get(element) || element.shadowRoot || null } },
  };
  context.globalThis = context;
  return { context, timers, field, node, rootOf, closedRoots, Style };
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

  // The capture engine asks the record for the tab, in the top frame only.
  const engine = require('../extension/utils/screenshot-capture.js');
  const png = Buffer.alloc(24);
  Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]).copy(png, 0);
  png.writeUInt32BE(800, 16);
  png.writeUInt32BE(600, 20);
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
          if (extra && extra.maskError && request.func.name === 'secretFieldsInPage' && request.args[0] === 'mask') throw new Error(extra.maskError);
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
  check(run.result.success === true && masks.length === 2 && unmasks.length === 1, 'a capture draws the dots twice and puts them back once');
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
  const restricted = await capture(masked, { maskError: 'Cannot access a chrome:// URL' });
  check(restricted.result.success === true, 'a page Chrome keeps scripts off (where FSB filled nothing) is captured as before');
  check(!/maskFilledSecrets|allFrames: true, func: secret/.test(read('extension/utils/screenshot-capture.js')),
    'the capture no longer asks the content script to redraw dots it drew at fill time');
}

// ---- set_attribute on a field holding a filled value -------------------------------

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
  t.registry.note(41, [PASSWORD, '4321']);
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
  'a field holding no filled value may change; a long value counts on every tab, a short one only where it was filled');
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

// ---- 4. vault_sheet_open --------------------------------------------------------------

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
  // ai/agent-loop.js calls it. It may not click, type or capture there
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
  checkUtils();
  await checkFills();
  await checkTypeReadBack();
  await checkChangeReport();
  await checkFieldGuard();
  await checkActionStates();
  await checkChangeReportAfterUnmasking();
  await checkReplacementFields();
  await checkEditedValues();
  await checkShortNumbers();
  await checkChanceMatches();
  await checkFilledValueWatch();
  checkHiddenOnBothSides();
  checkTypedPasswordSwapReport();
  checkMirroredAttributes();
  checkDomAnalysis();
  await checkSheetGuard();
  checkScrubRules();
  checkRegistryLifetime();
  await checkFillsNoteSecrets();
  await checkEgressPaths();
  await checkCaptureMasking();
  await checkAttributeRefusal();
  finished = true;
  console.log(`\nvault-read-guard: ${passed} passed, ${failed} failed`);
  process.exit(failed > 0 ? 1 : 0);
}

run().catch((error) => {
  console.error(error);
  process.exit(1);
});
