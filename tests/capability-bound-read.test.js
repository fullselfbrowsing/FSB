'use strict';

const assert = require('node:assert/strict');
const { readdirSync, readFileSync } = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const { createBoundReadPage } = require('./helpers/bound-read-harness.js');
const catalog = require('../extension/utils/capability-catalog.js');
const { contractProblems } = require('../extension/utils/capability-bound-read.js');
const { matchRequest } = require('../extension/utils/capability-page-kit.js');

const origin = 'https://app.fixture.example';
const token = 'fixture-page-token';
const params = { type: 'object', properties: { id: { type: 'string' } }, required: ['id'], additionalProperties: false };

function register(slug, boundRead) {
  const action = slug.slice(slug.indexOf('.') + 1);
  const handler = {
    tier: 'T1a', origin, sideEffectClass: 'read', params, boundRead,
    handle: (args, ctx) => ctx.executeBoundPageRead({ origin: ctx.origin, namespace: slug.split('.')[0], action, args: args || {} }, ctx.tabId)
  };
  catalog.registerHandler(slug, { tier: 'T1a', handler, origin, params, descriptor: { slug, service: 'app.fixture.example', sideEffectClass: 'read' } });
  const recipe = { schemaVersion: 3, id: slug, origin, endpoint: '/', method: 'GET', authStrategy: 'none', params,
    pageRead: { namespace: slug.split('.')[0], action } };
  return { handler, recipe };
}

function pageFor(slug, boundRead, options) {
  const { handler, recipe } = register(slug, boundRead);
  return createBoundReadPage({ url: origin + '/team/1', handlers: { [slug]: handler }, recipes: { [slug]: recipe }, ...options });
}

const item = {
  requests: [{ method: 'GET', origin: 'https://api.fixture.example', path: '/v1/items/*' }],
  execute: (args, ctx) => ctx.runInPage(async function (request) {
    const kit = globalThis.FsbPageKit.open(request);
    const session = kit.storage('localStorage', 'session');
    if (!session) { return kit.failure('signed-out', 'RECIPE_LOGGED_OUT'); }
    const response = await kit.fetchJson('https://api.fixture.example/v1/items/' + encodeURIComponent(kit.args.id),
      { headers: { Authorization: 'Bearer ' + session } });
    return response.success ? { success: true, status: response.status, data: { name: response.data.name } } : response;
  }, { args })
};

test('a page function keeps the session in the page and both tiers return the same projection', async () => {
  const page = pageFor('github.fixture_item', item, {
    localStorage: { session: token }, secrets: [token],
    respond: ({ url, headers, credentials, mode, redirect }) => {
      assert.equal(url, 'https://api.fixture.example/v1/items/a%2Fb');
      assert.equal(headers.Authorization, 'Bearer ' + token);
      assert.deepEqual([credentials, mode, redirect], ['omit', 'cors', 'manual']);
      return { json: { name: 'Fixture', internal: 'unreturned' } };
    }
  });
  const { result } = await page.checkGuards('github.fixture_item', { id: 'a/b' });
  assert.deepEqual(result, { success: true, status: 200, data: { name: 'Fixture' }, tier: 'T1b' });
});

test('a page function reads the rendered document and its inline scripts', async () => {
  const page = pageFor('github.fixture_document', { requests: [], execute: (args, ctx) => ctx.runInPage(function (request) {
    const kit = globalThis.FsbPageKit.open(request);
    const state = kit.parseJson(kit.inlineScripts('"account"')[0]);
    const parsed = new DOMParser().parseFromString('<p class="note">Parsed</p>', 'text/html');
    return { success: true, status: 200, data: { account: state.account, title: document.querySelector('h1').textContent,
      note: parsed.querySelector('.note').textContent, session: kit.cookie('session').length } };
  }, { args }) }, { cookies: 'theme=dark; session=' + token, secrets: [token],
    html: '<h1>Fixture &amp; page</h1><script src="/a.js"></script><script type="application/json">{"account":"7 &amp; <b>8</b> < 9"}</script>' });
  const { result } = await page.checkGuards('github.fixture_document', { id: '1' });
  // A browser reads script text as it is, without entities or tags.
  assert.deepEqual(result.data, { account: '7 &amp; <b>8</b> < 9', title: 'Fixture & page', note: 'Parsed', session: token.length });
});

