'use strict';

/**
 * Sign in with OpenRouter: extension/utils/openrouter-sign-in.js (PKCE, the
 * redirect, the key exchange), the options.js block that runs it from the
 * control panel (run here in a sandbox with the page's globals faked), and
 * the markup, styles and manifest entry it needs. No network: fetch and
 * chrome.identity are fakes. The last section plants faults in the module and
 * checks that these checks notice.
 */

const fs = require('fs');
const path = require('path');
const vm = require('vm');
const nodeCrypto = require('crypto');
const { IDBFactory } = require('fake-indexeddb');

const ROOT = path.join(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const MODULE_REL = 'extension/utils/openrouter-sign-in.js';
const webCrypto = globalThis.crypto;

let passed = 0;
let failed = 0;
function check(condition, message) {
  if (condition) passed += 1;
  else { failed += 1; process.stdout.write('  FAIL: ' + message + '\n'); }
}
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

function loadModule(edit) {
  const source = read(MODULE_REL);
  const planted = edit ? edit(source) : source;
  if (edit && planted === source) throw new Error('a planted fault did not change the source');
  const module = { exports: {} };
  vm.runInThisContext('(function (module, exports) {' + planted + '\n})', { filename: MODULE_REL })(module, module.exports);
  return module.exports;
}

const REDIRECT = 'https://abcdefghijklmnop.chromiumapp.org/openrouter';
const KEY = 'sk-or-v1-0123456789abcdef0123456789abcdef';
const b64url = (buffer) => Buffer.from(buffer).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

// A fetch that answers the key exchange.
function fakeFetch(reply) {
  const calls = [];
  const fn = async (url, init) => {
    calls.push({ url, init });
    if (reply.throws) throw new Error(reply.throws);
    return { ok: reply.status >= 200 && reply.status < 300, status: reply.status, json: async () => { if (reply.badJson) throw new Error('bad json'); return reply.body; } };
  };
  fn.calls = calls;
  return fn;
}

// chrome.identity: getRedirectURL, and a launchWebAuthFlow that answers like OpenRouter would.
function fakeIdentity(answer) {
  const flows = [];
  return {
    flows,
    getRedirectURL: (pathName) => 'https://abcdefghijklmnop.chromiumapp.org/' + (pathName || ''),
    launchWebAuthFlow: (details) => {
      flows.push(details);
      if (answer && answer.reject) return Promise.reject(new Error(answer.reject));
      const asked = new URL(details.url);
      const back = new URL(asked.searchParams.get('callback_url'));
      if (answer && answer.origin) back.host = answer.origin;
      if (!(answer && answer.noCode)) back.searchParams.set('code', 'one-time-code');
      if (answer && answer.error) back.searchParams.set('error', answer.error);
      back.searchParams.set('state', answer && answer.state !== undefined ? answer.state : asked.searchParams.get('state'));
      return answer && answer.wait ? answer.wait.then(() => back.toString()) : Promise.resolve(back.toString());
    }
  };
}

// ---- the module ------------------------------------------------------------------
const moduleChecks = [];
function moduleCheck(name, run) { moduleChecks.push({ name, run }); }

moduleCheck('pkce', async (M, ok) => {
  const one = await M.createPkce(webCrypto);
  const two = await M.createPkce(webCrypto);
  ok(/^[A-Za-z0-9_-]{43}$/.test(one.verifier), 'the verifier is 32 random bytes in base64url (' + one.verifier + ')');
  ok(one.challenge === b64url(nodeCrypto.createHash('sha256').update(one.verifier).digest()), 'the challenge is base64url(SHA-256(verifier)), unpadded');
  ok(/^[A-Za-z0-9_-]{22}$/.test(one.state), 'the state is 16 random bytes');
  ok(one.verifier !== two.verifier && one.state !== two.state, 'each sign-in gets its own verifier and state');
});

moduleCheck('auth url', async (M, ok) => {
  const url = new URL(M.authUrl({ redirectUri: REDIRECT, challenge: 'CHALLENGE', state: 'STATE' }));
  ok(url.origin + url.pathname === 'https://openrouter.ai/auth', 'the sign-in page is openrouter.ai/auth');
  ok(same(Object.fromEntries(url.searchParams), { callback_url: REDIRECT, code_challenge: 'CHALLENGE', code_challenge_method: 'S256', state: 'STATE', key_label: 'FSB' }),
    'it carries the redirect, the S256 challenge, the state and a key label, nothing else (' + url.search + ')');
});

moduleCheck('callback', async (M, ok) => {
  const expected = { redirectUri: REDIRECT, state: 'STATE' };
  const reasonOf = (url) => { try { M.readCallback(url, expected); return 'accepted'; } catch (error) { return error.reason; } };
  ok(M.readCallback(REDIRECT + '?code=abc&state=STATE', expected) === 'abc', 'the code comes back from the redirect it asked for');
  ok(reasonOf('https://evil.example/openrouter?code=abc&state=STATE') === 'failed', 'a redirect to another origin is refused');
  ok(reasonOf('https://abcdefghijklmnop.chromiumapp.org/other?code=abc&state=STATE') === 'failed', 'a redirect to another path is refused');
  ok(reasonOf(REDIRECT + '?code=abc&state=OTHER') === 'failed', 'a state that does not match is refused');
  ok(reasonOf(REDIRECT + '?code=abc') === 'failed', 'a missing state is refused');
  ok(reasonOf(REDIRECT + '?error=access_denied') === 'cancelled', 'a refusal on OpenRouter reads as cancelled');
  ok(reasonOf(REDIRECT + '?state=STATE') === 'failed', 'no code, no key');
  ok(reasonOf(undefined) === 'failed', 'no redirect at all is a failure');
});

moduleCheck('exchange', async (M, ok) => {
  const fetchFn = fakeFetch({ status: 200, body: { key: '  ' + KEY + '\n', user_id: 'u' } });
  ok(await M.exchange({ code: 'abc', verifier: 'VERIFIER', fetchFn }) === KEY, 'the key comes back, trimmed');
  const call = fetchFn.calls[0];
  ok(call.url === 'https://openrouter.ai/api/v1/auth/keys' && call.init.method === 'POST' && call.init.headers['Content-Type'] === 'application/json',
    'it posts JSON to openrouter.ai/api/v1/auth/keys');
  ok(same(JSON.parse(call.init.body), { code: 'abc', code_verifier: 'VERIFIER', code_challenge_method: 'S256' }), 'with the code, the verifier and S256');
  const reasonOf = async (reply) => { try { await M.exchange({ code: 'abc', verifier: 'v', fetchFn: fakeFetch(reply) }); return 'accepted'; } catch (error) { return error.reason + ':' + error.message; } };
  ok((await reasonOf({ status: 403 })) === 'refused:HTTP 403', 'a wrong or expired code is refused');
  ok((await reasonOf({ status: 400 })) === 'refused:HTTP 400', 'a method mismatch is refused');
  ok((await reasonOf({ status: 500 })) === 'failed:HTTP 500', 'a server error is a failure');
  ok((await reasonOf({ throws: 'Failed to fetch' })).startsWith('unreachable:'), 'no network reads as unreachable');
  ok((await reasonOf({ status: 200, body: { nope: 1 } })).startsWith('failed:'), 'a reply with no key is a failure');
  ok((await reasonOf({ status: 200, badJson: true })).startsWith('failed:'), 'a reply that is not JSON is a failure');
});

moduleCheck('the whole flow', async (M, ok) => {
  const identity = fakeIdentity();
  const fetchFn = fakeFetch({ status: 200, body: { key: KEY } });
  ok(await M.signIn({ identity, cryptoApi: webCrypto, fetchFn }) === KEY, 'a sign-in ends with the key');
  const asked = new URL(identity.flows[0].url);
  ok(identity.flows[0].interactive === true && asked.searchParams.get('callback_url') === REDIRECT, 'Chrome shows the page, and the redirect is the extension\'s own');
  const sent = JSON.parse(fetchFn.calls[0].init.body);
  ok(asked.searchParams.get('code_challenge') === b64url(nodeCrypto.createHash('sha256').update(sent.code_verifier).digest()),
    'the verifier exchanged is the one behind the challenge shown');
  const reasonOf = async (answer) => { try { await M.signIn({ identity: fakeIdentity(answer), cryptoApi: webCrypto, fetchFn: fakeFetch({ status: 200, body: { key: KEY } }) }); return 'accepted'; } catch (error) { return error.reason; } };
  ok((await reasonOf({ reject: 'The user did not approve access.' })) === 'cancelled', 'a closed window reads as cancelled');
  ok((await reasonOf({ reject: 'Authorization page could not be loaded.' })) === 'unreachable', 'a page that does not load reads as unreachable');
  ok((await reasonOf({ state: 'forged' })) === 'failed', 'a forged state never reaches the exchange');
  ok((await reasonOf({ origin: 'evil.example' })) === 'failed', 'nor does a redirect elsewhere');
});

// Safari's tabs, and what the user and OpenRouter do in the one that opens.
function safariTabs() {
  const hub = () => { const list = []; return { list, addListener: (fn) => list.push(fn), removeListener: (fn) => list.splice(list.indexOf(fn), 1), fire: (...args) => list.slice().forEach((fn) => fn(...args)) }; };
  const w = { did: [], now: null, asked: [] };
  w.chrome = {
    runtime: { getManifest: () => ({}) },
    permissions: { request: async (wanted) => { w.asked.push(wanted); return true; } },
    webNavigation: { onBeforeNavigate: hub() },
    tabs: {
      onUpdated: hub(), onRemoved: hub(),
      getCurrent: async () => ({ id: 4, windowId: 2, index: 6 }),
      create: async (options) => { w.did.push(['create', options]); w.now = { id: 9, url: options.url }; return w.now; },
      get: async (id) => { if (!w.now || w.now.id !== id) throw new Error('no tab'); return w.now; },
      update: async (id, options) => { w.did.push(['update', id, options]); },
      remove: async (id) => { w.did.push(['remove', id]); w.now = null; w.chrome.tabs.onRemoved.fire(id); }
    }
  };
  w.listening = () => [w.chrome.webNavigation.onBeforeNavigate, w.chrome.tabs.onUpdated, w.chrome.tabs.onRemoved].map((h) => h.list.length);
  return w;
}

moduleCheck('a tab in place of chrome.identity (Safari)', async (M, ok) => {
  const settle = () => new Promise((resolve) => setTimeout(resolve, 5));
  const start = async (options) => {
    const w = safariTabs();
    const fetchFn = fakeFetch({ status: 200, body: { key: KEY } });
    const flow = M.tabFlow(w.chrome, Object.assign({ cryptoApi: webCrypto, everyMs: 100000 }, options));
    const end = M.signIn({ identity: flow, cryptoApi: webCrypto, fetchFn }).then((key) => ({ key }), (error) => ({ reason: error.reason }));
    await settle();
    const page = new URL(w.did[0][1].url);
    const back = new URL(page.searchParams.get('callback_url'));
    const answer = (scheme) => scheme + '//' + back.host + back.pathname + '?code=abc&state=' + page.searchParams.get('state');
    return { w, end, page, back, answer, fetchFn };
  };
  const s = await start();
  ok(s.page.href.startsWith('https://openrouter.ai/auth?') && s.w.did[0][1].active === true && s.w.did[0][1].index === 7 && s.w.did[0][1].windowId === 2, "OpenRouter's page opens in front, beside the panel");
  ok(s.back.protocol === 'http:' && s.back.hostname === 'localhost' && s.back.pathname === '/openrouter' && Number(s.back.port) >= 49152 && Number(s.back.port) <= 65535, 'it answers to an address on this Mac, on a port no service is assigned: ' + s.back.href);
  // What must not end it: another page of OpenRouter, another tab, a frame, another port or path.
  const nav = (tabId, url, frameId = 0) => s.w.chrome.webNavigation.onBeforeNavigate.fire({ tabId, frameId, url });
  nav(9, 'https://openrouter.ai/sign-in?redirect=' + encodeURIComponent(s.answer('http:')));
  nav(8, s.answer('http:'));
  nav(9, s.answer('http:'), 3);
  nav(9, s.answer('http:').replace(':' + s.back.port, ':1'));
  nav(9, s.answer('http:').replace('/openrouter?', '/other?'));
  await settle();
  ok(s.w.did.length === 1 && s.fetchFn.calls.length === 0, 'nothing but its own address, in its own tab, ends the wait');
  nav(9, s.answer('http:'));
  ok((await s.end).key === KEY, 'the code from the address becomes the key');
  await settle();
  ok(same(s.w.did.slice(1), [['update', 4, { active: true }], ['remove', 9]]), 'the panel comes back to the front, then the tab closes');
  ok(same(s.w.listening(), [0, 0, 0]), 'and nothing listens any more');

  const https = await start();
  https.w.chrome.tabs.onUpdated.fire(9, { url: https.answer('https:') });
  ok((await https.end).key === KEY, 'an address Safari tries over https first counts, also when only the tab tells it');
  const quiet = await start({ everyMs: 5 });
  quiet.w.now.url = quiet.answer('http:');
  ok((await quiet.end).key === KEY, 'and so does one no event told: the tab is asked');
  const forged = await start();
  forged.w.chrome.webNavigation.onBeforeNavigate.fire({ tabId: 9, frameId: 0, url: forged.back.href + '?code=abc&state=forged' });
  ok((await forged.end).reason === 'failed' && forged.fetchFn.calls.length === 0, 'a forged state never reaches the exchange');
  const closed = await start();
  closed.w.now = null;
  closed.w.chrome.tabs.onRemoved.fire(3);
  closed.w.chrome.tabs.onRemoved.fire(9);
  ok((await closed.end).reason === 'cancelled' && same(closed.w.listening(), [0, 0, 0]), 'a closed tab reads as cancelled');
  ok((await start()).back.port !== s.back.port || (await start()).back.port !== s.back.port, 'the port is a new one each time');
});

moduleCheck('fingerprint', async (M, ok) => {
  const a = await M.fingerprint(KEY, webCrypto);
  ok(/^[0-9a-f]{16}$/.test(a) && a === (await M.fingerprint(KEY, webCrypto)), 'a fingerprint is 16 hex digits, the same each time');
  ok(a !== (await M.fingerprint(KEY + 'x', webCrypto)), 'another key, another fingerprint');
  ok(!KEY.includes(a) && (await M.fingerprint('', webCrypto)) === '' && (await M.fingerprint(null, webCrypto)) === '', 'it holds none of the key, and nothing for no key');
});

moduleCheck('available', async (M, ok) => {
  const withChrome = (chrome, extra) => Object.assign({ crypto: webCrypto, chrome }, extra);
  const listed = { runtime: { getManifest: () => ({ optional_permissions: ['identity'] }) }, permissions: { request: async () => true } };
  ok(M.available(withChrome(listed)) === true, 'the optional permission is enough to offer it');
  ok(M.available(withChrome({ identity: fakeIdentity() })) === true, 'and so is chrome.identity itself');
  ok(M.available(withChrome(listed, { FsbPlatform: { caps: { builtInAI: false } } })) === false, 'not where the built-in autopilot is off (a build with its switch off)');
  ok(M.available(withChrome({ runtime: { getManifest: () => ({}) }, permissions: { request: async () => true } })) === false, 'not when the manifest lists no identity permission');
  const safari = safariTabs().chrome;
  ok(M.available(withChrome(safari, { FsbPlatform: { id: 'safari', caps: { builtInAI: true } } })) === true, 'in Safari, which has no chrome.identity, a tab takes its place');
  ok(M.available(withChrome(safari, { FsbPlatform: { id: 'chrome', caps: { builtInAI: true } } })) === false, 'and in no other browser');
  ok(M.inTab(withChrome(Object.assign({ identity: fakeIdentity() }, safari), { FsbPlatform: { id: 'safari' } })) === false, 'a Safari that gets chrome.identity uses it');
  ok(M.available(withChrome({ runtime: { getManifest: () => ({ optional_permissions: ['identity'] }) } })) === false, 'not without the permissions API');
  ok(M.available({ chrome: { identity: fakeIdentity() } }) === false, 'not without Web Crypto');
});

async function runModuleChecks(M) {
  const failures = [];
  for (const c of moduleChecks) {
    try { await c.run(M, (condition, message) => { if (!condition) failures.push(c.name + ': ' + message); }); } catch (error) { failures.push(c.name + ': threw ' + (error && error.message)); }
  }
  return failures;
}

// ---- the control panel block ----------------------------------------------------------
const OPTIONS = read('extension/ui/options.js');
const BLOCK_START = '// ---- Sign in with OpenRouter (utils/openrouter-sign-in.js)';
const BLOCK_END = '// ---- end of Sign in with OpenRouter';

function element(id) {
  const listeners = {};
  return {
    id, hidden: false, disabled: false, value: '', text: '', attrs: {}, listeners,
    setAttribute(k, v) { this.attrs[k] = String(v); },
    getAttribute(k) { return this.attrs[k]; },
    addEventListener(type, fn) { (listeners[type] = listeners[type] || []).push(fn); },
    fire(type) { for (const fn of listeners[type] || []) fn({ type }); },
    focus() { panel.focused = id; }
  };
}
let panel = null;

function controlPanel(options) {
  const o = Object.assign({ stored: {}, manifest: { optional_permissions: ['identity'] }, grant: true, identity: null, fetchReply: { status: 200, body: { key: KEY } }, caps: null }, options);
  const ids = ['openrouterSignIn', 'openrouterSignInBtn', 'openrouterSignOutBtn', 'openrouterSignInStatus', 'openrouterApiKey'];
  const els = Object.fromEntries(ids.map((id) => [id, element(id)]));
  els.openrouterSignIn.hidden = true;           // as control_panel.html ships it
  els.openrouterSignOutBtn.hidden = true;
  const events = [];
  const fetchFn = fakeFetch(o.fetchReply);
  const sandbox = {
    els, events, fetch: fetchFn, crypto: webCrypto, focused: null,
    indexedDB: new IDBFactory(), btoa, atob, TextEncoder, TextDecoder,   // for utils/provider-keys.js
    document: { getElementById: (id) => els[id] || null },
    FsbOpenRouterSignIn: loadModule(),
    FsbPlatform: o.safari ? { id: 'safari', caps: { builtInAI: true } } : o.caps ? { caps: o.caps } : undefined,
    FSBSettingsSync: { noteSelfWrite: (values) => events.push(['noteSelfWrite', JSON.parse(JSON.stringify(values))]) },
    fsbUiSet: (node, english) => { node.text = english; },
    showToast: (message, type) => events.push(['toast', message, type]),
    addLog: (level, message) => events.push(['log', level, message])
  };
  sandbox.chrome = {
    runtime: { getManifest: () => o.manifest },
    permissions: { request: (wanted) => { events.push(['permissions.request', wanted]); if (o.grant) sandbox.chrome.identity = o.identity || fakeIdentity(); return Promise.resolve(o.grant); } },
    storage: { local: {
      get: (keys, done) => {
        events.push(['storage.get', keys]);
        const found = Object.fromEntries(keys.filter((k) => k in o.stored).map((k) => [k, o.stored[k]]));
        if (!done) return Promise.resolve(found);
        setTimeout(() => done(found), 0);
      },
      set: (values) => { events.push(['storage.set', JSON.parse(JSON.stringify(values))]); Object.assign(o.stored, values); return Promise.resolve(); }
    } }
  };
  if (o.identity && o.identityAtStart) sandbox.chrome.identity = o.identity;
  if (o.safari) {
    sandbox.tabs = safariTabs();
    Object.assign(sandbox.chrome, { tabs: sandbox.tabs.chrome.tabs, webNavigation: sandbox.tabs.chrome.webNavigation });
    sandbox.chrome.permissions.request = (wanted) => { events.push(['permissions.request', JSON.parse(JSON.stringify(wanted))]); return Promise.resolve(o.grant); };
  }
  const start = OPTIONS.indexOf(BLOCK_START);
  const end = OPTIONS.indexOf(BLOCK_END);
  if (start < 0 || end < start) throw new Error('the Sign in with OpenRouter block is not in options.js');
  vm.createContext(sandbox);
  vm.runInContext(read('extension/utils/provider-keys.js'), sandbox, { filename: 'extension/utils/provider-keys.js' });
  vm.runInContext(OPTIONS.slice(start, end), sandbox, { filename: 'extension/ui/options.js' });
  panel = sandbox;
  return sandbox;
}
const tick = () => new Promise((resolve) => setTimeout(resolve, 5));
const shown = (p) => ({ box: !p.els.openrouterSignIn.hidden, signIn: !p.els.openrouterSignInBtn.hidden, signOut: !p.els.openrouterSignOutBtn.hidden, status: p.els.openrouterSignInStatus.text });
const writes = (p) => p.events.filter((e) => e[0] === 'storage.set').map((e) => e[1]);
const logsText = (p) => JSON.stringify(p.events.filter((e) => e[0] === 'log' || e[0] === 'toast'));

async function panelChecks() {
  // Where it cannot run, the group stays hidden and nothing is wired.
  for (const [label, opts] of [['the built-in autopilot is off', { caps: { builtInAI: false } }], ['the manifest lists no identity permission', { manifest: {} }]]) {
    const p = controlPanel(opts);
    p.initOpenRouterSignIn();
    await tick();
    check(p.els.openrouterSignIn.hidden === true && !p.els.openrouterSignInBtn.listeners.click && p.events.length === 0, 'hidden and unwired where ' + label);
  }

  // Shown, signed out.
  const p = controlPanel();
  p.initOpenRouterSignIn();
  await tick();
  check(same(shown(p), { box: true, signIn: true, signOut: false, status: '' }), 'the group shows Sign in with OpenRouter where Chrome can run it (' + JSON.stringify(shown(p)) + ')');
  check(p.els.openrouterSignInBtn.listeners.click && p.els.openrouterSignOutBtn.listeners.click && p.els.openrouterApiKey.listeners.input, 'both buttons and the key field are wired');

  // The permission is asked for in the click itself, before anything is awaited.
  let release;
  const wait = new Promise((resolve) => { release = resolve; });
  const flowIdentity = fakeIdentity({ wait });
  const q = controlPanel({ identity: flowIdentity });
  q.initOpenRouterSignIn();
  await tick();
  q.els.openrouterSignInBtn.fire('click');
  check(same(q.events.filter((e) => e[0] === 'permissions.request'), [['permissions.request', { permissions: ['identity'] }]]), 'the click asks for the identity permission at once, while it still counts as the user\'s');
  await tick();
  check(q.els.openrouterSignInBtn.disabled === true && q.els.openrouterSignInBtn.attrs['aria-busy'] === 'true'
    && q.els.openrouterSignInStatus.text === 'Waiting for OpenRouter. Finish signing in in the window it opened.', 'while OpenRouter\'s window is open the button is busy and the status says so');
  q.els.openrouterSignInBtn.fire('click');
  check(q.events.filter((e) => e[0] === 'permissions.request').length === 1 && flowIdentity.flows.length === 1, 'a second click while busy starts nothing');
  release();
  // The key is encrypted on the way, on another thread; the toast comes last.
  for (let i = 0; i < 400 && !q.events.some((e) => e[0] === 'toast'); i += 1) await tick();
  const saved = writes(q);
  const issued = (p, write) => p.FsbProviderKeys.open('openrouterApiKey', write.openrouterApiKey);
  check(saved.length === 1 && await issued(q, saved[0]) === KEY && /^[0-9a-f]{16}$/.test(saved[0].openrouterSignIn.fingerprint) && typeof saved[0].openrouterSignIn.at === 'number'
    && same(Object.keys(saved[0]).sort(), ['openrouterApiKey', 'openrouterSignIn']) && same(Object.keys(saved[0].openrouterSignIn).sort(), ['at', 'fingerprint']),
    'the key is saved as openrouterApiKey, with a fingerprint beside it and nothing else (' + JSON.stringify(saved) + ')');
  check(q.FsbProviderKeys.isSealed(saved[0].openrouterApiKey) && !JSON.stringify(q.events.filter((e) => e[0] !== 'permissions.request')).includes(KEY),
    'and it is encrypted: no write holds it readable');
  const order = q.events.map((e) => e[0]);
  check(order.indexOf('noteSelfWrite') >= 0 && order.indexOf('noteSelfWrite') < order.indexOf('storage.set') && same(q.events.find((e) => e[0] === 'noteSelfWrite')[1], { openrouterApiKey: saved[0].openrouterApiKey }),
    'the settings sync hears of the write before it lands, so it is not taken for a change from elsewhere');
  check(q.els.openrouterApiKey.value === KEY, 'the key field holds the new key');
  check(same(shown(q), { box: true, signIn: false, signOut: true, status: 'Signed in with OpenRouter.' }) && q.focused === 'openrouterSignOutBtn' && q.els.openrouterSignInBtn.disabled === false,
    'signed in: Sign out shows and takes the focus (' + JSON.stringify(shown(q)) + ', focus ' + q.focused + ')');
  check(q.events.some((e) => e[0] === 'toast' && e[1] === 'Signed in with OpenRouter. The key is stored locally in your browser.' && e[2] === 'success'), 'a toast confirms it');
  check(!logsText(q).includes(KEY) && !logsText(q).includes('one-time-code'), 'neither the key nor the code reaches a log or a toast');

  // Another key typed into the field is not the signed-in one.
  q.els.openrouterApiKey.value = 'sk-or-v1-typed-by-hand';
  q.els.openrouterApiKey.fire('input');
  await tick();
  check(same(shown(q), { box: true, signIn: true, signOut: false, status: '' }), 'a key typed over it shows Sign in again');
  q.els.openrouterApiKey.value = KEY;
  q.els.openrouterApiKey.fire('input');
  await tick();
  check(shown(q).signOut === true, 'and the issued key back shows Sign out');

  // Sign out.
  q.events.length = 0;
  await q.signOutOfOpenRouter();
  const out = writes(q);
  check(out.length === 1 && out[0].openrouterApiKey === '' && out[0].openrouterSignIn.fingerprint === '', 'sign out clears the key and the fingerprint (' + JSON.stringify(out) + ')');
  check(same(q.events.find((e) => e[0] === 'noteSelfWrite')[1], { openrouterApiKey: '' }), 'and tells the settings sync first');
  check(q.els.openrouterApiKey.value === '' && same(shown(q), { box: true, signIn: true, signOut: false, status: 'Signed out. To revoke the key, delete it in your OpenRouter account.' }) && q.focused === 'openrouterSignInBtn',
    'signed out: Sign in shows and takes the focus, and the status says how to revoke the key');

  // A reopened panel knows the issued key by its fingerprint.
  const stored = { openrouterSignIn: { fingerprint: await loadModule().fingerprint(KEY, webCrypto), at: 1 } };
  const r = controlPanel({ stored });
  r.els.openrouterApiKey.value = KEY;            // loadSettings fills the field
  r.initOpenRouterSignIn();
  await tick(); await tick();
  check(same(shown(r), { box: true, signIn: false, signOut: true, status: 'Signed in with OpenRouter.' }), 'a reopened panel shows the signed-in state for the issued key');

  // Sign-ins that do not finish write nothing and say why.
  const failures = [
    ['cancelled', { identity: fakeIdentity({ reject: 'The user did not approve access.' }) }, 'Sign-in was cancelled.', 'info'],
    ['unreachable', { identity: fakeIdentity({ reject: 'Authorization page could not be loaded.' }) }, 'FSB could not reach OpenRouter. Check your connection and try again.', 'error'],
    ['refused', { fetchReply: { status: 403 } }, 'OpenRouter did not finish the sign-in. Try again, or paste a key.', 'error'],
    ['forged state', { identity: fakeIdentity({ state: 'forged' }) }, 'OpenRouter did not finish the sign-in. Try again, or paste a key.', 'error'],
    ['permission refused', { grant: false }, 'OpenRouter did not finish the sign-in. Try again, or paste a key.', 'error']
  ];
  for (const [label, opts, line, level] of failures) {
    const f = controlPanel(opts);
    f.initOpenRouterSignIn();
    await tick();
    await f.signInWithOpenRouter();
    const log = f.events.find((e) => e[0] === 'log');
    check(writes(f).length === 0 && f.els.openrouterSignInStatus.text === line && f.els.openrouterSignInBtn.disabled === false && shown(f).signIn === true,
      label + ': nothing is saved, the status says "' + line + '" and the button works again (' + JSON.stringify(shown(f)) + ')');
    check(log && log[1] === level && !JSON.stringify(log).includes(KEY), label + ': logged at ' + level + ' without the key');
  }
  const forged = controlPanel({ identity: fakeIdentity({ state: 'forged' }) });
  forged.initOpenRouterSignIn();
  await tick();
  await forged.signInWithOpenRouter();
  check(forged.fetch.calls.length === 0, 'a forged state never reaches the key exchange');
  const refusedGrant = controlPanel({ grant: false, identity: fakeIdentity() });
  refusedGrant.initOpenRouterSignIn();
  await tick();
  await refusedGrant.signInWithOpenRouter();
  check(refusedGrant.fetch.calls.length === 0 && !refusedGrant.chrome.identity, 'without the permission no sign-in window opens');

  // Safari: the same button, with OpenRouter's page in a tab.
  const safari = controlPanel({ safari: true, manifest: {} });
  safari.initOpenRouterSignIn();
  await tick();
  check(shown(safari).box === true && shown(safari).signIn === true, 'the button shows in Safari, whose manifest has no identity permission');
  const signing = safari.signInWithOpenRouter();
  check(same(safari.events.find((e) => e[0] === 'permissions.request'), ['permissions.request', { origins: ['http://localhost/*'] }]),
    'the click asks for the one address FSB has to see, before anything else');
  await tick();
  check(safari.els.openrouterSignInStatus.text === 'Waiting for OpenRouter. Finish signing in in the tab it opened.', 'the status names a tab, not a window (' + safari.els.openrouterSignInStatus.text + ')');
  const asked = new URL(safari.tabs.did[0][1].url).searchParams;
  safari.tabs.chrome.webNavigation.onBeforeNavigate.fire({ tabId: 9, frameId: 0, url: asked.get('callback_url') + '?code=abc&state=' + asked.get('state') });
  await signing;
  check(await issued(safari, writes(safari)[0]) === KEY && shown(safari).signOut === true && !logsText(safari).includes(KEY), 'and ends signed in, with the key saved and not logged');
  const kept = controlPanel({ safari: true, manifest: {}, grant: false });
  kept.initOpenRouterSignIn();
  await tick();
  await kept.signInWithOpenRouter();
  check(kept.tabs.did.length === 0 && kept.els.openrouterSignInStatus.text === 'OpenRouter did not finish the sign-in. Try again, or paste a key.', 'without access to that address no tab opens');
}

// ---- markup, styles, manifest ---------------------------------------------------------------
function staticChecks() {
  const html = read('extension/ui/control_panel.html');
  const group = html.slice(html.indexOf('<div class="form-group" id="openrouterApiKeyGroup"'), html.indexOf('<!-- LM Studio Server Configuration -->'));
  check(/<div class="openrouter-sign-in" id="openrouterSignIn" hidden>/.test(group), 'the sign-in group sits in the OpenRouter key group, hidden until options.js shows it');
  check(/<button type="button" class="form-secondary-btn openrouter-sign-in__btn" id="openrouterSignInBtn">/.test(group)
    && /<button type="button" class="form-secondary-btn openrouter-sign-in__btn" id="openrouterSignOutBtn" hidden>/.test(group), 'two plain buttons, Sign out hidden at first');
  check(group.includes('<span data-i18n="panel_ec220070fa">Sign in with OpenRouter</span>') && group.includes('<span data-i18n="panel_48f0d3d397">Sign out</span>'), 'their labels are catalogued');
  check(/<p class="openrouter-sign-in__status" id="openrouterSignInStatus" role="status" aria-live="polite"><\/p>/.test(group), 'the status is a polite live region');
  check(/aria-hidden="true"><\/i> <span data-i18n="panel_ec220070fa">/.test(group), 'the icons are hidden from screen readers');
  const script = html.indexOf('<script src="../utils/openrouter-sign-in.js"></script>');
  check(script > 0 && script < html.indexOf('<script src="options.js"></script>'), 'the module loads before options.js');

  const css = read('extension/ui/options.css');
  const rule = (selector) => { const at = css.indexOf('\n' + selector + ' {'); return at < 0 ? '' : css.slice(at, css.indexOf('}', at)); };
  check(/min-width: 44px;/.test(rule('.openrouter-sign-in__btn')) && /min-height: 44px;/.test(rule('.openrouter-sign-in__btn')), 'the buttons are at least 44px square');
  check(/box-shadow: var\(--fsb-focus-ring\);/.test(rule('.openrouter-sign-in__btn:focus-visible')), 'and show the product focus ring');
  check(css.includes('.openrouter-sign-in[hidden],\n.openrouter-sign-in [hidden] {\n  display: none;\n}'), 'hidden wins over the button\'s inline-flex');
  check(/@media \(prefers-reduced-motion: reduce\) \{\s+\.openrouter-sign-in__btn \{\s+transition: none;/.test(css), 'and they keep still under reduced motion');

  const manifest = JSON.parse(read('extension/manifest.json'));
  check(same(manifest.optional_permissions, ['identity']) && !manifest.permissions.includes('identity') && !('oauth2' in manifest),
    'identity is an optional permission only, and there is no oauth2 entry');

  const setup = OPTIONS.slice(OPTIONS.indexOf('function setupEventListeners() {'));
  check(setup.indexOf('initOpenRouterSignIn();') > 0 && setup.indexOf('initOpenRouterSignIn();') < setup.indexOf('\n}\n'), 'setupEventListeners wires the group');
  check(/if \(openrouterApiKey\) openrouterApiKey\.value = settings\.openrouterApiKey \|\| '';\n\s+void renderOpenRouterSignIn\(\);/.test(OPTIONS), 'loading the settings refreshes it');
}

// ---- planted faults: the checks above must notice each -------------------------------------
const FAULTS = [
  ['no state check', (s) => s.replace("if (url.searchParams.get('state') !== state) throw", 'if (false) throw')],
  ['any redirect accepted', (s) => s.replace('if (url.origin !== expected.origin || url.pathname !== expected.pathname) throw', 'if (false) throw')],
  ['plain challenge', (s) => s.replace("url.searchParams.set('code_challenge_method', 'S256');", "url.searchParams.set('code_challenge_method', 'plain');")],
  ['challenge is the verifier', (s) => s.replace('return { verifier, challenge: base64url(new Uint8Array(digest)), state: randomText(cryptoApi, 16) };', 'return { verifier, challenge: verifier, state: randomText(cryptoApi, 16) };')],
  ['verifier not sent', (s) => s.replace('body: JSON.stringify({ code, code_verifier: verifier, code_challenge_method: \'S256\' })', 'body: JSON.stringify({ code, code_challenge_method: \'S256\' })')],
  ['error status read as success', (s) => s.replace('if (!response || !response.ok) throw', 'if (!response) throw')],
  ['offered with the autopilot off', (s) => s.replace('if (caps && caps.builtInAI === false) return false;', '')],
  ['any tab may bring the code (Safari)', (s) => s.replace('if (id !== tabId || !address) return;', 'if (!address) return;')],
  ['any local address ends it (Safari)', (s) => s.replace('if (at.hostname !== back.hostname || at.port !== back.port || at.pathname !== back.pathname) return;', 'if (at.hostname !== back.hostname) return;')],
  ['the tab stays open (Safari)', (s) => s.replace('.then(() => chromeApi.tabs.remove(tabId))', '')],
  ['listeners stay (Safari)', (s) => s.replace('chromeApi.tabs.onUpdated.removeListener(onUpdated);', '')],
  ['window closed reads as a failure', (s) => s.replace('throw fail(/could not be loaded/i.test(message) ? REASONS.unreachable : REASONS.cancelled, message);', 'throw fail(REASONS.failed, message);')]
];

(async () => {
  const clean = await runModuleChecks(loadModule());
  for (const failure of clean) check(false, failure);
  check(clean.length === 0, 'the module passes every module check (' + moduleChecks.length + ' groups)');
  try { await panelChecks(); } catch (error) { check(false, 'the control panel checks threw: ' + (error && error.stack ? error.stack.split('\n').slice(0, 3).join(' | ') : error)); }
  staticChecks();
  for (const [name, edit] of FAULTS) {
    let caught;
    try { caught = (await runModuleChecks(loadModule(edit))).length > 0; } catch (error) { caught = 'threw: ' + error.message; }
    check(caught === true, 'the checks notice a planted fault: ' + name + (caught === true ? '' : ' (' + caught + ')'));
  }
  // Exit once the output is written: to a pipe writes are asynchronous.
  process.stdout.write('\n=== Results: ' + passed + ' passed, ' + failed + ' failed (openrouter-sign-in) ===\n', () => process.exit(failed === 0 ? 0 : 1));
})().catch((error) => { process.stdout.write('threw: ' + (error && error.stack) + '\n'); process.exit(1); });
