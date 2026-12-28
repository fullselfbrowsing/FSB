'use strict';

/**
 * Runs a bound read through the real router, interpreter and dispatcher against a
 * scripted page. Page functions run from their source text in a separate context, as
 * in Chrome, so a function that reads an outer variable fails here too.
 *
 *   const page = createBoundReadPage({
 *     app: 'example',                          // catalog/handlers/example.js
 *     url: 'https://app.example.com/t/1',      // the selected tab
 *     cookies: 'session=1', localStorage: { key: 'value' }, scripts: ['window.x = 1'],
 *     html: '<main>...</main>',                 // parsed by mini-dom; use instead of scripts and elements
 *     elements: { 'meta[name="csrf"]': [{ content: 'token' }] },   // querySelector fixtures
 *     globals: { __STATE__: {} },              // visible only to world: 'MAIN'
 *     secrets: ['token'],                      // must never reach the worker or the result
 *     respond(request) { return { json: { ok: true } }; }
 *   });
 *   const { result, requests } = await page.invoke('example.get_item', { id: '1' });
 *   await page.checkGuards('example.get_item', { id: '1' });
 *
 * A respond fixture is { status, json, text, headers, finalUrl, type }. The body is {}
 * unless json or text gives one, and { json: null } sends null. Returning undefined
 * marks the request as unexpected and fails the test.
 */

const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { createDocument } = require('./mini-dom.js');

const root = path.resolve(__dirname, '../..');
const extension = path.join(root, 'extension');

if (!globalThis.CfworkerJsonSchema) {
  vm.runInThisContext(readFileSync(path.join(extension, 'lib/cfworker-json-schema.min.js'), 'utf8'));
}
globalThis.jmespath = require('../../extension/lib/jmespath.min.js');
require('../../extension/utils/capability-recipe-schema.js');
require('../../extension/utils/capability-auth-strategies.js');
require('../../extension/utils/capability-interpreter.js');
require('../../extension/utils/capability-fetch.js');
require('../../extension/utils/capability-bound-read.js');
require('../../extension/utils/capability-rot-detector.js');
const catalog = require('../../extension/utils/capability-catalog.js');
const { invoke } = require('../../extension/utils/capability-router.js');

const TAB_ID = 7;
const clone = value => value === undefined ? undefined : JSON.parse(JSON.stringify(value));

function storageArea(values) {
  const entries = new Map(Object.entries(values || {}).map(([key, value]) => [key, typeof value === 'string' ? value : JSON.stringify(value)]));
  return {
    get length() { return entries.size; },
    key: index => [...entries.keys()][index] ?? null,
    getItem: key => entries.get(key) ?? null
  };
}