test('values cross the page boundary as Chrome copies them', async () => {
  const sent = { z: 1, a: { list: [null, undefined, NaN], none: null }, missing: undefined, nan: NaN, date: new Date(0) };
  const page = pageFor('github.fixture_copy', { requests: [], execute: async (args, ctx) => {
    await assert.rejects(chrome.scripting.executeScript({ target: { tabId: ctx.tabId }, func: () => 1, args: [undefined] }), /unserializable/);
    return ctx.runInPage(request => ({ success: true, status: 200, data: { received: JSON.stringify(request.sent), none: null, nan: NaN,
      endless: Infinity, list: [undefined, NaN, null], date: new Date(0), address: new URL(location.href), map: new Map([[1, 2]]) } }), { sent });
  } });
  const { result } = await page.invoke('github.fixture_copy', { id: '1' });
  assert.equal(JSON.stringify(result.data), JSON.stringify({ address: {}, date: {}, list: [null, null, null], map: {}, none: null,
    received: '{"a":{"list":[null,null,null]},"date":{},"z":1}' }), JSON.stringify(result));
});

test('a page function does not run in a document that replaced the selected one', async () => {
  // Only the page's own world shows the danger: a function in the other world fails in a document without the kit.
  const page = pageFor('github.fixture_account', { requests: [], execute: (args, ctx) => ctx.runInPage(() =>
    ({ success: true, status: 200, data: { account: globalThis.ACCOUNT } }), {}, { world: 'MAIN' }) }, { globals: { ACCOUNT: 'ada' } });
  const { result } = await page.invoke('github.fixture_account', { id: '1' });
  assert.deepEqual(result.data, { account: 'ada' });
  const moved = await page.invoke('github.fixture_account', { id: '1' }, { nextPage: { globals: { ACCOUNT: 'ben' } } });
  assert.deepEqual([moved.result.success, moved.result.reason, moved.result.data], [false, 'page-read-execute-script-failed', undefined]);
});

test('a read that never settles fails, by default before an MCP call stops waiting', async t => {
  const tool = readFileSync(path.join(__dirname, '../mcp/src/tools/capabilities.ts'), 'utf8');
  const mcpWait = Number(/CAPABILITY_INVOKE_TIMEOUT_MS = ([\d_]+);/.exec(tool)[1].replaceAll('_', ''));
  const { setTimeout: wait } = globalThis;
  const delays = [];
  t.mock.method(globalThis, 'setTimeout', (run, delay) => { delays.push(delay); return wait(run, 0); });
  for (const [action, timeoutMs] of [['fixture_endless', undefined], ['fixture_own_limit', 500]]) {
    const page = pageFor('github.' + action, { requests: [], timeoutMs, execute: () => new Promise(() => {}) });
    const { result } = await page.invoke('github.' + action, { id: '1' });
    assert.deepEqual([result.success, result.code, result.reason], [false, 'RECIPE_TIMEOUT', 'bound-read-timeout'], action);
  }
  assert.equal(delays.length, 4, 'one deadline for each run');
  assert.ok(delays[0] <= mcpWait - 2000, 'the failure needs time to reach the caller');
  assert.deepEqual(delays.slice(2), [500, 500]);
});

test('no handler gives one request more time than the whole read has', () => {
  const read = file => readFileSync(path.join(__dirname, '..', file), 'utf8');
  const limit = Number(/DEFAULT_TIMEOUT_MS = (\d+);/.exec(read('extension/utils/capability-bound-read.js'))[1]);
  const waits = readdirSync(path.join(__dirname, '../catalog/handlers')).filter(name => name.endsWith('.js'))
    .flatMap(name => [...read('catalog/handlers/' + name).matchAll(/timeoutMs\s*[:=]\s*(\d+)/g)].map(match => [name, Number(match[1])]));
  assert.ok(waits.length > 0);
  assert.deepEqual(waits.filter(([, wait]) => wait >= limit), []);
});

test('a dotted action binds and a signed-out page sends nothing', async () => {
  const page = pageFor('github.fixture.item', item, { respond: () => assert.fail('No request expected') });
  const { result, requests } = await page.invoke('github.fixture.item', { id: '1' });
  assert.equal(result.code, 'RECIPE_LOGGED_OUT');
  assert.deepEqual(requests, []);
});

test('every transport refuses a request outside the reviewed list', async () => {
  const other = 'https://api.fixture.example/v1/users/1';
  const calls = {
    fixture_page: (args, ctx) => ctx.runInPage(request =>
      globalThis.FsbPageKit.open(request).fetchJson(request.url), { url: other }),
    fixture_method: (args, ctx) => ctx.runInPage(request =>
      globalThis.FsbPageKit.open(request).fetchJson('https://api.fixture.example/v1/items/1', { method: 'POST', body: '{}' }), {}),
    fixture_spec: (args, ctx) => ctx.executeBoundSpec({ url: origin + '/admin', origin, method: 'GET', headers: {}, body: null }),
    fixture_public: (args, ctx) => ctx.fetchPublic('https://api.fixture.example/v1/items/1')
  };
  for (const [action, execute] of Object.entries(calls)) {
    const page = pageFor('github.' + action, { ...item, execute }, { respond: () => assert.fail('No request expected') });
    const { result, requests } = await page.invoke('github.' + action, { id: '1' });
    assert.equal(result.code, 'RECIPE_SCHEMA_INVALID', action);
    assert.equal(result.reason, 'unreviewed-request', action);
    assert.deepEqual(requests, []);
  }
});

