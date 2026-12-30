(function (global) {
  'use strict';

  /**
   * Generic page-bound reads.
   *
   * A read handler opts in by exposing a boundRead contract:
   *
   *   boundRead: {
   *     requests: [{ method, origin, path, ... }],   // every request the read may send
   *     matchesOrigin(origin),                       // only for apps served from several hosts
   *     exampleOrigin, exampleArgs,                  // fixtures for the recipe generator
   *     maxBytes, timeoutMs,
   *     async execute(args, ctx) { ... }             // returns { success, status, data }
   *   }
   *
   * The bundled recipe and the T1a handler both reach execute through
   * executeBoundPageRead, so the two routes share one transport. ctx offers:
   *
   *   ctx.executeBoundSpec(spec)            a request built by the worker, sent by the selected page
   *   ctx.runInPage(func, input, options)   a self-contained function run in the selected page
   *   ctx.fetchPublic(url, options)         an anonymous GET sent by the worker
   *   ctx.origin, ctx.tabUrl, ctx.slug, ctx.failure
   *
   * Each transport rejects a request that is absent from the reviewed list. A session
   * token stays in the page: a page function returns only the projected result.
   */

  var DEFAULT_MAX_BYTES = 4 * 1024 * 1024;
  // An MCP call waits 30 seconds for its result, so a read that takes too long has to fail before that.
  var DEFAULT_TIMEOUT_MS = 27000;
  var KIT_FILE = 'utils/capability-page-kit.js';
  var RULE_FIELDS = ['method', 'origin', 'path', 'credentials', 'redirect', 'query', 'graphql', 'purpose', 'via'];
  var CONTRACT_FIELDS = ['requests', 'matchesOrigin', 'exampleOrigin', 'exampleArgs', 'maxBytes', 'timeoutMs', 'execute'];

  function handlerFor(slug) {
    var catalog = global.FsbCapabilityCatalog;
    var entry = catalog && typeof catalog.getHandler === 'function' && catalog.getHandler(slug);
    return entry && entry.sideEffectClass === 'read' && entry.executionAvailable !== false && entry.boundRead ? entry : null;
  }

  function matchesOrigin(handler, origin) {
    var contract = handler.boundRead;
    return typeof contract.matchesOrigin === 'function' ? contract.matchesOrigin(origin) === true : origin === handler.origin;
  }

  function failure(reason, code) {
    return global.FsbPageKit.failure(reason, code);
  }

  function isNameList(value) {
    return Array.isArray(value) && value.length > 0 && value.every(function (name) { return typeof name === 'string' && !!name; });
  }

  function ruleProblem(rule) {
    if (!rule || typeof rule !== 'object' || Object.keys(rule).some(function (key) { return !RULE_FIELDS.includes(key); })) {
      return 'unknown request field';
    }
    if (rule.method !== 'GET' && rule.method !== 'POST') { return 'method must be GET or POST'; }
    if (rule.origin !== 'tab' && !/^https:\/\/(?:\*\.)?(?:[a-z0-9-]+\.)+[a-z]{2,}$/.test(rule.origin)) { return 'origin must be a https origin'; }
    if (typeof rule.path !== 'string' || !/^\/[^?#\s\\]*$/.test(rule.path) || rule.path === '/**'
        || /\*\*/.test(rule.path.replace(/\/\*\*$/, ''))) { return 'path must name a route'; }
    if (rule.credentials !== undefined && rule.credentials !== 'include' && rule.credentials !== 'omit') { return 'invalid credentials'; }
    if (rule.redirect !== undefined && rule.redirect !== 'follow') { return 'invalid redirect'; }
    if (rule.query !== undefined && (typeof rule.query !== 'object' || !Object.values(rule.query).every(isNameList))) { return 'invalid query'; }
    if (rule.graphql !== undefined && (rule.method !== 'POST' || !isNameList(rule.graphql))) { return 'invalid graphql operations'; }
    // A POST is a read only by review, so the reason travels with the route.
    if (rule.method === 'POST' && (typeof rule.purpose !== 'string' || rule.purpose.trim().length < 12)) { return 'a POST needs a purpose'; }
    if (rule.via !== undefined && (rule.via !== 'worker' || rule.method !== 'GET' || rule.credentials !== 'omit' || rule.origin === 'tab')) {
      return 'a worker request must be an anonymous GET';
    }
    return '';
  }

  // Used by the conformance check. An empty result means that the contract is complete.
  function contractProblems(handler) {
    var contract = handler && handler.boundRead;
    if (!contract || typeof contract !== 'object') { return ['the handler has no boundRead contract']; }
    var problems = [];
    if (handler.sideEffectClass !== 'read') { problems.push('only a read can be bound'); }
    if (Object.keys(contract).some(function (key) { return !CONTRACT_FIELDS.includes(key); })) { problems.push('unknown contract field'); }
    if (typeof contract.execute !== 'function') { problems.push('execute is missing'); }
    if (!Array.isArray(contract.requests)) { problems.push('requests must list every request'); }
    (contract.requests || []).forEach(function (rule, index) {
      var problem = ruleProblem(rule);
      if (problem) { problems.push('request ' + index + ': ' + problem); }
    });
    if (typeof contract.matchesOrigin === 'function') {
      var example = contract.exampleOrigin;
      if (typeof example !== 'string' || !contract.matchesOrigin(example)) { problems.push('exampleOrigin must match'); }
      if ([undefined, '', 'https://example.com', example + '.example.com', String(example).replace('https:', 'http:'),
        'https://example.com/' + example].some(function (origin) { return contract.matchesOrigin(origin); })) {
        problems.push('matchesOrigin accepts an unrelated origin');
      }
    } else if (contract.matchesOrigin !== undefined || contract.exampleOrigin !== undefined) {
      problems.push('exampleOrigin needs matchesOrigin');
    }
    return problems;
  }

  // Interpreter hook. Returns null when the recipe is not a bound read.
  function bindRecipe(recipe, args, tabOrigin) {
    var handler = handlerFor(recipe.id);
    if (!handler) { return null; }
    if (recipe.id !== recipe.pageRead.namespace + '.' + recipe.pageRead.action || recipe.origin !== handler.origin
        || recipe.endpoint !== '/' || JSON.stringify(recipe.params) !== JSON.stringify(handler.params)) {
      return failure('unreviewed-bound-read', 'RECIPE_SCHEMA_INVALID');
    }
    if (!matchesOrigin(handler, tabOrigin)) { return failure('bound-read-origin', 'RECIPE_ORIGIN_MISMATCH'); }
    return { success: true, pageRead: {
      origin: tabOrigin, namespace: recipe.pageRead.namespace, action: recipe.pageRead.action, args: args
    } };
  }

  async function selectedDocument(chromeApi, tabId, origin) {
    var tab = await chromeApi.tabs.get(tabId).catch(function () { return null; });
    try {
      var url = new URL(tab.url);
      return url.origin === origin && !url.username && !url.password ? url.href : '';
    } catch (_err) {
      return '';
    }
  }

  async function runInPage(chromeApi, tabId, origin, contract, func, input, options) {
    var world = options && options.world === 'MAIN' ? 'MAIN' : 'ISOLATED';
    var target = { tabId: tabId };
    var injected;
    try {
      injected = await chromeApi.scripting.executeScript({ target: target, world: 'ISOLATED', files: [KIT_FILE] });
      if (!injected || !injected[0] || injected[0].result !== origin) {
        return failure('selected-page-changed', 'RECIPE_ORIGIN_MISMATCH');
      }
      // Pinning the document stops a navigation from moving the read to another page.
      if (injected[0].documentId) { target = { tabId: tabId, documentIds: [injected[0].documentId] }; }
      var results = await chromeApi.scripting.executeScript({
        target: target, world: world, func: func,
        args: [Object.assign({}, input, { origin: origin, requests: contract.requests, maxBytes: contract.maxBytes || DEFAULT_MAX_BYTES })]
      });
      var result = results && results[0] && results[0].result;
      return result && typeof result === 'object' ? result : failure('page-read-no-result');
    } catch (_err) {
      return failure('page-read-execute-script-failed');
    }
  }

  async function fetchPublic(contract, url, options) {
    var rule = global.FsbPageKit.matchRequest(contract.requests, { method: 'GET', url: url }, null);
    if (!rule || rule.via !== 'worker') { return failure('unreviewed-request', 'RECIPE_SCHEMA_INVALID'); }
    var controller = new AbortController();
    var timer = setTimeout(function () { controller.abort(); }, 15000);
    var remaining = contract.maxBytes || DEFAULT_MAX_BYTES;
    try {
      var response = await fetch(url, { method: 'GET', credentials: 'omit', redirect: 'manual', referrerPolicy: 'no-referrer',
        signal: controller.signal, headers: { Accept: (options && options.accept) || 'application/json' } });
      if (response.type === 'opaqueredirect' || response.redirected || response.url !== url) {
        controller.abort();
        return failure('public-read-response-url');
      }
      if (!response.ok) {
        var retryAfter = response.headers.get('retry-after');
        controller.abort();
        return Object.assign({ success: false, status: response.status },
          retryAfter && retryAfter.length <= 128 ? { headers: { 'retry-after': retryAfter } } : {});
      }
      var text = '';
      if (response.body) {
        var reader = response.body.getReader();
        var decoder = new TextDecoder();
        for (var chunk = await reader.read(); !chunk.done; chunk = await reader.read()) {
          remaining -= chunk.value.byteLength;
          if (remaining < 0) {
            controller.abort();
            return failure('public-read-too-large', 'RECIPE_RESPONSE_TOO_LARGE');
          }
          text += decoder.decode(chunk.value, { stream: true });
        }
        text += decoder.decode();
      }
      return { success: true, status: response.status, url: response.url, text: text,
        contentType: response.headers.get('content-type') || '' };
    } catch (_err) {
      return controller.signal.aborted ? failure('public-read-timeout', 'RECIPE_TIMEOUT')
        : failure('public-read-failed', 'RECIPE_NETWORK_ERROR');
    } finally {
      clearTimeout(timer);
    }
  }

  async function execute(chromeApi, request, tabId, executeBoundSpec) {
    var slug = request.namespace + '.' + request.action;
    var handler = handlerFor(slug);
    if (!handler || Object.keys(request).some(function (key) { return !['origin', 'namespace', 'action', 'args'].includes(key); })) {
      return failure('unreviewed-bound-read', 'RECIPE_SCHEMA_INVALID');
    }
    var contract = handler.boundRead;
    var origin = request.origin;
    var tabUrl = await selectedDocument(chromeApi, tabId, origin);
    if (!tabUrl || !matchesOrigin(handler, origin)) { return failure('bound-read-origin', 'RECIPE_ORIGIN_MISMATCH'); }

    var ctx = {
      slug: slug, origin: origin, tabId: tabId, tabUrl: tabUrl, failure: failure,
      executeBoundSpec: function (spec) {
        var rule = spec && spec.origin === origin && global.FsbPageKit.matchRequest(contract.requests, spec, origin);
        return rule && rule.via !== 'worker' ? executeBoundSpec(spec, tabId)
          : Promise.resolve(failure('unreviewed-request', 'RECIPE_SCHEMA_INVALID'));
      },
      runInPage: function (func, input, options) {
        return runInPage(chromeApi, tabId, origin, contract, func, input, options);
      },
      fetchPublic: function (url, options) { return fetchPublic(contract, url, options); }
    };

    var timer;
    var deadline = new Promise(function (resolve) {
      timer = setTimeout(function () { resolve(failure('bound-read-timeout', 'RECIPE_TIMEOUT')); }, contract.timeoutMs || DEFAULT_TIMEOUT_MS);
    });
    var result;
    try {
      result = await Promise.race([contract.execute(request.args || {}, ctx), deadline]);
    } catch (_err) {
      result = failure('bound-read-failed');
    } finally {
      clearTimeout(timer);
    }
    if (!result || typeof result !== 'object') { return failure('bound-read-no-result'); }
    if (result.success !== true) { return result; }
    if (!(await selectedDocument(chromeApi, tabId, origin))) { return failure('selected-page-changed', 'RECIPE_ORIGIN_MISMATCH'); }
    var size = new TextEncoder().encode(JSON.stringify(result.data === undefined ? null : result.data)).byteLength;
    return size > (contract.maxBytes || DEFAULT_MAX_BYTES) ? failure('bound-read-result-too-large', 'RECIPE_RESPONSE_TOO_LARGE') : result;
  }

  var exportsObj = { handlerFor: handlerFor, contractProblems: contractProblems, bindRecipe: bindRecipe, execute: execute };

  global.FsbCapabilityBoundRead = exportsObj;

  if (typeof module !== 'undefined' && module.exports) {
    if (!global.FsbPageKit) { require('./capability-page-kit.js'); }
    module.exports = exportsObj;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
