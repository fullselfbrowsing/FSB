'use strict';

// extension/utils/onepassword-client.js: the service-worker side of 1Password.
// Checks that only the page origin is sent, fills land only on that origin
// (scheme, host, and port), fill results carry no secrets, cards are read only
// after a trusted approval for the same merchant, the autopilot refuses to
// guess between logins, and transport failures map to actionable codes.

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '..', 'extension', 'utils', 'onepassword-client.js'), 'utf8');
const EXT_ID = 'fsb-test-extension';

let passed = 0;
async function check(name, fn) {
  try {
    await fn();
    passed += 1;
    console.log('  PASS:', name);
  } catch (error) {
    console.error('  FAIL:', name);
    throw error;
  }
}

function makeEnv({
  tabUrls = ['https://example.com/login?next=/home'],
  responses = {},
  connected = true,
  transportError = null,
  pairingStatus = 'paired',
  // Stands in for background.js's fsbEnsureAgentBridgeReady; null leaves it out.
  ensureReady = null,
  // Whether the side panel answers the card prompt with { shown: true }.
  panelShows = true,
} = {}) {
  const requests = [];
  const pairing = { status: pairingStatus, ensureCalls: 0 };
  const listeners = new Set();
  const runtimeSent = [];
  let tabCall = 0;
  const chrome = {
    runtime: {
      id: EXT_ID,
      onMessage: {
        addListener: (fn) => listeners.add(fn),
        removeListener: (fn) => listeners.delete(fn),
      },
      sendMessage: async (message) => {
        runtimeSent.push(message);
        // The side panel confirms it put the card prompt on screen.
        return message && message.action === 'paymentFillConfirmation' && panelShows ? { shown: true } : undefined;
      },
    },
    tabs: {
      get: async (tabId) => {
        const url = tabUrls[Math.min(tabCall, tabUrls.length - 1)];
        tabCall += 1;
        return { id: tabId, url };
      },
    },
  };
  const mcpBridgeClient = {
    isConnected: connected,
    getState: () => ({ connected, pairingStatus: pairing.status }),
    async sendExtRequest(method, payload) {
      requests.push({ method, payload: JSON.parse(JSON.stringify(payload)) });
      if (transportError) throw transportError;
      const answer = responses[method];
      return typeof answer === 'function' ? answer(payload) : answer;
    },
  };
  const context = {
    chrome,
    mcpBridgeClient,
    armMcpBridge: () => {},
    ...(ensureReady ? {
      fsbEnsureAgentBridgeReady: async () => {
        pairing.ensureCalls += 1;
        return ensureReady(pairing);
      },
    } : {}),
    URL,
    console,
    crypto: require('node:crypto').webcrypto,
    Uint8Array,
    // Bridge polling sleeps collapse to 0ms; the 2-minute approval timeout stays real.
    setTimeout: (fn, ms) => setTimeout(fn, ms >= 1000 ? ms : 0),
    clearTimeout: (handle) => clearTimeout(handle),
    Promise,
  };
  context.self = context;
  context.globalThis = context;
  vm.runInNewContext(source, context, { filename: 'onepassword-client.js' });
  const deliver = (message, sender) => {
    for (const listener of [...listeners]) listener(message, sender, () => {});
  };
  return { api: context.fsbOnePassword, requests, runtimeSent, deliver, listeners, pairing, context };
}

// The service worker loads mcp-bridge-client.js, which declares the client as
// a top-level const, before this file. Such a binding is shared by name across
// importScripts files but is never a property of self, so this loads both
// scripts into one context the same way instead of placing a fake on self.
async function statusThroughDeclaredBridge() {
  const requests = [];
  const context = vm.createContext({
    chrome: { runtime: { id: EXT_ID, onMessage: { addListener() {}, removeListener() {} } } },
    URL,
    console,
    setTimeout: (fn, ms) => setTimeout(fn, ms >= 1000 ? ms : 0),
    clearTimeout,
    Promise,
    recordBridgeRequest: (method, payload) => {
      requests.push({ method, payload });
      return { ok: true, status: { configured: true } };
    },
  });
  context.self = context;
  vm.runInContext(`
    const mcpBridgeClient = {
      isConnected: true,
      getState() { return { connected: true, pairingStatus: 'paired' }; },
      async sendExtRequest(method, payload) { return recordBridgeRequest(method, payload); },
    };
    function armMcpBridge() {}
  `, context, { filename: 'mcp-bridge-client.js' });
  vm.runInContext(source, context, { filename: 'onepassword-client.js' });
  return { result: await context.fsbOnePassword.status(), requests, onSelf: context.mcpBridgeClient };
}

// --- content-script fill (extension/content/actions.js) --------------------
// Runs fillCredentialFields and its helpers from the real file against a small
// fake DOM: elements with parents, attributes, labels, visibility, and a value
// setter on the input prototype.

const actionsSource = fs.readFileSync(path.join(__dirname, '..', 'extension', 'content', 'actions.js'), 'utf8');
const fillStart = actionsSource.indexOf('  const OTP_FIELD_PATTERN');
const fillEnd = actionsSource.indexOf('  tools.fillPaymentFields = ');
assert.ok(fillStart > 0 && fillEnd > fillStart, 'actions.js credential fill block not found');
const fillSource = actionsSource.slice(fillStart, fillEnd);