test('an anonymous worker read needs an explicit rule and omits credentials', async () => {
  const requests = [{ method: 'GET', origin: 'https://public.fixture.example', path: '/feed', credentials: 'omit', via: 'worker' }];
  const page = pageFor('github.fixture_feed', { requests, execute: async (args, ctx) => {
    const response = await ctx.fetchPublic('https://public.fixture.example/feed?id=' + args.id);
    if (!response.success) { return response; }
    try { return { success: true, status: 200, data: { rows: JSON.parse(response.text).rows } }; } catch (_err) { return ctx.failure('feed-shape'); }
  } }, { respond: request => {
    assert.equal(request.source, 'worker');
    assert.equal(request.credentials, 'omit');
    return { json: { rows: [1, 2] } };
  } });
  const { result } = await page.checkGuards('github.fixture_feed', { id: '1' });
  assert.deepEqual(result.data, { rows: [1, 2] });
});

test('a followed redirect sends the page cookies to the page origin only', async () => {
  const download = 'https://files.fixture.example/export/1';
  const page = finalUrl => pageFor('github.fixture_export', {
    requests: [{ method: 'GET', origin: 'tab', path: '/export/*', redirect: 'follow' },
      { method: 'GET', origin: 'https://files.fixture.example', path: '/export/*' }],
    execute: (args, ctx) => ctx.runInPage(async function (request) {
      const response = await globalThis.FsbPageKit.open(request).fetchJson('/export/1');
      return response.success ? { success: true, status: response.status, data: response.data } : response;
    }, { args })
  }, { respond: () => ({ json: { id: '1' }, finalUrl, redirected: true }) });
  const { result, requests } = await page(download).invoke('github.fixture_export', { id: '1' });
  assert.deepEqual(result.data, { id: '1' });
  assert.deepEqual(requests.map(({ credentials, redirect }) => [credentials, redirect]), [['same-origin', 'follow']]);
  const elsewhere = await page('https://other.fixture.example/export/1').invoke('github.fixture_export', { id: '1' });
  assert.equal(elsewhere.result.success, false);
});

test('results over the size limit and handler exceptions become typed failures', async () => {
  const large = pageFor('github.fixture_large', { requests: [], maxBytes: 64,
    execute: async () => ({ success: true, status: 200, data: 'x'.repeat(65) }) }, {});
  assert.equal((await large.invoke('github.fixture_large', { id: '1' })).result.code, 'RECIPE_RESPONSE_TOO_LARGE');
  const broken = pageFor('github.fixture_broken', { requests: [], execute: async () => { throw new Error('internal detail'); } }, {});
  const { result } = await broken.invoke('github.fixture_broken', { id: '1' });
  assert.equal(result.code, 'RECIPE_DOM_FALLBACK_PENDING');
  assert.ok(!JSON.stringify(result).includes('internal detail'));
});

const graph = 'https://graph.microsoft.com';
const mailApp = '9199bf20-a13f-4107-85dc-02114787ef48';
const otherApp = '2821b473-fe24-4c86-ba16-62834d6e80c3';
const user = (digit, tenant = 't') => ({ oid: digit.repeat(8) + '-0000-4000-8000-000000000000', home: digit.repeat(8) + '-0000-4000-8000-000000000000.' + 't'.repeat(8),
  tenant: tenant.repeat(8), name: 'user' + digit + '@fixture.example' });
const [ada, ben] = [user('a'), user('b')];
// Ada as a guest of another organisation: the same home account under another object ID.
const guest = { ...user('a', 'g'), oid: 'c'.repeat(8) + '-0000-4000-8000-000000000000' };
const inSeconds = seconds => String(Math.floor(Date.now() / 1000) + seconds);
const bytes = text => Buffer.from(text, 'base64url');