function createBoundReadPage(options) {
  const handlers = options.handlers ?? require(path.join(root, 'catalog/handlers', options.app + '.js'));
  const secrets = options.secrets || [];
  let state;

  function reply(url, fixture) {
    const status = fixture.status ?? 200;
    const text = fixture.text ?? JSON.stringify(fixture.json === undefined ? {} : fixture.json);
    const response = new Response([204, 304].includes(status) ? null : text, {
      status, headers: { 'Content-Type': fixture.text === undefined ? 'application/json' : 'text/html', ...fixture.headers }
    });
    Object.defineProperty(response, 'url', { value: fixture.finalUrl ?? url });
    if (fixture.type) Object.defineProperty(response, 'type', { value: fixture.type });
    if (fixture.redirected) Object.defineProperty(response, 'redirected', { value: true });
    return response;
  }

  function sender(source) {
    return async (url, init = {}) => {
      const request = {
        source, url: String(url), method: init.method || 'GET', headers: { ...init.headers },
        body: init.body === undefined || init.body === null ? null : String(init.body),
        credentials: init.credentials, mode: init.mode, redirect: init.redirect
      };
      state.requests.push(request);
      const fixture = await (state.respond || options.respond)(request, state.requests.length - 1);
      if (state.afterRequest) state.afterRequest(request);
      if (!fixture) {
        state.unexpected.push(request.method + ' ' + request.url);
        throw new TypeError('Unexpected request');
      }
      return reply(request.url, fixture);
    };
  }

  function pageContext(world) {
    const elements = options.elements || {};
    const scripts = (options.scripts || []).map(textContent => ({ textContent, getAttribute: () => null }));
    const select = selector => selector === 'script' ? scripts : elements[selector] || [];
    const parsed = options.html === undefined ? null : Object.assign(createDocument(options.html), { cookie: options.cookies || '' });
    const scope = {
      location: new URL(state.pageUrl), fetch: sender('page'),
      document: options.document || parsed || {
        cookie: options.cookies || '', title: options.title || '',
        querySelectorAll: select, querySelector: selector => select(selector)[0] || null,
        getElementById: id => select('#' + id)[0] || null
      },
      localStorage: storageArea(options.localStorage), sessionStorage: storageArea(options.sessionStorage),
      URL, URLSearchParams, AbortController, TextDecoder, TextEncoder, FormData, Headers, Response, Blob,
      DOMParser: class { parseFromString(html) { return createDocument(html); } },
      setTimeout, clearTimeout, atob, btoa, crypto: globalThis.crypto, performance, structuredClone,
      ...(world === 'MAIN' ? options.globals : options.isolatedGlobals)
    };
    scope.window = scope.self = scope;
    return vm.createContext(scope);
  }

  function checkSecrets(value, where) {
    const text = JSON.stringify(value) || '';
    for (const secret of secrets) assert.ok(!text.includes(secret), 'A session value reached ' + where);
  }

  const chromeFake = {
    tabs: { get: async id => {
      assert.equal(id, TAB_ID);
      return { id, url: state.tabUrl };
    } },
    scripting: { executeScript: async ({ target, world = 'ISOLATED', files, func, args = [] }) => {
      assert.equal(target.tabId, TAB_ID);
      state.contexts[world] ||= pageContext(world);
      const context = state.contexts[world];
      if (files) {
        let value;
        for (const file of files) value = vm.runInContext(readFileSync(path.join(extension, file), 'utf8'), context, { filename: file });
        return [{ documentId: 'fixture-document', result: clone(value) }];
      }
      checkSecrets(args, 'the extension worker');
      const list = args.map(arg => vm.runInContext('(' + (JSON.stringify(arg) ?? 'undefined') + ')', context));
      const result = clone(await vm.runInContext('(' + func.toString() + ')', context)(...list));
      checkSecrets(result, 'the extension worker');
      return [{ documentId: 'fixture-document', result }];
    } }
  };

  // Runs one tier. overrides: { tabUrl, pageUrl, mode, respond, afterRequest, origin, tier }
  async function run(slug, args = {}, overrides = {}) {
    const recipe = options.recipes?.[slug] ?? require(path.join(root, 'catalog/recipes/cohorts', slug + '.json'));
    const url = overrides.tabUrl || options.url;
    const origin = overrides.origin || new URL(options.url).origin;
    state = { requests: [], unexpected: [], contexts: {}, tabUrl: url, pageUrl: overrides.pageUrl || url,
      respond: overrides.respond, afterRequest: overrides.afterRequest };
    const names = ['chrome', 'fetch', 'FsbRecipeIndex', 'FsbConsentPolicyStore'];
    const previous = Object.fromEntries(names.map(name => [name, globalThis[name]]));
    Object.assign(globalThis, {
      chrome: chromeFake, fetch: sender('worker'),
      FsbRecipeIndex: { recipes: [recipe], descriptors: [],
        migration: { schemaVersion: 1, cohorts: [{ id: 'fixture', enabled: overrides.tier !== 'T1a', operations: [slug] }] } },
      FsbConsentPolicyStore: { readPolicies: async () => ({}), getConsentForOrigin: () => ({ mode: overrides.mode || 'auto' }) }
    });
    try {
      catalog.seedHeadHandlers();
      catalog.clearBundledQuarantine(slug);
      const result = await invoke(slug, structuredClone(args), { origin, tabId: TAB_ID, url });
      checkSecrets(result, 'the tool result');
      if (!overrides.allowUnexpected) assert.deepEqual(state.unexpected, [], 'Unexpected requests');
      return { result, requests: state.requests };
    } finally {
      catalog.clearBundledQuarantine(slug);
      for (const name of names) {
        if (previous[name] === undefined) delete globalThis[name];
        else globalThis[name] = previous[name];
      }
    }
  }

  // Runs the bundled recipe and the T1a handler and checks that they agree.
  async function invokeBoth(slug, args, overrides) {
    assert.ok(handlers[slug]?.boundRead, slug + ' needs a boundRead contract');
    const recipe = await run(slug, args, { ...overrides, tier: 'T1b' });
    const legacy = await run(slug, args, { ...overrides, tier: 'T1a' });
    if (recipe.result.success) assert.equal(recipe.result.tier, 'T1b');
    assert.deepEqual({ ...recipe.result, tier: null }, { ...legacy.result, tier: null });
    assert.deepEqual(recipe.requests, legacy.requests);
    return recipe;
  }

  // The refusals that every bound read shares. args must describe a call that succeeds.
  async function checkGuards(slug, args = {}) {
    const passed = await invokeBoth(slug, args);
    assert.equal(passed.result.success, true, JSON.stringify(passed.result));
    const elsewhere = 'https://unrelated.example/';
    const refusals = [{ tabUrl: elsewhere }, { mode: 'off' }, { origin: 'https://unrelated.example', tabUrl: elsewhere }];
    // The document can navigate before Chrome updates the tab. A worker-only read never enters it.
    if (!passed.requests.length || passed.requests.some(request => request.source === 'page')) refusals.push({ pageUrl: elsewhere });
    for (const overrides of refusals) {
      const refused = await run(slug, args, overrides);
      assert.equal(refused.result.success, false);
      assert.deepEqual(refused.requests, []);
    }
    if (!passed.requests.length) return passed;
    for (const fixture of [{ status: 401 }, { status: 503 }, { type: 'opaqueredirect' }, { text: '<html>Sign in</html>' }]) {
      const failed = await invokeBoth(slug, args, { respond: () => fixture, allowUnexpected: true });
      assert.equal(failed.result.success, false, 'A failed response must not become a result: ' + JSON.stringify(fixture));
      assert.equal(failed.result.data, undefined);
    }
    const moved = await run(slug, args, { afterRequest: () => { state.tabUrl = elsewhere; } });
    assert.equal(moved.result.success, false, 'The selected tab moved during the read');
    return passed;
  }

  return { invoke: invokeBoth, run, checkGuards, handlers };
}

// Lets an existing handler test keep its scripted executeBoundSpec. The handler's own
// execute runs against it without a selected page.
function withDirectReads(ctx, handlers) {
  return { ...ctx, executeBoundPageRead: async request => {
    const slug = request.namespace + '.' + request.action;
    return handlers[slug].boundRead.execute(request.args, { ...ctx, slug, origin: request.origin, tabUrl: ctx.url || request.origin + '/',
      failure: globalThis.FsbPageKit.failure, executeBoundSpec: spec => ctx.executeBoundSpec(spec, ctx.tabId) });
  } };
}

module.exports = { createBoundReadPage, withDirectReads };
