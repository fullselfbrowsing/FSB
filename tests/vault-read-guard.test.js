'use strict';

/**
 * The read-back guard around vault fills.
 *
 *   1. extension/content/utils.js: fields FSB filled with a secret, and
 *      every password box, read as '[hidden]' in FSB's own reads; filled
 *      code, card-number and security-code fields are drawn as dots
 *      (-webkit-text-security), so a screenshot shows none of them.
 *   2. extension/content/actions.js: the login and card fills mark what they
 *      filled (password, one-time code, card number, security code), and
 *      get_text and get_attribute('value') read them as '[hidden]'.
 *   3. extension/content/dom-analysis.js: the forms in the page context,
 *      the snapshot's "= value" and each element's value read the same way.
 *   4. While FSB's vault sheet asks on a tab, tools that could click, type
 *      or capture there are refused with vault_sheet_open
 *      (fsbVaultFill.sheetGuard), in mcp-bridge-client.js's action path and
 *      in the capture_screenshot route; read-only tools and other tabs are
 *      left alone, and the guard lifts once the ask ends.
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
    };
  }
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
    focus() {}
    dispatchEvent() { return true; }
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
  const context = Object.assign({
    window,
    document: { body, documentElement, querySelectorAll: () => inputs.slice() },
    HTMLInputElement,
    HTMLTextAreaElement,
    Event: class Event { constructor(type) { this.type = type; } },
    console,
  }, extra || {});
  context.globalThis = context;
  vm.runInNewContext(UTILS, context, { filename: 'content/utils.js' });
  const FSB = window.FSB;
  context.FSB = FSB;
  return { context, FSB, input, form, wrapper: (parent) => new FakeElement({}, parent || form), HTMLInputElement };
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
  const pass = env.input({ type: 'password', value: 'mirrored-secret' });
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
}

// ---- 3. dom-analysis.js ------------------------------------------------------------

function checkDomAnalysis() {
  console.log('\n--- FSB\'s page snapshots ---');
  const start = DOM_ANALYSIS.indexOf('  function readableValue(element) {');
  const end = DOM_ANALYSIS.indexOf('\n  }\n', start) + 4;
  const helper = DOM_ANALYSIS.slice(start, end);
  const withGuard = makeContentContext();
  const secret = withGuard.input({ type: 'text' });
  secret.value = '4111111111111111';
  withGuard.FSB.markFilledSecret(secret, { mask: true });
  const readable = vm.runInNewContext(`(function () { ${helper}\n return readableValue; })()`, withGuard.context);
  check(readable(secret) === '[hidden]', 'the snapshot helper hides a field FSB filled');
  const bare = { FSB: {} };
  const fallback = vm.runInNewContext(`(function () { ${helper}\n return readableValue; })()`, bare);
  check(fallback({ type: 'password', value: 'hunter2' }) === '[hidden]' && fallback({ type: 'text', value: 'a' }) === 'a',
    'without the guard it still hides password boxes');
  check(DOM_ANALYSIS.includes('          value: readableValue(field)')
      && /const shownValue = String\(readableValue\(node\)\);\n\s+const truncVal = shownValue\.length > 40/.test(DOM_ANALYSIS)
      && DOM_ANALYSIS.includes("          elementData.value = readableValue(node) || '';"),
  'the forms, the snapshot\'s "= value" and each element\'s value all read through it');
  check(!/field\.type === 'password' \? '\[hidden\]' : field\.value/.test(DOM_ANALYSIS)
      && !/const truncVal = node\.value\.length > 40/.test(DOM_ANALYSIS)
      && !/elementData\.value = node\.value \|\| ''/.test(DOM_ANALYSIS), 'no raw value read is left at those places');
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
  Object.assign(global, savedGlobals);

  // The action path in mcp-bridge-client.js: refused after the tab is
  // resolved, before the visual-session tick and before anything runs.
  const action = BRIDGE.slice(BRIDGE.indexOf('  async _handleExecuteAction(payload) {'));
  const guardAt = action.indexOf('vaultFill.sheetGuard(tabId, toolName, !!(toolDef && toolDef._readOnly === true))');
  check(guardAt > action.indexOf('const tab = { id: tabId };') && guardAt < action.indexOf('await this._recordVisualSessionTickIfPresent(tabId, agentId, payload);')
      && guardAt < action.indexOf('const rawExecuteFn = async () => {') && action.indexOf('if (sheetRefusal) return sheetRefusal;') > guardAt,
  'manual tools on the tab are refused right after the tab is resolved, before they run');
  check(guardAt > 0 && /const vaultFill = typeof globalThis !== 'undefined' \? globalThis\.fsbVaultFill : null;/.test(action.slice(0, guardAt)),
    'the guard is the fill layer\'s, told whether the tool only reads');
  const route = DISPATCHER.slice(DISPATCHER.indexOf('async function handleCaptureScreenshotMessageRoute('));
  check(route.indexOf("vaultFill.sheetGuard(resolved.tabId, 'capture_screenshot', true)") > 0
      && route.indexOf("vaultFill.sheetGuard(resolved.tabId, 'capture_screenshot', true)") < route.indexOf('return engine.capture(payload, resolved.tabId);'),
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