// Writes what msal-browser stores for one app: the account index that all apps on an origin share, the app's key
// index and active-account filters, and one entry per account and credential. Schema 0 is msal-browser 4.18 and
// earlier, schema 4 is 5.32. The library removes a key index that has become empty. encryptWith is the
// msal.cache.encryption cookie value.
async function msalCache({ schema = 0, app = mailApp, users = [ada], accounts = users, active, tokens = [{}], encryptWith }) {
  const store = {};
  const name = suffix => 'msal.' + (schema ? schema + '.' : '') + suffix;
  const put = async (list, entry, parts) => {
    const key = [...(schema ? ['msal.' + schema] : []), entry.homeAccountId, entry.environment, ...parts].join(schema < 2 ? '-' : '|').toLowerCase();
    list.push(key);
    store[key] = JSON.stringify(entry);
    if (!encryptWith) return;
    const nonce = crypto.getRandomValues(new Uint8Array(16));
    const base = await crypto.subtle.importKey('raw', bytes(encryptWith.key), 'HKDF', false, ['deriveKey']);
    const derived = await crypto.subtle.deriveKey({ name: 'HKDF', salt: nonce, hash: 'SHA-256', info: Buffer.from(key.includes(app) ? app : '') }, base,
      { name: 'AES-GCM', length: 256 }, false, ['encrypt']);
    const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv: new Uint8Array(12) }, derived, Buffer.from(store[key]));
    store[key] = JSON.stringify({ id: encryptWith.id, nonce: Buffer.from(nonce).toString('base64url'), data: Buffer.from(data).toString('base64url'),
      lastUpdatedAt: String(Date.now()) });
  };
  const owned = (owner, more) => ({ homeAccountId: owner.home, environment: 'login.windows.net', realm: owner.tenant, lastUpdatedAt: String(Date.now()), ...more });
  const credential = (list, entry) => put(list, entry, [entry.credentialType, app, entry.realm, entry.target || '', '', '']);
  const accountKeys = [];
  for (const owner of accounts) {
    await put(accountKeys, owned(owner, { localAccountId: owner.oid, username: owner.name, authorityType: 'MSSTS' }), [owner.tenant]);
  }
  const index = { idToken: [], accessToken: [], refreshToken: [] };
  for (const owner of users) {
    const claims = Buffer.from(JSON.stringify({ oid: owner.oid, tid: owner.tenant, preferred_username: owner.name })).toString('base64url');
    await credential(index.idToken, owned(owner, { credentialType: 'IdToken', clientId: app, secret: 'e30.' + claims + '.fixture' }));
  }
  for (const { owner = users[0], scope = graph + '/Mail.Read', type = 'AccessToken', ...more } of tokens) {
    await credential(index.accessToken, owned(owner, { credentialType: type, clientId: app, secret: token, target: 'openid profile ' + scope,
      cachedAt: inSeconds(-60), expiresOn: inSeconds(3600), tokenType: type === 'AccessToken' ? 'Bearer' : 'pop',
      ...(schema === 4 ? { additionalCacheKeyComponents: { clientCapabilities: '[]' } } : {}), ...more }));
  }
  store[name('account.keys')] = JSON.stringify(accountKeys);
  if (Object.values(index).some(list => list.length)) { store[name('token.keys.' + app)] = JSON.stringify(index); }
  if (active) {
    store[`msal.${app}.active-account-filters`] = JSON.stringify({ homeAccountId: active.home, localAccountId: active.oid, tenantId: active.tenant });
  }
  return store;
}

// Puts several caches on one origin, joining the indexes that they share.
function together(...stores) {
  return stores.reduce((joined, store) => {
    const next = { ...joined, ...store };
    for (const key of Object.keys(store).filter(name => name in joined && /\.keys(?:\.|$)/.test(name))) {
      const [a, b] = [JSON.parse(joined[key]), JSON.parse(store[key])];
      next[key] = JSON.stringify(Array.isArray(a) ? [...a, ...b] : { idToken: [...a.idToken, ...b.idToken], accessToken: [...a.accessToken, ...b.accessToken] });
    }
    return next;
  });
}

const graphRead = wanted => ({ requests: [{ method: 'GET', origin: graph, path: '/v1.0/me' }], execute: (args, ctx) => ctx.runInPage(async function (request) {
  const kit = globalThis.FsbPageKit.open(request);
  const session = await kit.microsoftToken(request.wanted);
  if (!session.success) { return session; }
  const response = await kit.fetchJson('https://graph.microsoft.com/v1.0/me', { headers: { Authorization: 'Bearer ' + session.token } });
  return response.success ? { success: true, status: response.status, data: { id: response.data.id, account: session.account } } : response;
}, { args, wanted: { resource: 'https://graph.microsoft.com', anyScope: ['Mail.Read', 'Mail.ReadWrite'], ...wanted } }) });

const stale = 'fixture-stale-token';
const cookieFor = value => 'theme=dark; msal.cache.encryption=' + encodeURIComponent(JSON.stringify(value));
const session = { id: 'fixture-session', key: Buffer.alloc(32, 7).toString('base64url') };
const earlier = { id: 'earlier-session', key: Buffer.alloc(32, 9).toString('base64url') };

function graphPage(localStorage, { wanted, ...options } = {}) {
  return pageFor('github.fixture_graph', graphRead(wanted), { localStorage, secrets: [token, stale, session.key, earlier.key], respond: ({ headers }) => {
    assert.equal(headers.Authorization, 'Bearer ' + token);
    return { json: { id: 'fixture-user' } };
  }, ...options });
}