class FakeElement {
  constructor(attrs = {}, parent = null, tagName = 'div') {
    this.attrs = { ...attrs };
    this.parentElement = parent;
    this.tagName = tagName;
    this.visible = true;
  }
  getAttribute(name) {
    return Object.prototype.hasOwnProperty.call(this.attrs, name) ? String(this.attrs[name]) : null;
  }
  contains(other) {
    for (let node = other; node; node = node.parentElement) if (node === this) return true;
    return false;
  }
  // Tag names and [role="group"] only, which is all the fill code asks for.
  closest(selectors) {
    const wanted = selectors.split(',').map((entry) => entry.trim());
    for (let node = this; node; node = node.parentElement) {
      if (wanted.some((sel) => (sel === '[role="group"]' ? node.getAttribute('role') === 'group' : node.tagName === sel))) {
        return node;
      }
    }
    return null;
  }
  get offsetParent() { return this.visible ? (this.parentElement || {}) : null; }
}

function makeFillDom() {
  class HTMLInputElement extends FakeElement {
    get value() { return this._value || ''; }
    set value(next) { this._value = String(next); }
    get type() { return (this.getAttribute('type') || 'text').toLowerCase(); }
    get name() { return this.getAttribute('name') || ''; }
    get id() { return this.getAttribute('id') || ''; }
    get labels() { return this.labelText ? [{ textContent: this.labelText }] : []; }
    focus() {}
    dispatchEvent() { return true; }
  }
  class HTMLTextAreaElement extends HTMLInputElement {}
  const documentElement = new FakeElement({}, null, 'html');
  const body = new FakeElement({}, documentElement, 'body');
  const form = new FakeElement({}, body, 'form');
  const inputs = [];
  const input = (attrs, parent = form, extra = {}) => {
    const element = Object.assign(new HTMLInputElement(attrs, parent, 'input'), extra);
    inputs.push(element);
    return element;
  };
  const tools = {};
  const context = {
    tools,
    window: { location: { origin: 'https://example.com' } },
    document: { body, documentElement, querySelectorAll: () => inputs.slice() },
    HTMLInputElement,
    HTMLTextAreaElement,
    Event: class Event { constructor(type) { this.type = type; } },
    FSB: {
      inferElementPurpose(element) {
        if (element.type === 'password') return { role: 'credential-input', intent: 'password' };
        if (element.purpose === 'username') return { role: 'credential-input', intent: 'username' };
        return null;
      },
    },
  };
  vm.runInNewContext(fillSource, context, { filename: 'actions.js' });
  const fill = (params) => tools.fillCredentialFields({ expectedOrigin: 'https://example.com', ...params });
  return { form, input, fill, wrapper: (parent = form) => new FakeElement({}, parent) };
}

const trusted = { id: EXT_ID, url: `chrome-extension://${EXT_ID}/ui/sidepanel.html` };
const login = { id: 'v:a', title: 'Example', username: 'alice', password: 'hunter2', oneTimeCode: '123456', match: 'exact' };
const card = {
  id: 'v:c', title: 'Visa', cardBrand: 'visa', last4: '1111', cardNumber: '4111111111111111', cvv: '737',
  expiryMonth: '12', expiryYear: '2031', cardholderName: 'Alice', addressLine1: '1 Main St', city: 'Chicago',
  stateRegion: 'IL', postalCode: '60601', country: 'US',
};

async function waitFor(predicate) {
  for (let i = 0; i < 200; i += 1) {
    if (predicate()) return;
    await new Promise((resolve) => setImmediate(resolve));
  }
  throw new Error('condition not reached');
}

