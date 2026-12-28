'use strict';

const assert = require('node:assert/strict');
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
    html: '<h1>Fixture &amp; page</h1><script src="/a.js"></script><script type="application/json">{"account":"7"}</script>' });
  const { result } = await page.checkGuards('github.fixture_document', { id: '1' });
  assert.deepEqual(result.data, { account: '7', title: 'Fixture & page', note: 'Parsed', session: token.length });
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

test('results over the size limit and handler exceptions become typed failures', async () => {
  const large = pageFor('github.fixture_large', { requests: [], maxBytes: 64,
    execute: async () => ({ success: true, status: 200, data: 'x'.repeat(65) }) }, {});
  assert.equal((await large.invoke('github.fixture_large', { id: '1' })).result.code, 'RECIPE_RESPONSE_TOO_LARGE');
  const broken = pageFor('github.fixture_broken', { requests: [], execute: async () => { throw new Error('internal detail'); } }, {});
  const { result } = await broken.invoke('github.fixture_broken', { id: '1' });
  assert.equal(result.code, 'RECIPE_DOM_FALLBACK_PENDING');
  assert.ok(!JSON.stringify(result).includes('internal detail'));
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