test('a Microsoft token comes from the active account in every msal-browser cache layout', async () => {
  const account = { homeAccountId: ada.home, tenantId: ada.tenant, localAccountId: ada.oid, username: ada.name };
  const both = { users: [ben, ada], active: ada, tokens: [{ owner: ben, secret: stale }, { owner: ada }] };
  const encrypted = await msalCache({ ...both, schema: 4, encryptWith: session });
  assert.ok(!JSON.stringify(encrypted).includes(token));
  const guarded = await graphPage(encrypted, { cookies: cookieFor(session) }).checkGuards('github.fixture_graph', { id: '1' });
  assert.deepEqual(guarded.result.data, { id: 'fixture-user', account });

  const bothTenants = { users: [guest, ada], active: ada, tokens: [{ owner: guest, secret: stale }, { owner: ada }] };
  const { tenantId: _tenant, ...olderFilters } = JSON.parse((await msalCache(both))[`msal.${mailApp}.active-account-filters`]);
  const leftBehind = await msalCache({ app: otherApp, schema: 3, users: [ben], active: ben, tokens: [{ secret: stale }], encryptWith: earlier });
  const broker = { app: otherApp, schema: 2, users: [], tokens: [] };
  // Cache keys are in lower case. The account ID in them need not be.
  const capitals = { ...ben, home: ben.home.toUpperCase() };
  const cases = {
    'schema 0': [await msalCache(both)],
    'schema 1': [await msalCache({ ...both, schema: 1 })],
    'schema 2': [await msalCache({ ...both, schema: 2 })],
    'schema 0, encrypted': [await msalCache({ ...both, encryptWith: session }), { cookies: cookieFor(session) }],
    'session storage': [{}, { sessionStorage: await msalCache(both) }],
    'filters without a tenant': [{ ...await msalCache(bothTenants), [`msal.${mailApp}.active-account-filters`]: olderFilters }],
    'one account, none marked': [await msalCache({})],
    'filters without a local account ID': [{ ...await msalCache({ ...bothTenants, users: [guest, ben, ada] }),
      [`msal.${mailApp}.active-account-filters`]: { homeAccountId: ada.home, localAccountId: '', tenantId: ada.tenant } }],
    'the marked tenant of one account': [await msalCache(bothTenants)],
    'filters that name a removed account': [await msalCache({ active: ben })],
    'an account added after an upgrade': [together(await msalCache({ schema: 3, users: [ben], tokens: [{ secret: stale }] }),
      await msalCache({ schema: 4, active: ada }))],
    'another app left over from an earlier session': [together(await msalCache({ schema: 3, encryptWith: session }), leftBehind), { cookies: cookieFor(session) }],
    'another account left over from an earlier session': [together(await msalCache({}),
      await msalCache({ users: [ben], tokens: [{ secret: stale }], encryptWith: earlier })), { cookies: cookieFor(session) }],
    'a resource with a trailing slash': [await msalCache({ tokens: [{ scope: graph + '//mail.readwrite ' + graph + '//.default' }] })],
    'a bare Graph permission': [await msalCache({ tokens: [{ scope: 'Mail.Read' }] })],
    'a personal service scope': [await msalCache({ tokens: [{ scope: 'service::api.fixture.example::MBI_SSL' }] }),
      { wanted: { resource: 'service::api.fixture.example', anyScope: ['MBI_SSL'] } }],
    'the newest token, not the one that lasts longest': [together(
      await msalCache({ schema: 3, tokens: [{ secret: stale, cachedAt: inSeconds(-7000), expiresOn: inSeconds(80000) }] }), await msalCache({ schema: 4 }))],
    'an older token when the newest has expired': [await msalCache({ tokens: [{ secret: stale, cachedAt: inSeconds(0), expiresOn: inSeconds(30) },
      { scope: graph + '/Mail.ReadWrite' }] })],
    'a token requested with client capabilities': [await msalCache({ schema: 4, tokens: [{ additionalCacheKeyComponents: { clientCapabilities: '["CP1"]' } }] })],
    'a token for the named resource': [await msalCache({ tokens: [{ scope: 'Mail.Read', resource: graph, additionalCacheKeyComponents: {} }] })],
    'an app ID in capitals': [await msalCache({ app: mailApp.toUpperCase(), encryptWith: session }), { cookies: cookieFor(session) }],
    'two apps, one account, one through a broker': [together(await msalCache({}),
      await msalCache({ ...broker, accounts: [ada], active: ada }))],
    'a marked account beside one that a broker holds': [together(await msalCache({ active: ada }), await msalCache({ ...broker, accounts: [ben] }))],
    'two apps, one account': [together(await msalCache({ tokens: [] }), await msalCache({ app: otherApp, schema: 3 }))],
    'a named app': [together(await msalCache({}), await msalCache({ app: otherApp, users: [capitals], tokens: [{ secret: stale }] })), { wanted: { clientIds: [mailApp] } }],
    'a named app, another through a broker': [together(await msalCache({}), await msalCache({ ...broker, accounts: [capitals], active: capitals })),
      { wanted: { clientIds: [mailApp] } }]
  };
  for (const [name, [store, options]] of Object.entries(cases)) {
    const { result } = await graphPage(store, options).invoke('github.fixture_graph', { id: '1' });
    assert.deepEqual(result.data, { id: 'fixture-user', account }, name + ': ' + JSON.stringify(result));
  }
});