async function run() {
  console.log('\n--- logins ---');
  await check('only the page origin goes to the server, and the fill carries the secrets', async () => {
    const env = makeEnv({ responses: { 'onepassword.resolve-login': { ok: true, login } } });
    const sent = [];
    const result = await env.api.fillLoginInTab(7, { itemId: 'v:a', requireUnique: true }, async (tabId, message) => {
      sent.push({ tabId, message });
      return { success: true, filled: ['username', 'password'], fieldsFound: { username: true, password: true } };
    });
    assert.deepEqual(env.requests, [{
      method: 'onepassword.resolve-login',
      payload: { url: 'https://example.com', itemId: 'v:a', requireUnique: true },
    }]);
    assert.equal(sent[0].tabId, 7);
    assert.equal(sent[0].message.tool, 'fillCredentialFields');
    assert.deepEqual(JSON.parse(JSON.stringify(sent[0].message.params)), {
      username: 'alice', password: 'hunter2', oneTimeCode: '123456', expectedOrigin: 'https://example.com',
    }, 'the content script is told which origin the login is for');
    assert.equal(result.success, true);
    assert.equal(result.site, 'example.com');
    const serialized = JSON.stringify(result);
    assert.ok(!serialized.includes('hunter2') && !serialized.includes('123456'), 'result carries no secrets');
  });
  await check('non-web tabs are refused before asking 1Password', async () => {
    const env = makeEnv({ tabUrls: ['chrome://settings'] });
    const result = await env.api.fillLoginInTab(7, {}, async () => assert.fail('must not fill'));
    assert.equal(result.errorCode, 'unsupported_page');
    assert.equal(env.requests.length, 0);
  });
  await check('ambiguous logins come back as metadata-only candidates', async () => {
    const env = makeEnv({
      responses: {
        'onepassword.resolve-login': {
          ok: false, errorCode: 'multiple_credentials', error: 'pick one',
          candidates: [{ id: 'v:a', title: 'A', username: 'a', password: 'leak' }],
        },
      },
    });
    const result = await env.api.fillLoginInTab(7, { requireUnique: true }, async () => assert.fail('must not fill'));
    assert.equal(result.errorCode, 'multiple_credentials');
    assert.deepEqual(JSON.parse(JSON.stringify(result.candidates)), [{ id: 'v:a', title: 'A', username: 'a' }]);
  });
  await check('candidates name the vault that holds each, so copies in two vaults can be told apart', async () => {
    const env = makeEnv({
      responses: {
        'onepassword.resolve-login': {
          ok: false, errorCode: 'multiple_credentials', error: 'pick one',
          candidates: [
            { id: 'vP:x', title: 'Netflix', username: 'a@b.com', vault: 'Personal', password: 'leak' },
            { id: 'vS:y', title: 'Netflix', username: 'a@b.com', vault: 'Shared' },
          ],
        },
      },
    });
    const result = await env.api.fillLoginInTab(7, { requireUnique: true }, async () => assert.fail('must not fill'));
    assert.deepEqual(JSON.parse(JSON.stringify(result.candidates)), [
      { id: 'vP:x', title: 'Netflix', username: 'a@b.com', vault: 'Personal' },
      { id: 'vS:y', title: 'Netflix', username: 'a@b.com', vault: 'Shared' },
    ]);
  });
  for (const [label, moved] of [
    ['another site', 'https://evil.test/login'],
    ['http on the same host', 'http://example.com/login'],
    ['another port on the same host', 'https://example.com:8443/login'],
  ]) {
    await check(`a tab that moves to ${label} while 1Password answers is not filled`, async () => {
      const env = makeEnv({
        tabUrls: ['https://example.com/login', moved],
        responses: { 'onepassword.resolve-login': { ok: true, login } },
      });
      const result = await env.api.fillLoginInTab(7, {}, async () => assert.fail('must not fill'));
      assert.equal(result.success, false);
      assert.equal(result.errorCode, 'page_changed');
      assert.ok(!JSON.stringify(result).includes('hunter2'));
    });
  }
  await check('a path change on the same origin still fills', async () => {
    const env = makeEnv({
      tabUrls: ['https://example.com/login', 'https://example.com/login?step=2'],
      responses: { 'onepassword.resolve-login': { ok: true, login } },
    });
    let fills = 0;
    const result = await env.api.fillLoginInTab(7, {}, async () => { fills += 1; return { success: true, filled: ['password'] }; });
    assert.equal(result.success, true);
    assert.equal(fills, 1);
  });

  console.log('\n--- cards ---');
  function cardEnv(tabUrls) {
    return makeEnv({
      tabUrls,
      responses: {
        'onepassword.describe-card': { ok: true, card: { id: 'v:c', cardBrand: 'visa', last4: '1111' } },
        'onepassword.resolve-card': { ok: true, card },
      },
    });
  }
  await check('the card is read only after a trusted approval', async () => {
    const env = cardEnv(['https://shop.test/checkout']);
    const fills = [];
    const pending = env.api.fillCardInTab(9, 'v:c', async (tabId, message) => {
      fills.push(message);
      return { success: true, filled: ['cc-number'], totalFieldsDetected: 4 };
    });
    await waitFor(() => env.runtimeSent.length === 1);
    const { requestId, ...prompt } = JSON.parse(JSON.stringify(env.runtimeSent[0]));
    assert.match(requestId, /^[0-9a-f]{24}$/, 'each prompt carries its own request id');
    assert.deepEqual(prompt, {
      action: 'paymentFillConfirmation', paymentMethodId: 'v:c', cardBrand: 'visa', last4: '1111', merchantDomain: 'shop.test',
      title: '', expiryMonth: '', expiryYearLast2: '',
    });
    env.deliver({ action: 'paymentFillApproved', paymentMethodId: 'v:c', requestId: 'f'.repeat(24) }, trusted);
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(env.requests.length, 1, 'an answer for another prompt is ignored');
    assert.deepEqual(env.requests.map((request) => request.method), ['onepassword.describe-card'], 'no card read before approval');
    env.deliver({ action: 'paymentFillApproved', paymentMethodId: 'v:c', requestId: env.runtimeSent[0].requestId }, { id: EXT_ID, url: 'https://shop.test/checkout' });
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(env.requests.length, 1, 'an approval from a web page is ignored');
    env.deliver({ action: 'paymentFillApproved', paymentMethodId: 'v:c', requestId: env.runtimeSent[0].requestId }, trusted);
    const result = await pending;
    assert.deepEqual(env.requests.map((request) => request.method), ['onepassword.describe-card', 'onepassword.resolve-card']);
    assert.equal(fills[0].tool, 'fillPaymentFields');
    assert.equal(fills[0].params.cardNumber, '4111111111111111');
    assert.equal(fills[0].params.expectedOrigin, 'https://shop.test');
    assert.deepEqual(JSON.parse(JSON.stringify(fills[0].params.billingAddress)), {
      line1: '1 Main St', line2: '', city: 'Chicago', region: 'IL', postalCode: '60601', country: 'US',
    }, 'billing goes in the shape fillPaymentFields reads');
    assert.equal(result.success, true);
    assert.ok(!JSON.stringify(result).includes('4111111111111111') && !JSON.stringify(result).includes('737'));
  });
  await check('a declined fill never reads the card', async () => {
    const env = cardEnv(['https://shop.test/checkout']);
    const pending = env.api.fillCardInTab(9, 'v:c', async () => assert.fail('must not fill'));
    await waitFor(() => env.runtimeSent.length === 1);
    env.deliver({ action: 'paymentFillDenied', paymentMethodId: 'v:c', requestId: env.runtimeSent[0].requestId }, trusted);
    const result = await pending;
    assert.equal(result.declined, true);
    assert.equal(result.reason, 'user_declined');
    assert.deepEqual(env.requests.map((request) => request.method), ['onepassword.describe-card']);
  });
  await check('a tab that moved to another site after approval is refused', async () => {
    const env = cardEnv(['https://shop.test/checkout', 'https://evil.test/pay']);
    const pending = env.api.fillCardInTab(9, 'v:c', async () => assert.fail('must not fill'));
    await waitFor(() => env.runtimeSent.length === 1);
    env.deliver({ action: 'paymentFillApproved', paymentMethodId: 'v:c', requestId: env.runtimeSent[0].requestId }, trusted);
    const result = await pending;
    assert.equal(result.success, false);
    assert.equal(result.errorCode, 'merchant_changed');
    assert.deepEqual(env.requests.map((request) => request.method), ['onepassword.describe-card']);
  });
  for (const [label, moved] of [
    ['http on the same host', 'http://shop.test/checkout'],
    ['another port on the same host', 'https://shop.test:8443/checkout'],
  ]) {
    await check(`a tab that moves to ${label} after approval is refused`, async () => {
      const env = cardEnv(['https://shop.test/checkout', moved]);
      const pending = env.api.fillCardInTab(9, 'v:c', async () => assert.fail('must not fill'));
      await waitFor(() => env.runtimeSent.length === 1);
      env.deliver({ action: 'paymentFillApproved', paymentMethodId: 'v:c', requestId: env.runtimeSent[0].requestId }, trusted);
      const result = await pending;
      assert.equal(result.errorCode, 'merchant_changed');
      assert.deepEqual(env.requests.map((request) => request.method), ['onepassword.describe-card']);
    });
  }
  await check('a tab that moves while the card is read is not filled', async () => {
    const env = cardEnv(['https://shop.test/checkout', 'https://shop.test/checkout', 'https://evil.test/pay']);
    const pending = env.api.fillCardInTab(9, 'v:c', async () => assert.fail('must not fill'));
    await waitFor(() => env.runtimeSent.length === 1);
    env.deliver({ action: 'paymentFillApproved', paymentMethodId: 'v:c', requestId: env.runtimeSent[0].requestId }, trusted);
    const result = await pending;
    assert.equal(result.errorCode, 'merchant_changed');
    assert.deepEqual(env.requests.map((request) => request.method), ['onepassword.describe-card', 'onepassword.resolve-card']);
    assert.ok(!JSON.stringify(result).includes('4111111111111111'));
  });
  for (const [url, shown] of [
    ['https://shop.test:8443/checkout', 'shop.test:8443'],
  ]) {
    await check(`the approval prompt names ${shown}`, async () => {
      const env = cardEnv([url]);
      const pending = env.api.fillCardInTab(9, 'v:c', async () => assert.fail('must not fill'));
      await waitFor(() => env.runtimeSent.length === 1);
      assert.equal(env.runtimeSent[0].merchantDomain, shown);
      env.deliver({ action: 'paymentFillDenied', paymentMethodId: 'v:c', requestId: env.runtimeSent[0].requestId }, trusted);
      await pending;
    });
  }
  await check('a second prompt replaces the first, so one click cannot approve two fills', async () => {
    const env = cardEnv(['https://shop.test/checkout']);
    const first = env.api.fillCardInTab(9, 'v:c', async () => assert.fail('the replaced fill must not run'));
    await waitFor(() => env.runtimeSent.length === 1);
    const second = env.api.fillCardInTab(9, 'v:c', async () => ({ success: true, filled: ['cc-number'], totalFieldsDetected: 1 }));
    const firstResult = await first;
    assert.equal(firstResult.reason, 'replaced');
    await waitFor(() => env.runtimeSent.length === 2);
    env.deliver({ action: 'paymentFillApproved', paymentMethodId: 'v:c', requestId: env.runtimeSent[0].requestId }, trusted);
    await new Promise((resolve) => setImmediate(resolve));
    assert.ok(!env.requests.some((r) => r.method === 'onepassword.resolve-card'), 'the old prompt id approves nothing');
    env.deliver({ action: 'paymentFillApproved', paymentMethodId: 'v:c', requestId: env.runtimeSent[1].requestId }, trusted);
    assert.equal((await second).success, true);
  });
  await check('no side panel to show the prompt settles at once, not after 2 minutes', async () => {
    const env = makeEnv({
      tabUrls: ['https://shop.test/checkout'],
      panelShows: false,
      responses: { 'onepassword.describe-card': { ok: true, card: { id: 'v:c', cardBrand: 'visa', last4: '1111' } } },
    });
    const started = Date.now();
    const result = await env.api.fillCardInTab(9, 'v:c', async () => assert.fail('must not fill'));
    assert.equal(result.errorCode, 'payment_not_approved');
    assert.equal(result.reason, 'sidepanel_unavailable');
    assert.ok(Date.now() - started < 1000, 'no 2-minute wait');
    assert.ok(!env.requests.some((r) => r.method === 'onepassword.resolve-card'));
  });
  await check('cards are never read for an http page, and nobody is asked', async () => {
    const env = cardEnv(['http://shop.test/checkout']);
    const result = await env.api.fillCardInTab(9, 'v:c', async () => assert.fail('must not fill'));
    assert.equal(result.errorCode, 'card_requires_https');
    assert.match(result.error, /http:\/\/shop\.test is not https/);
    assert.equal(env.runtimeSent.length, 0, 'no approval prompt');
    assert.ok(!env.requests.some((r) => /card/.test(r.method)), 'nothing asked of 1Password');
  });
  await check('over MCP (confirm: agent) the card fills with no side-panel prompt', async () => {
    const env = cardEnv(['https://shop.test/checkout']);
    const fills = [];
    const pills = [];
    const result = await env.api.fillCardInTab(9, 'v:c', async (tabId, message) => {
      fills.push(message);
      return { success: true, filled: ['cc-number', 'cc-exp', 'cc-csc', 'cc-name'], totalFieldsDetected: 4 };
    }, { confirm: 'agent' }, { status: async (state) => { pills.push(state); return { shown: true }; } });
    assert.equal(result.success, true);
    assert.equal(env.runtimeSent.length, 0, 'no approval prompt');
    assert.equal(fills.length, 1);
    assert.equal(fills[0].params.expectedOrigin, 'https://shop.test');
    assert.deepEqual(pills.map((p) => p.phase), ['checking', 'filling_card', 'card_filled']);
    assert.ok(!JSON.stringify(pills).includes('4111'), 'no card number in pill states');
    assert.ok(!JSON.stringify(result).includes('4111111111111111'));
  });
  await check('over MCP a tab that moves before the read is still refused', async () => {
    const env = cardEnv(['https://shop.test/checkout', 'https://evil.test/']);
    const result = await env.api.fillCardInTab(9, 'v:c', async () => assert.fail('must not fill'), { confirm: 'agent' });
    assert.equal(result.errorCode, 'merchant_changed');
    assert.ok(!env.requests.some((r) => r.method === 'onepassword.resolve-card'), 'the card is not read');
  });

  console.log('\n--- content-script fills check the receiving document ---');
  {
    const actions = fs.readFileSync(path.join(__dirname, '..', 'extension', 'content', 'actions.js'), 'utf8');
    const start = actions.indexOf('  const OTP_FIELD_PATTERN');
    const end = actions.indexOf('  FSB.clickAtCoordinates = clickAtCoordinates;');
    assert.ok(start > 0 && end > start, 'fill tools found in content/actions.js');
    const loadFillTools = (origin) => {
      const domReads = { count: 0 };
      const context = {
        tools: {},
        window: { location: { origin } },
        document: { querySelectorAll: () => { domReads.count += 1; return []; } },
        FSB: { inferElementPurpose: () => null },
      };
      vm.runInNewContext(actions.slice(start, end), context);
      return { tools: context.tools, domReads };
    };
    await check('a login meant for another origin is refused before the page is read', async () => {
      const { tools, domReads } = loadFillTools('https://evil.test');
      const result = await tools.fillCredentialFields({ username: 'alice', password: 'hunter2', expectedOrigin: 'https://example.com' });
      assert.equal(result.errorCode, 'page_changed');
      assert.equal(domReads.count, 0);
    });
    await check('a card meant for another origin is refused before the page is read', async () => {
      const { tools, domReads } = loadFillTools('https://shop.test:8443');
      const result = await tools.fillPaymentFields({ cardNumber: '4111111111111111', expectedOrigin: 'https://shop.test' });
      assert.equal(result.errorCode, 'merchant_changed');
      assert.equal(domReads.count, 0);
    });
    await check('a fill without an origin is refused', async () => {
      const { tools, domReads } = loadFillTools('https://example.com');
      assert.equal((await tools.fillCredentialFields({ password: 'hunter2' })).errorCode, 'page_changed');
      assert.equal((await tools.fillPaymentFields({ cardNumber: '4111111111111111' })).errorCode, 'merchant_changed');
      assert.equal(domReads.count, 0);
    });
    await check('the matching origin reaches the field search', async () => {
      const { tools, domReads } = loadFillTools('https://example.com');
      const login = await tools.fillCredentialFields({ password: 'hunter2', expectedOrigin: 'https://example.com' });
      const pay = await tools.fillPaymentFields({ cardNumber: '4111111111111111', expectedOrigin: 'https://example.com' });
      assert.match(login.error, /No login fields/);
      assert.match(pay.error, /No payment fields/);
      assert.equal(domReads.count, 2);
    });
  }

  console.log('\n--- autopilot fill_credential ---');
  {
    const executor = fs.readFileSync(path.join(__dirname, '..', 'extension', 'ai', 'tool-executor.js'), 'utf8');
    const makeResultSrc = executor.slice(executor.indexOf('function makeResult('), executor.indexOf('function buildAutopilotTriggerParams('));
    const caseStart = executor.indexOf("      case 'fill_credential': {");
    const caseEnd = executor.indexOf("      case 'fill_payment_method': {");
    assert.ok(caseStart > 0 && caseEnd > caseStart, 'fill_credential case found in tool-executor.js');
    const runCase = (fillResult) => {
      const calls = [];
      const context = {
        chrome: { tabs: { sendMessage: async () => ({}) } },
        fsbOnePassword: {
          async fillLoginInTab(tabId, options) {
            calls.push({ tabId, options: { ...options } });
            return fillResult;
          },
        },
      };
      context.globalThis = context;
      const run = vm.runInNewContext(
        `${makeResultSrc}\n(async function (tool, params, tabId) { switch (tool.name) {\n${executor.slice(caseStart, caseEnd)}\n} })`,
        context,
      );
      return { calls, run: (params) => run({ name: 'fill_credential' }, params, 5) };
    };
    await check('several matching logins fail with candidates instead of picking one', async () => {
      const candidates = [{ id: 'v:a', title: 'Personal', username: 'me' }, { id: 'v:b', title: 'Work', username: 'me@work' }];
      const env = runCase({ success: false, errorCode: 'multiple_credentials', error: 'pick one', candidates });
      const result = await env.run({});
      assert.equal(env.calls[0].options.requireUnique, true);
      assert.equal(result.success, false);
      assert.equal(result.result.errorCode, 'multiple_credentials');
      assert.deepEqual(JSON.parse(JSON.stringify(result.result.candidates)), candidates);
    });
    await check('credential_id is passed through to pick one', async () => {
      const env = runCase({ success: true, credentialId: 'v:b', site: 'example.com', filled: ['password'] });
      const result = await env.run({ credential_id: 'v:b' });
      assert.equal(env.calls[0].options.itemId, 'v:b');
      assert.equal(result.success, true);
      assert.equal(result.result.candidates, undefined);
    });
  }

  const background = fs.readFileSync(path.join(__dirname, '..', 'extension', 'background.js'), 'utf8');

  console.log('\n--- autopilot fill_payment_method ---');
  {
    const executor = fs.readFileSync(path.join(__dirname, '..', 'extension', 'ai', 'tool-executor.js'), 'utf8');
    const makeResultSrc = executor.slice(executor.indexOf('function makeResult('), executor.indexOf('function buildAutopilotTriggerParams('));
    const caseStart = executor.indexOf("      case 'fill_payment_method': {");
    const caseEnd = executor.indexOf('      default: {', caseStart);
    assert.ok(caseStart > 0 && caseEnd > caseStart, 'fill_payment_method case found in tool-executor.js');
    const runCase = (stored, fillResult) => {
      const fills = [];
      const rows = [];
      const context = {
        chrome: {
          storage: { local: { get: async (key) => (Object.prototype.hasOwnProperty.call(stored, key) ? { [key]: stored[key] } : {}) } },
          tabs: { sendMessage: async () => ({}) },
          runtime: { sendMessage: async (message) => { rows.push(JSON.parse(JSON.stringify(message))); } },
        },
        fsbOnePassword: {
          async fillCardInTab(tabId, itemId) {
            fills.push({ tabId, itemId });
            return fillResult;
          },
        },
      };
      context.globalThis = context;
      const run = vm.runInNewContext(
        `${makeResultSrc}\n(async function (tool, params, tabId, dataHandler, sessionId) { switch (tool.name) {\n${executor.slice(caseStart, caseEnd)}\n} })`,
        context,
      );
      return { fills, rows, run: (params, sessionId) => run({ name: 'fill_payment_method' }, params, 5, null, sessionId) };
    };
    const FILLED = { success: true, merchantDomain: 'shop.example', title: 'Visa', cardBrand: 'visa', last4: '4242', filled: ['cardNumber'] };
    await check('card fills stay off until Enable Saved Payment Methods is on', async () => {
      for (const stored of [{}, { enableSavedPayments: false }]) {
        const env = runCase(stored, FILLED);
        const result = await env.run({ paymentMethodId: 'v:card' }, 'session-a');
        assert.equal(result.success, false);
        assert.equal(result.hadEffect, false);
        assert.equal(result.result.errorCode, 'payments_disabled');
        assert.match(result.error, /Enable Saved Payment Methods/);
        assert.equal(env.fills.length, 0, '1Password is never asked for the card');
      }
    });
    await check('with the switch on the card is filled and its row names the session', async () => {
      const env = runCase({ enableSavedPayments: true }, FILLED);
      const result = await env.run({ paymentMethodId: 'v:card' }, 'session-a');
      assert.equal(result.success, true);
      assert.deepEqual(env.fills, [{ tabId: 5, itemId: 'v:card' }]);
      assert.equal(env.rows.length, 1);
      assert.equal(env.rows[0].action, 'vaultResultRow');
      assert.equal(env.rows[0].sessionId, 'session-a', 'the side panel can tell which conversation it belongs to');
      assert.equal(env.rows[0].row.outcome, 'card_filled');
    });
    await check('the agent loop passes its session to the tools it runs', () => {
      const loop = fs.readFileSync(path.join(__dirname, '..', 'extension', 'ai', 'agent-loop.js'), 'utf8');
      assert.match(loop, /dataHandler: handleDataTool,\s*\/\/[^\n]*\n\s*sessionId: sessionId\s*\}\);/);
      assert.ok(executor.includes('return executeBackgroundTool(tool, finalParams, tabId, options.dataHandler, options.sessionId);'));
    });
    await check('the side panel shows a vault row only in its own conversation, once', () => {
      const panel = fs.readFileSync(path.join(__dirname, '..', 'extension', 'ui', 'sidepanel.js'), 'utf8');
      const rowCase = panel.slice(panel.indexOf("    case 'vaultResultRow':"), panel.indexOf("    case 'sessionStateEvent':"));
      assert.ok(rowCase.includes('if (request.sessionId && request.sessionId === currentSessionId) addVaultRow(request.row);'));
      // The worker reports a card prompt that timed out; the sheet's own
      // countdown only closes the sheet, so the chat gets one row.
      const sheet = panel.slice(panel.indexOf('function showPaymentFillConfirmation('), panel.indexOf('// Handle keyboard shortcuts'));
      assert.ok(sheet.length > 0, 'payment sheet found');
      assert.ok(!sheet.includes("addVaultRow({ outcome: 'card_timeout' })"), 'no second timeout row from the panel');
      assert.ok(sheet.includes('if (left <= 0 && _vpPaymentSheet === state) closePaymentSheet();'));
    });
  }

  console.log('\n--- autopilot auto-login ---');
  {
    const hookStart = background.indexOf('// LOGIN DETECTION HOOK');
    const hookEnd = background.indexOf('// END LOGIN DETECTION HOOK', hookStart);
    assert.ok(hookStart > 0 && hookEnd > hookStart, 'login detection hook found in background.js');
    const hook = background.slice(hookStart, hookEnd);
    await check('auto-login asks for a unique match instead of typing the newest login', () => {
      assert.match(hook, /onePassword\.resolveLogin\(currentUrl, \{ requireUnique: true \}\)/);
      assert.equal((hook.match(/\.resolveLogin\(/g) || []).length, 1, 'no second, unguarded lookup');
    });
    await check('several matching logins go to the prompt, which does not offer to save another', () => {
      assert.match(hook, /const savedCred = lookup && lookup\.ok \? lookup\.login : null;/);
      assert.match(hook, /lookup\.errorCode === 'credential_not_found'\) \{\s*const opStatus/);
    });
  }

  console.log('\n--- content-script fill ---');
  await check('a password box labelled "Passcode" gets the password when there is no code', async () => {
    const dom = makeFillDom();
    const user = dom.input({ type: 'email', name: 'email' }, dom.form, { purpose: 'username' });
    const pass = dom.input({ type: 'password', name: 'passcode' }, dom.form, { labelText: 'Passcode' });
    const result = await dom.fill({ username: 'alice', password: 'hunter2' });
    assert.equal(result.success, true);
    assert.deepEqual([...result.filled], ['username', 'password']);
    assert.equal(user.value, 'alice');
    assert.equal(pass.value, 'hunter2');
  });
  await check('autocomplete="current-password" keeps a "Security code" box a password box', async () => {
    const dom = makeFillDom();
    const pass = dom.input({ type: 'password', name: 'security_code', autocomplete: 'current-password' });
    const result = await dom.fill({ password: 'hunter2', oneTimeCode: '123456' });
    assert.equal(result.success, true);
    assert.equal(pass.value, 'hunter2', 'the code never goes into the password box');
    assert.equal(result.fieldsFound.oneTimeCode, false);
  });
  await check('an autocomplete="one-time-code" field gets the code', async () => {
    const dom = makeFillDom();
    const code = dom.input({ type: 'text', name: 'code', autocomplete: 'one-time-code' });
    const result = await dom.fill({ oneTimeCode: '123456' });
    assert.deepEqual([...result.filled], ['one-time-code']);
    assert.equal(code.value, '123456');
  });
  await check('split code boxes that each sit in their own wrapper get the code', async () => {
    const dom = makeFillDom();
    const group = dom.wrapper();
    const boxes = Array.from({ length: 6 }, () => dom.input({ type: 'text', maxlength: '1' }, dom.wrapper(group)));
    const result = await dom.fill({ oneTimeCode: '123456' });
    assert.deepEqual([...result.filled], ['one-time-code']);
    assert.equal(boxes.map((box) => box.value).join(''), '123456');
  });
  await check('split code boxes that are siblings get the code', async () => {
    const dom = makeFillDom();
    const group = dom.wrapper();
    const boxes = Array.from({ length: 6 }, () => dom.input({ type: 'tel', maxlength: '1' }, group));
    const result = await dom.fill({ oneTimeCode: '654321' });
    assert.deepEqual([...result.filled], ['one-time-code']);
    assert.equal(boxes.map((box) => box.value).join(''), '654321');
  });

  console.log('\n--- transport ---');
  await check('the bridge client is found the way the service worker declares it', async () => {
    const { result, requests, onSelf } = await statusThroughDeclaredBridge();
    assert.equal(onSelf, undefined, 'a top-level const is not a property of self');
    assert.equal(result.ok, true, `expected the bridge to answer, got ${result.errorCode}`);
    assert.deepEqual(requests.map((entry) => entry.method), ['onepassword.status']);
  });
  await check('no local server reports how to install it', async () => {
    const env = makeEnv({ connected: false });
    const result = await env.api.status();
    assert.equal(result.errorCode, 'onepassword_bridge_offline');
    assert.match(result.error, /fsb-mcp-server/);
    assert.equal(env.requests.length, 0);
  });
  // The local server closes an unpaired extension's socket (1008) on any
  // 1Password request, and MCP tool calls share that socket. Nothing may be
  // sent until the bridge is paired.
  const pairsOnRequest = (pairing) => {
    pairing.status = 'paired';
    return { ok: true };
  };
  await check('an unpaired extension that cannot pair sends nothing', async () => {
    const env = makeEnv({ pairingStatus: 'unpaired' });
    const result = await env.api.status();
    assert.equal(result.errorCode, 'onepassword_bridge_unpaired');
    assert.equal(env.requests.length, 0);
  });
  await check('an unpaired extension pairs first, then asks', async () => {
    const env = makeEnv({
      pairingStatus: 'unpaired',
      ensureReady: pairsOnRequest,
      responses: { 'onepassword.list-logins': { ok: true, logins: [] } },
    });
    const result = await env.api.listLogins();
    assert.equal(result.ok, true, `expected the list after pairing, got ${result.errorCode}`);
    assert.equal(env.pairing.ensureCalls, 1);
    assert.deepEqual(env.requests.map((entry) => entry.method), ['onepassword.list-logins']);
  });
  await check('a passive status read never starts pairing', async () => {
    const env = makeEnv({ pairingStatus: 'unpaired', ensureReady: pairsOnRequest });
    const result = await env.api.status({ pair: false });
    assert.equal(result.errorCode, 'onepassword_bridge_unpaired');
    assert.equal(env.pairing.ensureCalls, 0, 'opening settings must not reconnect the bridge');
    assert.equal(env.requests.length, 0);
  });
  await check('a passive status read still answers once paired', async () => {
    const env = makeEnv({ responses: { 'onepassword.status': { ok: true, status: { configured: true } } } });
    assert.equal((await env.api.status({ pair: false })).ok, true);
    assert.equal(env.requests.length, 1);
  });
  await check('a pairing check already under way is waited for, not repeated', async () => {
    const env = makeEnv({
      pairingStatus: 'configured',
      ensureReady: pairsOnRequest,
      responses: { 'onepassword.status': { ok: true, status: { configured: true } } },
    });
    let reads = 0;
    Object.defineProperty(env.pairing, 'status', {
      get: () => (reads++ < 3 ? 'configured' : 'paired'),
      set: () => {},
    });
    assert.equal((await env.api.status()).ok, true);
    assert.equal(env.pairing.ensureCalls, 0);
    assert.equal(env.requests.length, 1);
  });
  await check('pairing that does not finish sends nothing', async () => {
    const env = makeEnv({ pairingStatus: 'unpaired', ensureReady: () => ({ ok: false, code: 'bridge_not_ready' }) });
    assert.equal((await env.api.listCards()).errorCode, 'onepassword_bridge_unpaired');
    assert.equal(env.requests.length, 0);
  });
  await check('a missing native helper is reported as how to install the local server', async () => {
    const env = makeEnv({ pairingStatus: 'unpaired', ensureReady: () => ({ ok: false, code: 'native_host_missing' }) });
    const result = await env.api.listLogins();
    assert.equal(result.errorCode, 'onepassword_bridge_offline');
    assert.match(result.error, /fsb-mcp-server install --native-host/);
    assert.equal(env.requests.length, 0);
  });
  await check('the autopilot account picker gets each login\'s vault', () => {
    const start = background.indexOf('function fsbLoginCandidates(lookup) {');
    const end = background.indexOf('\n}\n', start) + 3;
    assert.ok(start > 0 && end > start, 'fsbLoginCandidates found in background.js');
    const fsbLoginCandidates = vm.runInNewContext(`${background.slice(start, end)}\nfsbLoginCandidates`);
    const picked = fsbLoginCandidates({
      errorCode: 'multiple_credentials',
      candidates: [
        { id: 'vP:x', title: 'Netflix', username: 'a@b.com', vault: 'Personal', password: 'leak' },
        { id: 'vS:y', title: 'Netflix', username: 'a@b.com', vault: 'Shared' },
      ],
    });
    assert.deepEqual(JSON.parse(JSON.stringify(picked)), [
      { id: 'vP:x', title: 'Netflix', username: 'a@b.com', vault: 'Personal' },
      { id: 'vS:y', title: 'Netflix', username: 'a@b.com', vault: 'Shared' },
    ]);
    const sidepanel = fs.readFileSync(path.join(__dirname, '..', 'extension', 'ui', 'sidepanel.js'), 'utf8');
    assert.ok(sidepanel.includes("escapeHtml([c.username, c.vault].filter(Boolean).join(' · '))"), 'the picker shows the vault next to the username');
  });
  await check('an older local server is reported as outdated', async () => {
    const error = Object.assign(new Error('No extension request handler is available'), { code: 'agent_provider_offline' });
    const env = makeEnv({ transportError: error });
    assert.equal((await env.api.listLogins()).errorCode, 'onepassword_server_outdated');
  });
  await check('a timeout points at the 1Password approval prompt', async () => {
    const error = Object.assign(new Error('Extension request timed out'), { code: 'ext_request_timeout' });
    const env = makeEnv({ transportError: error });
    assert.match((await env.api.listLogins()).error, /approval prompt/);
  });
  await check('configure forwards only non-secret settings', async () => {
    const env = makeEnv({ responses: { 'onepassword.configure': { ok: true } } });
    await env.api.configure({ authKind: 'desktop', accountName: 'acct', vaultIds: ['v'], token: 'ops_leak' });
    assert.deepEqual(env.requests[0].payload, { authKind: 'desktop', accountName: 'acct', vaultIds: ['v'] });
  });
  await check('configure forwards the vault scope', async () => {
    const env = makeEnv({ responses: { 'onepassword.configure': { ok: true } } });
    await env.api.configure({ authKind: 'desktop', accountName: 'acct', vaultScope: 'all' });
    assert.deepEqual(env.requests[0].payload, { authKind: 'desktop', accountName: 'acct', vaultScope: 'all' });
  });
  await check('the logged-in flag is read from local storage only', async () => {
    for (const [stored, expected] of [[{ fsbOnePasswordLoggedIn: true }, true], [{ fsbOnePasswordLoggedIn: false }, false], [{}, false], [{ fsbOnePasswordLoggedIn: 'yes' }, false]]) {
      const env = makeEnv();
      const keys = [];
      env.context.chrome.storage = { local: { get: async (key) => { keys.push(key); return stored; } } };
      assert.equal(await env.api.isLoggedIn(), expected);
      assert.deepEqual(keys, ['fsbOnePasswordLoggedIn']);
      assert.equal(env.requests.length, 0, 'the local server is not asked');
    }
    const broken = makeEnv();
    broken.context.chrome.storage = { local: { get: async () => { throw new Error('storage gone'); } } };
    assert.equal(await broken.api.isLoggedIn(), false);
    assert.equal(await makeEnv().api.isLoggedIn(), false, 'no storage reads as not logged in');
  });
  await check('the autopilot save offer follows the effective save vault', () => {
    const hookStart = background.indexOf('// LOGIN DETECTION HOOK');
    const hook = background.slice(hookStart, background.indexOf('// END LOGIN DETECTION HOOK', hookStart));
    assert.match(hook, /opStatus\.status\.configured && opStatus\.status\.effectiveSaveVaultId\)/);
    assert.ok(!/status\.saveVaultId/.test(hook), 'the stored save vault alone never offers a save');
  });

  console.log(`\nonepassword-client: ${passed} passed, 0 failed`);
}

run().catch((error) => {
  console.error(error);
  process.exit(1);
});