test('a Microsoft token read refuses every cache it cannot tie to one signed-in account', async () => {
  const plain = await msalCache({});
  const indexKey = `msal.token.keys.${mailApp}`;
  const { idToken: [idKey], accessToken: [tokenKey] } = JSON.parse(plain[indexKey]);
  const [accountKey] = JSON.parse(plain['msal.account.keys']);
  const encrypted = await msalCache({ encryptWith: session });
  const sealed = JSON.parse(encrypted[tokenKey]);
  const leftBehind = await msalCache({ app: otherApp, schema: 3, users: [ben], encryptWith: earlier });
  const cookies = cookieFor(session);
  const one = async options => [await msalCache({ tokens: [options] })];
  // Ada chose to stay signed in, so her entries are plain. Ben did not.
  const mixed = together(plain, await msalCache({ users: [ben], encryptWith: session }));
  const mixedApps = together(plain, await msalCache({ app: otherApp, schema: 3, users: [ben], encryptWith: session }));
  // A broker holds Ben's tokens, so the cache has his account entry alone, and no key index for his app.
  const broker = { app: otherApp, schema: 2, users: [], accounts: [ben], active: ben, tokens: [] };
  const unmarkedBroker = await msalCache({ ...broker, active: undefined });
  const withoutTenant = store => ({ ...store, [`msal.${mailApp}.active-account-filters`]: { homeAccountId: guest.home, localAccountId: guest.oid } });
  const altered = (key, more) => ({ ...plain, [key]: { ...JSON.parse(plain[key]), ...more } });
  const cases = {
    'microsoft-signed-out': [
      [{}],
      [await msalCache({ users: [], tokens: [] })],
      // msal-browser 4.18 signs an account out of every app but removes only its own tokens.
      [await msalCache({ accounts: [], active: ada })],
      [encrypted, { cookies: cookieFor({ ...session, id: 'later-session' }) }]
    ],
    'microsoft-account-ambiguous': [
      [await msalCache({ users: [ada, ben] })],
      [await msalCache({ users: [ada, guest] })],
      [together(plain, await msalCache({ app: otherApp, users: [ben] }))],
      [together(plain, await msalCache(broker))],
      [together(await msalCache({ active: ada }), await msalCache(broker)), { wanted: { clientIds: [mailApp, otherApp] } }],
      [together(plain, await msalCache({ ...broker, encryptWith: session })), { cookies }],
      [together(plain, unmarkedBroker)],
      [await msalCache({ accounts: [ada, ben] })],
      // Ben's app marks nobody. An empty key index is all that shows it is there.
      [{ ...together(await msalCache({ active: ada }), unmarkedBroker), [`msal.token.keys.${otherApp}`]: { idToken: [], accessToken: [], refreshToken: [] } }],
      [mixed, { cookies }],
      [mixedApps, { cookies }]
    ],
    'microsoft-token-missing': [
      await one({ scope: 'https://outlook.office.com/Mail.Read' }),
      await one({ scope: graph + '.evil.example/Mail.Read' }),
      await one({ scope: 'https://evil.example/graph.microsoft.com/Mail.Read' }),
      await one({ scope: graph + '/Mail.ReadBasic' }),
      [...await one({ scope: 'Mail.Read' }), { wanted: { resource: 'https://outlook.office.com' } }],
      await one({ type: 'AccessToken_With_AuthScheme' }),
      await one({ owner: guest }),
      await one({ scope: 'Mail.Read', resource: 'https://mcp.fixture.example' }),
      await one({ additionalCacheKeyComponents: { attribute_tokens: 'fixture' } }),
      await one({ additionalCacheKeyComponents: { attribute_tokens: 'fixture', clientCapabilities: '[]' } }),
      [await msalCache({ users: [ada, ben], active: ada, tokens: [{ owner: ben }] })],
      [await msalCache(broker)],
      [unmarkedBroker],
      [withoutTenant(plain)],
      [together(await msalCache({ tokens: [] }), leftBehind), { cookies }]
    ],
    'microsoft-token-expired': [
      await one({ expiresOn: inSeconds(-1) }),
      await one({ expiresOn: inSeconds(30) }),
      await one({ expiresOn: '9999999999junk' })
    ],
    'microsoft-cache-unknown-format': [
      [{ ...plain, [indexKey]: 'not json' }],
      [{ ...plain, [indexKey]: { accessToken: [tokenKey] } }],
      [{ ...plain, [idKey]: 'not json' }],
      // The second account cannot be read, so the first one is not known to be the only one.
      [{ ...plain, broken: 'not json', [indexKey]: { idToken: [idKey, 'broken'], accessToken: [tokenKey] } }],
      [{ ...plain, 'msal.account.keys': 'not json' }],
      [{ ...plain, [accountKey]: {} }],
      [altered(tokenKey, { secret: null })],
      [altered(tokenKey, { clientId: otherApp }), { wanted: { clientIds: [mailApp] } }],
      [altered(idKey, { clientId: otherApp }), { wanted: { clientIds: [mailApp] } }]
    ],
    'microsoft-cache-encrypted': [
      [encrypted],
      [encrypted, { cookies: cookieFor({ ...session, key: earlier.key }) }],
      [{ ...encrypted, [tokenKey]: { ...sealed, data: sealed.data.slice(0, -4) } }, { cookies }],
      [mixed],
      [mixed, { cookies: cookies + '; msal.cache.encryption=second' }],
      [mixed, { cookies: cookieFor({ ...session, key: earlier.key }) }],
      [mixedApps],
      [mixedApps, { wanted: { clientIds: [mailApp, otherApp] } }],
      [together(plain, await msalCache({ ...broker, encryptWith: session }))]
    ]
  };
  for (const [reason, stores] of Object.entries(cases)) {
    for (const [position, [store, options]] of stores.entries()) {
      const { result, requests } = await graphPage(store, options).invoke('github.fixture_graph', { id: '1' });
      assert.equal(result.reason, reason, reason + ' ' + position + ': ' + JSON.stringify(result));
      assert.equal(result.code, reason === 'microsoft-signed-out' ? 'RECIPE_LOGGED_OUT' : 'RECIPE_DOM_FALLBACK_PENDING');
      assert.deepEqual(requests, []);
    }
  }
  const damaged = { ...plain, broken: 'not json', [indexKey]: { idToken: [idKey, 'removed'], accessToken: ['broken', 'removed', tokenKey], refreshToken: [] } };
  assert.equal((await graphPage(damaged).invoke('github.fixture_graph', { id: '1' })).result.success, true);
});

test('request rules match one method, origin, path, query and GraphQL operation', () => {
  const allowed = (rule, request) => !!matchRequest([rule], { method: rule.method, ...request }, origin);
  const get = { method: 'GET', origin: 'tab', path: '/api/*/items' };
  assert.equal(allowed(get, { url: origin + '/api/1/items?x=1' }), true);
  for (const url of [origin + '/api/1/2/items', origin + '/api//items', origin + '/api/1/items/2', 'https://evil.example/api/1/items',
    origin.replace('https', 'http') + '/api/1/items', origin + '/api/1/../items', 'https://user@app.fixture.example/api/1/items']) {
    assert.equal(allowed(get, { url }), false, url);
  }
  const wildcard = { method: 'GET', origin: 'https://*.fixture.example', path: '/v1/**' };
  assert.equal(allowed(wildcard, { url: 'https://eu.api.fixture.example/v1/a/b' }), true);
  for (const url of ['https://fixture.example/v1/a', 'https://api.fixture.example.evil.example/v1/a', 'https://evilfixture.example/v1/a',
    'https://api.fixture.example/v1/', 'https://api.fixture.example/v2/a']) {
    assert.equal(allowed(wildcard, { url }), false, url);
  }
  const rpc = { method: 'POST', origin: 'tab', path: '/rpc', query: { id: ['read'] } };
  assert.equal(allowed(rpc, { url: origin + '/rpc?id=read', body: '' }), true);
  assert.equal(allowed(rpc, { url: origin + '/rpc?id=read&id=write', body: '' }), false);
  assert.equal(allowed(rpc, { url: origin + '/rpc', body: '' }), false);
  const graphql = { method: 'POST', origin: 'tab', path: '/graphql', graphql: ['Item'] };
  const send = body => allowed(graphql, { url: origin + '/graphql', body: JSON.stringify(body) });
  assert.equal(send({ operationName: 'Item', query: 'query Item { item { id } }' }), true);
  assert.equal(send([{ operationName: 'Item' }]), true);
  assert.equal(send({ operationName: 'Other', query: 'query Other { item { id } }' }), false);
  assert.equal(send({ operationName: 'Item', query: 'mutation Item { remove }' }), false);
  assert.equal(send({ operationName: 'Item', query: '# note\nmutation Item { remove }' }), false);
  assert.equal(send({ operationName: 'Item', query: 'query A { a }\nmutation Item { remove }' }), false);
  assert.equal(send([]), false);
});

test('the contract check names incomplete or overly broad bindings', () => {
  const problems = boundRead => contractProblems({ sideEffectClass: 'read', origin, boundRead });
  const execute = async () => null;
  assert.deepEqual(problems(item), []);
  assert.deepEqual(problems({ requests: [], matchesOrigin: value => value === 'https://a.fixture.example', exampleOrigin: 'https://a.fixture.example', execute }), []);
  for (const contract of [
    { requests: [] }, { execute }, { requests: [], execute, extra: 1 }, { requests: [], execute, exampleOrigin: origin },
    { requests: [], execute, matchesOrigin: () => true, exampleOrigin: origin },
    { requests: [], execute, matchesOrigin: value => /fixture\.example/.test(value), exampleOrigin: origin },
    ...[{ method: 'DELETE', origin: 'tab', path: '/a' }, { method: 'GET', origin: 'http://a.example', path: '/a' },
      { method: 'GET', origin: 'https://*', path: '/a' }, { method: 'GET', origin: 'https://*.com', path: '/a' }, { method: 'GET', origin: 'tab', path: '/**' },
      { method: 'GET', origin: 'tab', path: '/a?b=1' }, { method: 'POST', origin: 'tab', path: '/a' },
      { method: 'GET', origin: 'tab', path: '/a', via: 'worker', credentials: 'omit' },
      { method: 'GET', origin: 'https://a.example', path: '/a', via: 'worker' }].map(rule => ({ requests: [rule], execute }))
  ]) assert.notDeepEqual(problems(contract), [], JSON.stringify(contract));
  assert.notDeepEqual(contractProblems({ sideEffectClass: 'write', origin, boundRead: item }), []);
});

// Each reply is read by code in the worker or used to find the account. The caller gets a projection, never the page.
const largePages = [
  { app: 'hackernews', slug: 'hackernews.list_top_stories', url: 'https://news.ycombinator.com/', args: {},
    html: '<table><tr class="athing" id="123"><td><span class="titleline"><a href="https://example.test/">Fixture</a></span></td></tr>'
      + '<tr><td><span class="score">42 points</span><a class="hnuser">fixture</a></td></tr></table>' },
  { app: 'stackoverflow', slug: 'stackoverflow.list_questions', url: 'https://stackoverflow.com/questions', args: {},
    html: '<div id="question-summary-123"><h3 class="s-post-summary--content-title"><a href="/questions/123/fixture">Fixture</a></h3></div>' },
  { app: 'yelp', slug: 'yelp.search_businesses', url: 'https://www.yelp.com/', args: { query: 'fixture', location: '' },
    html: '<script>window.yelp = window.yelp || {}; window.yelp.react_root_props = ' + JSON.stringify({ legacyProps: { searchAppProps: { searchPageProps: {
      mainContentComponentsListProps: { result: { bizId: 'fixture', searchResultBusiness: { name: 'Fixture' } } },
      searchContext: { totalResults: 1, startResult: 0, resultsPerPage: 10 } } } } }) + ';</script>' },
  { app: 'mongodb', slug: 'mongodb.get_current_user', url: 'https://cloud.mongodb.com/v2', args: {},
    html: '<script>var PARAMS = ' + JSON.stringify({ appUser: { id: 'fixture', firstName: 'Fixture' } }) + ';</script>' },
  { app: 'mongodb', slug: 'mongodb.list_clusters', url: 'https://cloud.mongodb.com/v2', args: {}, json: [{ name: 'fixture' }],
    html: '<script>var PARAMS = ' + JSON.stringify({ currentGroup: { id: '7a0a1e7e0f2912c554080adc' } }) + ';</script>' },
  { app: 'lucid', slug: 'lucid.list_groups', url: 'https://lucid.app/documents', args: {}, json: [{ name: 'fixture' }],
    html: '<script>' + JSON.stringify({ userId: 'fixture-111', accountId: 'fixture-222' }) + '</script>' },
  { app: 'amplitude', slug: 'amplitude.list_users', url: 'https://app.amplitude.com/analytics', args: {}, json: { data: { users: [] } },
    html: '<script>intercomSettings = {"org_id":"fixture"};</script>' },
  { app: 'posthog', slug: 'posthog.list_dashboards', url: 'https://us.posthog.com/project/42', args: {}, json: { results: [] },
    html: '<script>' + JSON.stringify({ current_team: { id: 42 } }) + '</script>' }
];

for (const { app, slug, url, args, html, json } of largePages) {
  test(slug + ' reads a page of 300 KB and refuses one over 4 MB', async () => {
    const read = async size => {
      const page = createBoundReadPage({ app, url,
        respond: (request, index) => index === 0 ? { text: '<!--' + 'x'.repeat(size) + '-->' + html } : { json } });
      const { result, requests } = await page.run(slug, args, { tier: 'T1b' });
      assert.equal(requests.length, result.success && json ? 2 : 1);
      assert.ok(!('text' in result), 'The page itself must not reach the caller');
      return result;
    };
    const small = await read(1024);
    assert.equal(small.success, true, JSON.stringify(small));
    assert.deepEqual(await read(300 * 1024), small);
    assert.equal((await read(4 * 1024 * 1024)).code, 'RECIPE_RESPONSE_TOO_LARGE');
  });
}
