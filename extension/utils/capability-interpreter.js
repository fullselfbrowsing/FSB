(function(global) {
  'use strict';

  /**
   * Phase 26 plan 02 (v0.9.99 Native Capability Catalog) -- capability-interpreter.js
   *
   * The Wall-1 / Wall-2 seam: the fixed, dynamic-code-free interpreter that turns
   * a validated recipe + invoke args into a bound, ready-to-execute request spec
   * { url, method, headers, body, authStrategy, csrfSource?, origin, extract } --
   * and STOPS there. Phase 26's hard boundary is that the interpreter VALIDATES +
   * BINDS and emits the spec; it performs NO network call. The authenticated
   * MAIN-world request, the live CSRF scrape, the origin-pin enforcement, and the
   * read-only extract RUN are Phase 27. This file is the config-driven binder, not
   * a command runner: a recipe selects a bundled auth handler by enum id and never
   * carries handler logic.
   *
   * Module shell: the dual-export IIFE mirror of extension/utils/value-extractor.js
   * (the PURE, browser-API-free variant). Like value-extractor.js this module
   * OMITS any lazy browser-API resolver -- it touches no browser API and reaches
   * the vendored globals only through typeof-guarded accessors, so it loads
   * cleanly under the Node test harness where the cfworker IIFE is pre-loaded
   * via vm. The service worker reads the global FsbCapabilityInterpreter after
   * importScripts.
   *
   * Locked decisions implemented here (26-CONTEXT.md):
   *   - D-04 endpoint templating is a hand-rolled {var} replacer; url-template is
   *          OUT. Every substituted param is encodeURIComponent-escaped and an
   *          unfilled/unknown placeholder is rejected (no template injection).
   *   - D-11 the interpreter validates + binds -> bound request spec and performs
   *          NO network call (the no-network proof lives in the Task 3 suite).
   *   - D-13 validation is dynamic-code-free -- @cfworker/json-schema only; this
   *          file contains ZERO run-string-as-code / function-from-string /
   *          dynamic module loader constructs. It is on the Plan 03 CI-guard
   *          recipe-path allowlist, which scans even comments, so the literal
   *          forbidden patterns are kept out of this source.
   *   - D-14 recipe.extract (a read-only JMESPath string) is carried in the spec
   *          for Phase 27 to execute; it is defined + schema-validated here and
   *          NOT run against any live response.
   *   - D-15 typed-error RETURN shape { success:false, code:'RECIPE_*', ... };
   *          BOTH `code` and `errorCode` are set. The public API never throws.
   *
   * Reuse contract: validateRecipe + RECIPE_SCHEMA come from
   * extension/utils/capability-recipe-schema.js (Plan 01); bindAuthStrategy +
   * AUTH_HANDLERS come from extension/utils/capability-auth-strategies.js (Task 1).
   * Neither is re-implemented here.
   *
   * NO EMOJIS, ASCII-only source.
   */

  // Page reads whose reviewed actions are listed in this file or in the selected-page
  // reader. Every other page read needs a boundRead contract on its handler.
  var SELECTED_PAGE_NAMESPACES = [
    'airbnb', 'airtable', 'aws', 'azure', 'bitbucket', 'clickhouse', 'cockroachdb', 'dockerhub', 'ebay', 'facebook', 'figma', 'fiverr',
    'ganalytics', 'gcal', 'gcloud', 'gemini', 'glama', 'gmaps', 'homedepot', 'minimax', 'netlify', 'snowflake', 'stackoverflow',
    'steam', 'supabase', 'telegram', 'temporal', 'terraform', 'twitch', 'whatsapp'
  ];

  // ---- typeof-guarded accessors for the sibling modules + vendored globals --
  //
  // Each returns null when its global is absent so the module loads (and degrades
  // to a typed RECIPE_SCHEMA_INVALID) where a dependency was not pre-loaded.

  function getFSBRecipeSchema() {
    return (typeof FsbCapabilityRecipeSchema !== 'undefined' && FsbCapabilityRecipeSchema)
      ? FsbCapabilityRecipeSchema : null;
  }

  function getFSBAuthStrategies() {
    return (typeof FsbCapabilityAuthStrategies !== 'undefined' && FsbCapabilityAuthStrategies)
      ? FsbCapabilityAuthStrategies : null;
  }

  // The recipe-integrity verifier (Phase 30, SIGN-01/02; capability-signature.js).
  // typeof-guarded so this module loads where the signature module is absent. The
  // signature-verify hook (interpretRecipe step 1b) calls it ONLY for non-bundled
  // provenance; when it is absent on a non-bundled recipe the hook FAILS CLOSED
  // with RECIPE_SIGNATURE_INVALID (a non-bundled recipe must never bind without a
  // verifier). The bundled/no-meta default path never reaches this accessor.
  function getFSBCapabilitySignature() {
    return (typeof FsbCapabilitySignature !== 'undefined' && FsbCapabilitySignature)
      ? FsbCapabilitySignature : null;
  }

  // The validator constructor (cfworker IIFE global). Used to validate invoke
  // args against the recipe's params sub-schema. shortCircuit:false -> all errors.
  function getFSBRecipeValidator(schema, draft) {
    if (typeof CfworkerJsonSchema === 'undefined' || !CfworkerJsonSchema || !CfworkerJsonSchema.Validator) {
      return null;
    }
    return new CfworkerJsonSchema.Validator(schema, draft || '2020-12', false /* emit all errors */);
  }

  // The read-only path query lib (lowercase global). Carried for Phase 27; NOT
  // invoked here -- the extract string is placed in the spec unevaluated (D-14).
  function getFSBJmespath() {
    return (typeof jmespath !== 'undefined' && jmespath) ? jmespath : null;
  }

  // ---- Typed error helper (mcp-tool-dispatcher.js:190-198 pattern) --------
  //
  // RETURN (never throw). Set BOTH `code` and `errorCode` so errors.ts
  // resolveErrorKey surfaces the RECIPE_* code verbatim from either field.

  function createRecipeError(code, extra) {
    var out = { success: false, code: code, errorCode: code, error: code };
    if (extra) {
      for (var k in extra) {
        if (Object.prototype.hasOwnProperty.call(extra, k)) { out[k] = extra[k]; }
      }
    }
    return out;
  }

  // ---- $ref / $dynamicRef pre-scan for the untrusted params sub-schema -----
  //
  // recipe.params is an intentionally-open JSON-Schema sub-document (D-06). A
  // recipe must NOT be able to pull a remote schema or reach an out-of-document
  // pointer: an unresolvable $ref makes the cfworker Validator constructor throw
  // (handled by the HI-01 try/catch), and a $dynamicRef is silently lenient. As
  // defense-in-depth (HI-01, the "encouraged" half) we reject ANY $ref/$dynamicRef
  // anywhere in the params sub-schema up front, so a recipe can only ever describe
  // a self-contained shape. Walks own enumerable keys with a hasOwnProperty guard;
  // arrays and nested objects are recursed.

  function paramsHasRemoteRef(node) {
    if (!node || typeof node !== 'object') { return false; }
    if (Array.isArray(node)) {
      for (var i = 0; i < node.length; i++) {
        if (paramsHasRemoteRef(node[i])) { return true; }
      }
      return false;
    }
    for (var key in node) {
      if (!Object.prototype.hasOwnProperty.call(node, key)) { continue; }
      if (key === '$ref' || key === '$dynamicRef') { return true; }
      if (paramsHasRemoteRef(node[key])) { return true; }
    }
    return false;
  }

  // ---- Hand-rolled {var} endpoint templater (D-04) ------------------------
  //
  // Substitute ONLY validated params; reject leftover/unknown placeholders. Each
  // substituted param is encodeURIComponent-escaped (no template injection into
  // the URL -- ASVS V5.2). The internal replacer throws a typed marker on a
  // missing param; the wrapper catches it and converts to a typed RETURN so the
  // public API never throws. Origin-pin (request origin == recipe.origin) is now
  // ENFORCED in interpretRecipe step 5c (FETCH-03) against the EFFECTIVE
  // post-query-fold URL; templateEndpoint here only builds the templated path.

  function templateEndpoint(template, params) {
    var safeParams = (params && typeof params === 'object') ? params : {};
    try {
      var url = String(template).replace(/\{([a-zA-Z0-9_]+)\}/g, function(_m, name) {
        if (!Object.prototype.hasOwnProperty.call(safeParams, name)) {
          throw { __recipeTemplateError: true, name: name };
        }
        return encodeURIComponent(String(safeParams[name]));
      });
      return { success: true, url: url };
    } catch (e) {
      if (e && e.__recipeTemplateError) {
        return createRecipeError('RECIPE_SCHEMA_INVALID', {
          reason: 'unfilled-placeholder', field: e.name
        });
      }
      // Any other throw (e.g. template not a string) is also a schema problem.
      return createRecipeError('RECIPE_SCHEMA_INVALID', { reason: 'endpoint-template' });
    }
  }

  // ---- Static request placement map (D-06) -------------------------------
  //
  // recipe.request is a STATIC param->placement map: { query?, header?, body? }.
  // Each placement object's string values may contain {var} tokens filled from
  // the validated args (encodeURIComponent for query values; raw for header/body
  // since those are not URL-encoded). Non-string values pass through unchanged.
  // No arbitrary header/body is constructed from server strings beyond this
  // static, recipe-authored map. Returns { success, query, headers, body } or a
  // typed error when a placement value references an unfilled {var}.

  function fillPlacementValue(value, params, encode) {
    if (typeof value !== 'string') {
      return { ok: true, value: value };
    }
    var missing = null;
    var filled = value.replace(/\{([a-zA-Z0-9_]+)\}/g, function(_m, name) {
      if (!Object.prototype.hasOwnProperty.call(params, name)) {
        missing = name;
        return '';
      }
      var raw = String(params[name]);
      return encode ? encodeURIComponent(raw) : raw;
    });
    if (missing) {
      return { ok: false, field: missing };
    }
    return { ok: true, value: filled };
  }

  function fillPlacementMap(map, params, encode) {
    // NI-01: build the output on a NULL prototype so prototype-shaped keys
    // (__proto__ / constructor / prototype) round-trip as plain own data instead
    // of silently vanishing. With a normal {} object, out['__proto__'] = x sets
    // the prototype rather than an own key, dropping the field from the result.
    // (A recipe with such a placement key does not pollute Object.prototype --
    // the value is a string -- but the silent data-drop confuses debugging.)
    var out = Object.create(null);
    if (!map || typeof map !== 'object') {
      return { ok: true, value: out };
    }
    for (var key in map) {
      if (Object.prototype.hasOwnProperty.call(map, key)) {
        var r = fillPlacementValue(map[key], params, encode);
        if (!r.ok) { return { ok: false, field: r.field }; }
        out[key] = r.value;
      }
    }
    return { ok: true, value: out };
  }

  function buildRequest(request, params) {
    var safeParams = (params && typeof params === 'object') ? params : {};
    var req = (request && typeof request === 'object') ? request : {};
    // query values are URL-encoded; header/body values are passed through raw.
    var q = fillPlacementMap(req.query, safeParams, true);
    if (!q.ok) { return createRecipeError('RECIPE_SCHEMA_INVALID', { reason: 'request.query placeholder', field: q.field }); }
    var h = fillPlacementMap(req.header, safeParams, false);
    if (!h.ok) { return createRecipeError('RECIPE_SCHEMA_INVALID', { reason: 'request.header placeholder', field: h.field }); }
    var b = fillPlacementMap(req.body, safeParams, false);
    if (!b.ok) { return createRecipeError('RECIPE_SCHEMA_INVALID', { reason: 'request.body placeholder', field: b.field }); }
    return { success: true, query: q.value, headers: h.value, body: b.value };
  }

  var V3_PARAM = /^\{\{(!)?([A-Za-z_][A-Za-z0-9_]{0,63})(\?)?\}\}$/;
  var V3_MAX_REQUEST_BYTES = 65536;
  var V3_MAX_CURSOR_LENGTH = 2048;

  function owns(value, key) {
    return Object.prototype.hasOwnProperty.call(value, key);
  }

  // The same bounded walk copies argument data and binds authored templates.
  // Parameter values are copied without interpreting their contents as templates.
  function bindV3Json(value, budget, bindings, depth) {
    budget.nodes -= 1;
    if (budget.nodes < 0 || depth > 12) {
      throw new Error('request-data-size');
    }
    if (typeof value === 'string') {
      if (bindings) {
        var match = V3_PARAM.exec(value);
        if (match) {
          var negate = !!match[1];
          var name = match[2];
          var optional = !!match[3];
          if (!owns(bindings.properties, name)) { throw new Error('undeclared-param'); }
          if (negate && (!bindings.graphql || bindings.properties[name].type !== 'boolean' || optional)) {
            throw new Error('invalid-negated-param');
          }
          if (optional) { bindings.optional.add(name); }
          if (owns(bindings.args, name)) {
            if (negate) { return !bindings.args[name]; }
            return bindV3Json(bindings.args[name], budget, null, depth);
          }
          if (optional) { return undefined; }
          throw new Error('missing-param');
        }
        if (value.indexOf('{{') !== -1) {
          throw new Error('invalid-param-template');
        }
      }
      budget.characters -= value.length;
      if (budget.characters < 0) { throw new Error('request-data-size'); }
      return value;
    }
    if (value === null || typeof value === 'boolean' || Number.isFinite(value)) {
      return value;
    }
    if (!value || typeof value !== 'object') { throw new Error('invalid-json-value'); }
    var array = Array.isArray(value);
    if (!array && Object.getPrototypeOf(value) !== Object.prototype && Object.getPrototypeOf(value) !== null) {
      throw new Error('invalid-json-value');
    }
    var keys = Object.keys(value);
    if (keys.length > 128 || (array && keys.length !== value.length)) {
      throw new Error('request-data-size');
    }
    var output = array ? [] : Object.create(null);
    for (var key of keys) {
      budget.characters -= key.length;
      if (budget.characters < 0) { throw new Error('request-data-size'); }
      var entry = bindV3Json(value[key], budget, bindings, depth + 1);
      if (entry === undefined) { continue; }
      if (array) { output.push(entry); }
      else { output[key] = entry; }
    }
    return output;
  }

  function v3Budget() {
    return { nodes: 2048, characters: V3_MAX_REQUEST_BYTES };
  }

  function prepareV3Args(args, recipe) {
    if (!args || typeof args !== 'object' || Array.isArray(args)) {
      throw new Error('invalid-param-object');
    }
    var budget = v3Budget();
    var result = bindV3Json(args, budget, null, 0);
    var params = recipe.params;
    var properties = params ? params.properties : {};
    for (var name of recipe.emptyAsMissing || []) {
      if (!owns(properties, name) || !['string', 'array'].includes(properties[name].type) || (params.required || []).includes(name)) {
        throw new Error('invalid-empty-argument-param');
      }
      var argument = result[name];
      if (properties[name].type === 'string' && argument === ''
          || properties[name].type === 'array' && Array.isArray(argument) && argument.length === 0) {
        delete result[name];
      }
    }
    for (var key of Object.keys(properties)) {
      var field = properties[key];
      if (!owns(result, key) && field && owns(field, 'default')) {
        result[key] = bindV3Json(field.default, budget, null, 0);
      }
    }
    for (var arg of Object.keys(result)) {
      if (!owns(properties, arg)) { throw new Error('undeclared-param'); }
    }
    return result;
  }

  function atlassianTenantOrigin(origin) {
    return typeof origin === 'string' &&
      /^https:\/\/[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.atlassian\.net$/.test(origin);
  }

  function familyTenantOrigin(origin, family) {
    if (typeof origin !== 'string') { return false; }
    try {
      var url = new URL(origin);
      return url.origin === origin && url.protocol === 'https:' &&
        (url.hostname === family || url.hostname.endsWith('.' + family));
    } catch (err) { return false; }
  }

  function bindAirbnbPersistedRead(recipe, args, authMod, opts) {
    var origin = 'https://www.airbnb.com';
    if (opts.tabOrigin !== origin) {
      return createRecipeError('RECIPE_ORIGIN_MISMATCH', { reason: 'airbnb-origin' });
    }
    var handlers = global.FsbHandlerAirbnb;
    var handler = handlers && owns(handlers, recipe.id) && handlers[recipe.id];
    var contract = handler && handler.persistedRead;
    if (!contract || recipe.origin !== origin || handler.origin !== origin || handler.sideEffectClass !== 'read'
        || recipe.endpoint !== contract.endpoint || recipe.method !== 'GET' || recipe.authStrategy !== 'same-origin-cookie'
        || Object.keys(recipe.request).length || recipe.tenantFamily || recipe.sessionContext || recipe.dashboardRead
        || recipe.emptyAsMissing || recipe.pagination || recipe.extract || recipe.responseShape || recipe.expectedShape
        || JSON.stringify(recipe.params) !== JSON.stringify(handler.params)) {
      throw new Error('invalid-airbnb-persisted-read');
    }
    var spec = contract.bind(args);
    if (spec.url.length > 16384) { throw new Error('request-url-size'); }
    spec.schemaVersion = 3;
    spec.reviewedDecoder = { kind: 'airbnb-persisted', id: recipe.id, args: args };
    if (recipe.maxBytes !== undefined) { spec.maxBytes = recipe.maxBytes; }
    if (recipe.timeoutMs !== undefined) { spec.timeoutMs = recipe.timeoutMs; }
    return { success: true, spec: authMod.bindAuthStrategy(recipe.authStrategy, spec, recipe) };
  }

  function bindPinterestResource(recipe, args, authMod, opts, bindings, request) {
    var origin = 'https://www.pinterest.com';
    var handlers = global.FsbHandlerPinterest;
    var handler = handlers && owns(handlers, recipe.id) && handlers[recipe.id];
    var contract = handler && handler.responseContract;
    var resource = request.pinterestResource;
    if (!contract || handler.sideEffectClass !== 'read' || contract.endpoint !== recipe.endpoint
        || recipe.origin !== origin || opts.tabOrigin !== origin || recipe.tenantFamily || recipe.sessionContext
        || recipe.dashboardRead || recipe.method !== 'GET' || recipe.authStrategy !== 'same-origin-cookie'
        || !resource || Object.keys(request).length !== 1) {
      throw new Error('invalid-pinterest-resource-request');
    }

    var sourcePath = '/';
    switch (resource.source) {
      case 'board':
        sourcePath = args.board_url || '/';
        break;
      case 'pin':
        sourcePath = '/pin/' + args.pin_id + '/';
        break;
      case 'user':
        sourcePath = '/' + args.username + '/';
        break;
      case 'created':
        sourcePath = '/' + args.username + '/_created/';
        break;
      case 'followers':
      case 'following':
        sourcePath = '/' + args.username + '/' + resource.source + '/';
        break;
      case 'search-boards':
      case 'search-pins':
        sourcePath = '/search/' + resource.source.slice(7) + '/?q=' + encodeURIComponent(args.query);
        break;
    }
    var sourceUrl = new URL(sourcePath, origin);
    if (sourceUrl.origin !== origin || sourceUrl.username || sourceUrl.password || /[\x00-\x1f\x7f]/.test(sourcePath)) {
      throw new Error('invalid-pinterest-source');
    }
    var options = bindV3Json(resource.options, v3Budget(), bindings, 0);
    if (resource.bookmark && args.bookmark) { options.bookmarks = [args.bookmark]; }
    var url = origin + recipe.endpoint + '?source_url=' + encodeURIComponent(sourcePath)
      + '&data=' + encodeURIComponent(JSON.stringify({ options: options, context: {} }));
    if (url.length > 16384) { throw new Error('request-url-size'); }
    var spec = {
      schemaVersion: 3, url: url, origin: origin, method: 'GET', authStrategy: 'same-origin-cookie',
      headers: {
        'Accept': 'application/json, text/javascript, */*, q=0.01',
        'X-Requested-With': 'XMLHttpRequest',
        'X-Pinterest-AppState': 'active',
        'X-Pinterest-PWS-Handler': 'www/index.js',
        'X-Pinterest-Source-Url': sourcePath,
        'X-APP-VERSION': ''
      },
      body: null,
      csrfSource: { from: 'cookie', selector: 'csrftoken', header: 'X-CSRFToken' },
      pinterestRead: true,
      pinterestDecoder: recipe.id
    };
    return { success: true, spec: authMod.bindAuthStrategy(recipe.authStrategy, spec, recipe) };
  }

  function storefrontReadHandler(id, origin) {
    if (typeof id !== 'string') { return null; }
    var candidates = origin === 'https://www.ebay.com' && id.startsWith('ebay.') ? global.FsbHandlerEbay
      : origin === 'https://www.fiverr.com' && id.startsWith('fiverr.') ? global.FsbHandlerFiverr
      : origin === 'https://www.instacart.com' && id.startsWith('instacart.') ? global.FsbHandlerInstacart
      : origin === 'https://www.amazon.com' && ['amazon.get_product', 'amazon.list_orders', 'amazon.search_products'].includes(id) ? global.FsbHandlerAmazon
      : origin === 'https://www.walmart.com' && id === 'walmart.search_products' ? global.FsbHandlerWalmart : null;
    var handler = candidates && owns(candidates, id) && candidates[id];
    return handler && handler.sideEffectClass === 'read' && handler.origin === origin
      ? handler : null;
  }

  function matchStorefrontFields(left, right) {
    return left && right && Object.keys(left).length === Object.keys(right).length
      && Object.keys(right).every(function (name) { return owns(left, name) && left[name] === right[name]; });
  }

  function storefrontBoundRequest(contract, origin, args) {
    var spec = contract.bind(args);
    if (!spec) { return null; }
    var url = new URL(spec.url);
    var endpoint = contract.endpoint;
    var slot = /^(.*\/)\{\{([a-zA-Z_][a-zA-Z_0-9]*)\}\}$/.exec(endpoint);
    if (slot) {
      // Only reviewed path prefixes may accept a caller-controlled segment.
      var segment = url.pathname.slice(slot[1].length);
      var ebaySeller = origin === 'https://www.ebay.com' && slot[1] === '/usr/' && slot[2] === 'seller_id'
        && /^[a-zA-Z0-9._-]{1,128}$/.test(segment) && segment !== '.' && segment !== '..';
      var amazonProduct = origin === 'https://www.amazon.com' && slot[1] === '/dp/' && slot[2] === 'product_id'
        && /^[A-Z0-9]{8,16}$/.test(segment);
      if (!url.pathname.startsWith(slot[1]) || (!ebaySeller && !amazonProduct)) { return null; }
    } else if (url.pathname !== endpoint) {
      return null;
    }
    if (origin === 'https://www.instacart.com' && (url.pathname !== '/graphql'
        || url.searchParams.get('operationName') !== contract.query.operationName
        || url.searchParams.get('extensions') !== contract.query.extensions
        || !url.searchParams.has('variables'))) { return null; }
    if (spec.url.length > 16384 || url.origin !== origin || url.username || url.password || url.hash
        || spec.origin !== origin || spec.method !== 'GET' || spec.authStrategy !== 'same-origin-cookie'
        || spec.body != null || spec.followRedirects || spec.authSource || spec._authNeed || spec.csrfSource
        || Object.keys(spec.query || {}).length || !matchStorefrontFields(spec.headers, contract.headers)
        || Array.from(url.searchParams.keys()).some(function (key) {
          return !owns(contract.query, key) || url.searchParams.getAll(key).length !== 1;
        })) { return null; }
    return spec;
  }

  function bindStorefrontGet(recipe, args, authMod, opts, request) {
    var handler = storefrontReadHandler(recipe.id, recipe.origin);
    var contract = handler && handler.storefrontRead;
    if (!contract || opts.tabOrigin !== recipe.origin || recipe.tenantFamily || recipe.sessionContext
        || recipe.dashboardRead || recipe.method !== 'GET'
        || JSON.stringify(recipe.emptyAsMissing) !== JSON.stringify(contract.emptyAsMissing)
        || recipe.authStrategy !== 'same-origin-cookie' || recipe.endpoint !== contract.endpoint
        || JSON.stringify(recipe.params) !== JSON.stringify(handler.params) || recipe.maxBytes !== contract.maxBytes || recipe.timeoutMs !== undefined
        || Object.keys(request).length !== 2 || !matchStorefrontFields(request.header, contract.headers)
        || !matchStorefrontFields(request.query, contract.query)) {
      throw new Error('invalid-storefront-read-contract');
    }
    var bound = storefrontBoundRequest(contract, recipe.origin, args);
    if (!bound) { throw new Error('invalid-storefront-read-arguments'); }
    var spec = {
      schemaVersion: 3, url: bound.url, origin: recipe.origin, method: 'GET',
      authStrategy: recipe.authStrategy, headers: bound.headers, body: null,
      maxBytes: contract.maxBytes,
      reviewedDecoder: { kind: 'storefront-get', id: recipe.id, args: args }
    };
    return { success: true, spec: authMod.bindAuthStrategy(recipe.authStrategy, spec, recipe) };
  }

  function reviewedDocumentHandler(id) {
    var app = typeof id === 'string' ? id.split('.')[0] : '';
    var handlers = app === 'booking' ? global.FsbHandlerBooking
        : app === 'gmaps' ? global.FsbHandlerGmaps
        : id === 'gitlab.get_job_log' ? global.FsbHandlerGitlab : null;
    var handler = handlers && owns(handlers, id) && handlers[id];
    return handler && handler.sideEffectClass === 'read' && handler.documentRead ? handler : null;
  }

  function reviewedDocumentUrl(handler, args) {
    var contract = handler.documentRead;
    var validator = getFSBRecipeValidator(handler.params, '2020-12');
    if (!validator || !validator.validate(args).valid) { throw new Error('invalid-reviewed-document-arguments'); }
    var requestUrl = contract.bind(args);
    if (typeof requestUrl !== 'string' || requestUrl.length > 16384) {
      throw new Error('invalid-reviewed-document-url');
    }
    var url = new URL(requestUrl);
    var keys = Array.from(url.searchParams.keys());
    var match = contract.pathPattern ? contract.pathPattern.test(url.pathname) : url.pathname === contract.endpoint;
    if (!match || url.origin !== handler.origin || url.username || url.password || url.hash
        || requestUrl.slice(handler.origin.length).split('?')[0] !== url.pathname
        || new Set(keys).size !== keys.length || keys.some(function(key) { return !contract.queryKeys.includes(key); })) {
      throw new Error('invalid-reviewed-document-url');
    }
    return requestUrl;
  }

  function bindReviewedDocument(recipe, args, authMod, opts, request) {
    var handler = reviewedDocumentHandler(recipe.id);
    var contract = handler && handler.documentRead;
    if (!contract || recipe.origin !== handler.origin || opts.tabOrigin !== handler.origin
        || ['tenantFamily', 'sessionContext', 'dashboardRead', 'pageRead', 'extract', 'responseShape', 'expectedShape',
          'pagination', 'maxBytes', 'timeoutMs', 'emptyAsMissing'].some(function(key) { return owns(recipe, key); })
        || recipe.method !== 'GET' || recipe.authStrategy !== 'same-origin-cookie' || recipe.endpoint !== contract.endpoint
        || JSON.stringify(recipe.params) !== JSON.stringify(handler.params)
        || Object.keys(request).length !== 1 || Object.keys(request.header || {}).length !== 1
        || request.header.Accept !== contract.accept) {
      throw new Error('invalid-reviewed-document-contract');
    }
    var spec = {
      schemaVersion: 3,
      url: reviewedDocumentUrl(handler, args),
      origin: handler.origin,
      method: 'GET',
      authStrategy: 'same-origin-cookie',
      headers: { Accept: contract.accept },
      body: null,
      reviewedDocument: { id: recipe.id, args: args }
    };
    return { success: true, spec: authMod.bindAuthStrategy(recipe.authStrategy, spec, recipe) };
  }

  function validateStorefrontGetSpec(spec) {
    var decoder = spec.reviewedDecoder;
    var handler = storefrontReadHandler(decoder.id, spec.origin);
    var contract = handler && handler.storefrontRead;
    try {
      var bound = contract && storefrontBoundRequest(contract, spec.origin, decoder.args);
      if (bound && spec.schemaVersion === 3 && spec.method === 'GET' && spec.url === bound.url
          && spec.authStrategy === bound.authStrategy && spec.credentials === 'include'
          && spec.maxBytes === contract.maxBytes && spec.body == null && !spec.followRedirects
          && Object.keys(spec).every(function (name) {
            return ['schemaVersion', 'url', 'origin', 'method', 'authStrategy', 'headers', 'body', 'maxBytes',
              'reviewedDecoder', 'credentials'].includes(name);
          })
          && matchStorefrontFields(spec.headers, bound.headers)) { return contract; }
    } catch (_err) {
      return null;
    }
    return null;
  }

  function confluenceEndpoint(recipe, args, request) {
    if (recipe.origin !== 'https://example.atlassian.net' || recipe.tenantFamily !== 'atlassian.net'
        || recipe.method !== 'GET' || recipe.authStrategy !== 'same-origin-cookie'
        || Object.keys(request).some(function(key) { return !['confluenceRoute', 'query', 'header'].includes(key); })) {
      throw new Error('invalid-confluence-route');
    }
    var endpoint = recipe.endpoint;
    switch (recipe.id) {
      case 'confluence.get_page':
        if (endpoint === '/wiki/api/v2/pages/{{page_id}}') { return endpoint; }
        break;
      case 'confluence.get_user_profile':
        if (endpoint === '/wiki/rest/api/user/current') {
          return args.account_id ? '/wiki/rest/api/user' : endpoint;
        }
        break;
      case 'confluence.list_comment_replies':
        if (endpoint === '/wiki/api/v2/footer-comments/{{comment_id}}/children') {
          return args.comment_type === 'inline' ? '/wiki/api/v2/inline-comments/{{comment_id}}/children' : endpoint;
        }
        break;
      case 'confluence.list_pages':
        if (endpoint === '/wiki/api/v2/pages') {
          return args.space_id ? '/wiki/api/v2/spaces/{{space_id}}/pages' : endpoint;
        }
        break;
    }
    throw new Error('invalid-confluence-route');
  }

  function bindReviewedJsonRead(recipe, args, authMod, opts) {
    var kind = recipe.responseDecoder;
    var airtable = kind === 'airtable-json';
    var origin = airtable ? 'https://airtable.com' : 'https://www.reddit.com';
    if (opts.tabOrigin !== origin) { return createRecipeError('RECIPE_ORIGIN_MISMATCH'); }
    var handlers = airtable ? global.FsbHandlerAirtable : global.FsbHandlerReddit;
    var handler = handlers && owns(handlers, recipe.id) && handlers[recipe.id];
    var contract = handler && handler.responseContract;
    var request = recipe.request || {};
    var headers = request.header || {};
    if (!contract || contract.kind !== kind || handler.sideEffectClass !== 'read'
        || recipe.endpoint !== contract.endpoint || recipe.origin !== origin
        || recipe.method !== 'GET' || recipe.authStrategy !== 'same-origin-cookie'
        || recipe.tenantFamily || recipe.sessionContext || recipe.dashboardRead || recipe.pageRead
        || Object.keys(request).length !== 1 || Object.keys(headers).length !== 1 || headers.Accept !== 'application/json') {
      throw new Error('invalid-reviewed-json-read');
    }
    var bound = contract.bind(args);
    if (bound.url.length > 16384) { throw new Error('request-url-size'); }
    var spec = {
      schemaVersion: 3,
      url: bound.url,
      method: 'GET',
      origin: origin,
      authStrategy: 'same-origin-cookie',
      headers: bound.headers,
      body: null,
      reviewedDecoder: { kind: kind, id: recipe.id, args: args }
    };
    if (recipe.maxBytes !== undefined) { spec.maxBytes = recipe.maxBytes; }
    if (recipe.timeoutMs !== undefined) { spec.timeoutMs = recipe.timeoutMs; }
    return { success: true, spec: authMod.bindAuthStrategy(recipe.authStrategy, spec, recipe) };
  }

  function bindV3Request(recipe, args, authMod, opts) {
    var origin = recipe.origin;
    if (recipe.tenantFamily === 'atlassian.net') {
      if (!atlassianTenantOrigin(origin) || !atlassianTenantOrigin(opts.tabOrigin)) {
        return createRecipeError('RECIPE_ORIGIN_MISMATCH', { reason: 'tenant-origin' });
      }
      origin = opts.tabOrigin;
    } else if (recipe.tenantFamily === 'retool.com') {
      if (origin !== 'https://retool.com' || typeof opts.tabOrigin !== 'string'
          || !/^https:\/\/(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)?retool\.com$/.test(opts.tabOrigin)) {
        return createRecipeError('RECIPE_ORIGIN_MISMATCH', { reason: 'tenant-origin' });
      }
      origin = opts.tabOrigin;
    } else if (recipe.tenantFamily) {
      if (origin !== 'https://' + recipe.tenantFamily || !familyTenantOrigin(opts.tabOrigin, recipe.tenantFamily)) {
        return createRecipeError('RECIPE_ORIGIN_MISMATCH', { reason: 'tenant-origin' });
      }
      origin = opts.tabOrigin;
    }

    try {
      var properties = recipe.params ? recipe.params.properties : {};
      var bindings = { properties: properties, args: args, optional: new Set() };
      var request = recipe.request || {};
      var targetOrigin = origin;
      if (recipe.responseDecoder === 'airbnb-persisted') {
        return bindAirbnbPersistedRead(recipe, args, authMod, opts);
      }
      if (recipe.responseDecoder === 'pinterest-resource') {
        return bindPinterestResource(recipe, args, authMod, opts, bindings, request);
      }
      if (recipe.sessionContext === 'medium-viewer' || recipe.responseDecoder === 'medium-viewer') {
        var mediumReads = global.FsbHandlerMedium;
        var mediumHandler = mediumReads && owns(mediumReads, recipe.id) && mediumReads[recipe.id];
        var viewerRead = mediumHandler && mediumHandler.viewerRead;
        if (!viewerRead || mediumHandler.sideEffectClass !== 'read' || !viewerRead.matches(recipe)) {
          throw new Error('invalid-medium-viewer-recipe');
        }
        if (opts.tabOrigin !== origin) {
          return createRecipeError('RECIPE_ORIGIN_MISMATCH', { reason: 'medium-viewer-tab' });
        }
        if (opts.sessionContextId === undefined) { return { success: true, sessionLookup: 'medium-viewer' }; }
        var mediumSpec = viewerRead.bind(args, opts.sessionContextId);
        mediumSpec.schemaVersion = 3;
        mediumSpec.reviewedDecoder = { kind: 'medium-viewer', id: recipe.id, args: args, viewerId: opts.sessionContextId };
        return { success: true, spec: authMod.bindAuthStrategy(recipe.authStrategy, mediumSpec, recipe) };
      }
      if (recipe.responseDecoder === 'reviewed-document' && reviewedDocumentHandler(recipe.id)) {
        return bindReviewedDocument(recipe, args, authMod, opts, request);
      }
      if (request.pinterestResource) { throw new Error('missing-pinterest-response-decoder'); }
      if (recipe.responseDecoder === 'bitbucket-code-search') {
        var bitbucket = global.FsbHandlerBitbucket && global.FsbHandlerBitbucket['bitbucket.search_code'];
        var codeSearch = bitbucket && bitbucket.responseContract;
        if (!codeSearch || !codeSearch.matches(recipe) || opts.tabOrigin !== origin) {
          throw new Error('invalid-bitbucket-code-search-contract');
        }
        var codeSearchSpec = codeSearch.bind(args);
        if (!codeSearchSpec || codeSearchSpec.url.length > 16384
            || new TextEncoder().encode(codeSearchSpec.body).length > V3_MAX_REQUEST_BYTES) {
          throw new Error('invalid-bitbucket-search-args');
        }
        codeSearchSpec.schemaVersion = 3;
        codeSearchSpec.extract = null;
        codeSearchSpec.bitbucketCodeSearch = true;
        codeSearchSpec.reviewedDecoder = { kind: codeSearch.kind, id: recipe.id };
        if (recipe.maxBytes !== undefined) { codeSearchSpec.maxBytes = recipe.maxBytes; }
        if (recipe.timeoutMs !== undefined) { codeSearchSpec.timeoutMs = recipe.timeoutMs; }
        return { success: true, spec: authMod.bindAuthStrategy(recipe.authStrategy, codeSearchSpec, recipe) };
      }
      if (recipe.responseDecoder === 'storefront-get') {
        return bindStorefrontGet(recipe, args, authMod, opts, request);
      }
      if (owns(request.header || {}, 'x-client-identifier')) { throw new Error('unreviewed-instacart-client-header'); }
      if (recipe.responseDecoder === 'dominos-graphql') {
        var dominosHandlers = global.FsbHandlerDominos;
        var dominos = dominosHandlers && owns(dominosHandlers, recipe.id) && dominosHandlers[recipe.id];
        var contract = dominos && dominos.queryContract;
        if (!contract || !contract.matches(recipe) || opts.tabOrigin !== recipe.origin) {
          throw new Error('invalid-dominos-read-contract');
        }
        var dominosSpec = contract.bind(args);
        if (new TextEncoder().encode(dominosSpec.body).length > V3_MAX_REQUEST_BYTES) {
          throw new Error('request-data-size');
        }
        var bound = {
          schemaVersion: 3, url: dominosSpec.url, origin: dominosSpec.origin, method: dominosSpec.method,
          authStrategy: dominosSpec.authStrategy, headers: dominosSpec.headers, body: dominosSpec.body,
          reviewedDecoder: { kind: 'dominos-graphql', id: recipe.id, args: args }
        };
        return { success: true, spec: authMod.bindAuthStrategy(recipe.authStrategy, bound, recipe) };
      }
      if (recipe.responseDecoder === 'airtable-json' || recipe.responseDecoder === 'reddit-json') {
        return bindReviewedJsonRead(recipe, args, authMod, opts);
      }
      var calendlyHandler;
      if (recipe.dashboardRead) {
        var calendly = recipe.dashboardRead === 'calendly';
        if (calendly) {
          var calendlyHandlers = global.FsbHandlerCalendly;
          calendlyHandler = calendlyHandlers && owns(calendlyHandlers, recipe.id) && calendlyHandlers[recipe.id];
          if (!calendlyHandler || calendlyHandler.sideEffectClass !== 'read' || !calendlyHandler.matchesReadRequest) {
            throw new Error('invalid-calendly-read-contract');
          }
        }
        var dashboard = {
          stripe: ['https://dashboard.stripe.com', '/v1/', 'application/json'],
          cloudflare: ['https://dash.cloudflare.com', '/api/v4/', 'application/json'],
          tumblr: ['https://www.tumblr.com', '/api/v2/', 'application/json;format=camelcase'],
          calendly: ['https://calendly.com', '/api/', 'application/json'],
          ynab: ['https://app.ynab.com', '/api/v2/user', 'application/json, text/javascript, */*; q=0.01']
        }[recipe.dashboardRead];
        var dashboardOrigin = dashboard[0];
        if (recipe.origin !== dashboardOrigin || opts.tabOrigin !== dashboardOrigin || recipe.tenantFamily
            || !recipe.id.startsWith(recipe.dashboardRead + '.') || !recipe.endpoint.startsWith(dashboard[1])
            || recipe.method !== 'GET' || recipe.authStrategy !== 'same-origin-cookie'
            || (recipe.dashboardRead === 'ynab' && (recipe.id !== 'ynab.get_current_user'
              || recipe.endpoint !== dashboard[1] || Object.keys(properties).length || Object.keys(request.query || {}).length))
            || (!calendly && !recipe.responseShape) || recipe.sessionContext || recipe.pageRead || recipe.responseDecoder
            || Object.keys(request).some(function (key) { return key !== 'header' && key !== 'query' && !(calendly && key === 'omitEmptyQuery'); })
            || Object.keys(request.header || {}).length !== 1 || request.header.Accept !== dashboard[2]) {
          throw new Error('invalid-dashboard-read');
        }
      }
      var linearQuery = null;
      if (request.linearGraphql) {
        var linearHandlers = global.FsbHandlerLinear;
        var linear = linearHandlers && owns(linearHandlers, recipe.id) && linearHandlers[recipe.id];
        linearQuery = linear && linear.linearQueryContract;
        if (!linearQuery || linear.sideEffectClass !== 'read' || !linearQuery.matches(recipe) || opts.tabOrigin !== origin) {
          throw new Error('invalid-linear-read-contract');
        }
        targetOrigin = 'https://client-api.linear.app';
      }
      var newRelicRead = recipe.id.startsWith('newrelic.') && recipe.id !== 'newrelic.get_organization';
      if (newRelicRead) {
        var newRelicHandlers = global.FsbHandlerNewrelic;
        var newRelic = newRelicHandlers && owns(newRelicHandlers, recipe.id) && newRelicHandlers[recipe.id];
        if (!newRelic || newRelic.sideEffectClass !== 'read' || !newRelic.queryContract
            || !newRelic.queryContract.matches(recipe) || opts.tabOrigin !== origin) {
          throw new Error('invalid-newrelic-read-contract');
        }
      }
      if (request.graphql && request.graphql.omitEmptyVariables && !newRelicRead) {
        throw new Error('invalid-optional-graphql-variable');
      }
      var contextId = opts.sessionContextId;
      if (request.storageRead) {
        var todoistStorage = request.storageRead === 'todoist';
        var storageHandlers = todoistStorage ? global.FsbHandlerTodoist : global.FsbHandlerHack2hire;
        var storageHandler = storageHandlers && owns(storageHandlers, recipe.id) && storageHandlers[recipe.id];
        var storageOrigin = todoistStorage ? 'https://app.todoist.com' : 'https://www.hack2hire.com';
        var storageAuth = todoistStorage ? 'same-origin-cookie' : 'none';
        var storagePrefix = todoistStorage ? '/api/v1/' : '/algro/v1/';
        if (!storageHandler || storageHandler.sideEffectClass !== 'read' || !storageHandler.decodeReadResponse
            || origin !== storageOrigin || opts.tabOrigin !== origin
            || recipe.authStrategy !== storageAuth || !recipe.endpoint.startsWith(storagePrefix)
            || Object.keys(request.header || {}).length !== 1 || request.header.Accept !== 'application/json') {
          throw new Error('invalid-storage-read');
        }
        targetOrigin = todoistStorage ? storageOrigin : 'https://api.hack2hire.com';
      }
      if (recipe.sessionContext === 'amplitude-organization') {
        var amplitude = global.FsbHandlerAmplitude;
        var amplitudeHandler = amplitude && owns(amplitude, recipe.id) && amplitude[recipe.id];
        var amplitudeQuery = amplitudeHandler && amplitudeHandler.queryContract;
        var gql = request.graphql;
        var header = request.header;
        if (!amplitudeQuery || amplitudeHandler.sideEffectClass !== 'read'
            || !recipe.id.startsWith('amplitude.') || origin !== 'https://app.amplitude.com'
            || opts.tabOrigin !== origin || recipe.tenantFamily || recipe.method !== 'POST'
            || recipe.authStrategy !== 'same-origin-cookie' || recipe.responseDecoder
            || owns(properties, 'context_id') || recipe.endpoint !== '/t/graphql/org/{{context_id}}'
            || recipe.extract !== 'data' || !recipe.responseShape || recipe.pagination
            || Object.keys(request).length !== 3 || !header || Object.keys(header).length !== 2
            || header.Accept !== 'application/json' || header['Content-Type'] !== 'application/json'
            || !request.query || Object.keys(request.query).length !== 1 || request.query.q !== amplitudeQuery.operationName
            || !gql || gql.singleElementBatch || gql.query !== amplitudeQuery.query
            || gql.operationName !== amplitudeQuery.operationName) {
          throw new Error('invalid-amplitude-context-request');
        }
        if (contextId !== undefined && (typeof contextId !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(contextId))) {
          throw new Error('invalid-amplitude-organization-id');
        }
      } else if (recipe.sessionContext && recipe.sessionContext.startsWith('posthog-')) {

        var posthog = global.FsbHandlerPosthog;
        var reviewed = posthog && owns(posthog, recipe.id) && posthog[recipe.id];
        var project = recipe.sessionContext === 'posthog-project';
        var scopePath = project ? '/api/projects/{{context_id}}/' : '/api/organizations/{{context_id}}/';
        if (!reviewed || reviewed.sessionContext !== recipe.sessionContext || origin !== 'https://us.posthog.com'
            || opts.tabOrigin !== origin || recipe.tenantFamily || recipe.method !== 'GET'
            || recipe.authStrategy !== 'same-origin-cookie' || recipe.responseDecoder
            || owns(properties, 'context_id') || !recipe.endpoint.startsWith(scopePath)
            || recipe.endpoint.split('{{context_id}}').length !== 2 || !recipe.responseShape) {
          throw new Error('invalid-posthog-context-request');
        }
        var validId = project ? /^[0-9]{1,20}$/ : /^[A-Za-z0-9_-]{1,128}$/;
        if (contextId !== undefined && (typeof contextId !== 'string' || !validId.test(contextId))) {
          throw new Error('invalid-posthog-context-id');
        }
      }
      if (recipe.sessionContext && recipe.sessionContext.startsWith('mongodb-')) {
        var atlas = global.FsbHandlerMongodb;
        var atlasRead = atlas && owns(atlas, recipe.id) && atlas[recipe.id];
        if (!atlasRead || atlasRead.sessionContext !== recipe.sessionContext || recipe.endpoint !== atlasRead.recipeEndpoint
            || origin !== 'https://cloud.mongodb.com' || opts.tabOrigin !== origin || recipe.tenantFamily
            || recipe.method !== 'GET' || recipe.authStrategy !== 'same-origin-cookie' || recipe.responseDecoder
            || owns(properties, 'context_id') || !recipe.responseShape || Object.keys(request.query || {}).length
            || Object.keys(request.header || {}).length !== 1 || request.header.Accept !== 'application/json'
            || Object.keys(request).some(function(key) { return key !== 'query' && key !== 'header'; })) {
          throw new Error('invalid-mongodb-context-request');
        }
        if (contextId !== undefined && (typeof contextId !== 'string' || !/^[a-f0-9]{24}$/i.test(contextId))) {
          throw new Error('invalid-mongodb-context-id');
        }
      }
      if (recipe.responseDecoder === 'mongodb-current-user') {
        if (recipe.id !== 'mongodb.get_current_user' || origin !== 'https://cloud.mongodb.com' || opts.tabOrigin !== origin
            || recipe.endpoint !== '/' || recipe.tenantFamily || recipe.sessionContext || recipe.method !== 'GET'
            || recipe.authStrategy !== 'same-origin-cookie' || Object.keys(properties).length
            || Object.keys(request.header || {}).length !== 1 || request.header.Accept !== 'text/html,application/xhtml+xml'
            || Object.keys(request.query || {}).length
            || Object.keys(request).some(function(key) { return key !== 'query' && key !== 'header'; })) {
          throw new Error('invalid-mongodb-profile-request');
        }
      }
      var facebookMarketplace = recipe.responseDecoder === 'facebook-marketplace-html';
      if (facebookMarketplace || recipe.responseDecoder === 'hackernews-html') {
        var handlers = facebookMarketplace ? global.FsbHandlerFacebook : global.FsbHandlerHackernews;
        var handler = handlers && owns(handlers, recipe.id) && handlers[recipe.id];
        var contract = handler && handler.htmlContract;
        var htmlOrigin = facebookMarketplace ? 'https://www.facebook.com' : 'https://news.ycombinator.com';
        if (!contract || origin !== htmlOrigin || recipe.tenantFamily
            || (facebookMarketplace && (recipe.id !== 'facebook.search_marketplace' || opts.tabOrigin !== origin || recipe.sessionContext))
            || recipe.method !== 'GET' || recipe.authStrategy !== 'same-origin-cookie'
            || Object.keys(request).length !== 2 || !request.query || !request.header
            || Object.keys(request.header).length !== 1 || request.header.Accept !== 'text/html'
            || recipe.endpoint !== contract.endpoint
            || JSON.stringify(request.query) !== JSON.stringify(contract.query)) {
          throw new Error(facebookMarketplace ? 'invalid-facebook-marketplace-request' : 'invalid-hackernews-document-request');
        }
      }
      var retoolPage = recipe.responseDecoder === 'retool-page';
      if (retoolPage) {
        var retoolHandlers = global.FsbHandlerRetool;
        var retoolHandler = retoolHandlers && owns(retoolHandlers, recipe.id) && retoolHandlers[recipe.id];
        var retoolContract = retoolHandler && retoolHandler.responseContract;
        if (!retoolContract || retoolContract.kind !== recipe.responseDecoder || retoolHandler.origin !== recipe.origin
            || recipe.tenantFamily !== 'retool.com' || recipe.method !== 'GET' || recipe.sessionContext
            || recipe.authStrategy !== 'same-origin-cookie' || recipe.endpoint !== retoolContract.endpoint
            || request.csrf !== 'retool-cookie' || !request.header || Object.keys(request.header).length !== 2
            || request.header.Accept !== retoolContract.accept || request.header['Content-Type'] !== 'application/json'
            || Object.keys(request.query || {}).length
            || Object.keys(request).some(function(key) { return !['header', 'query', 'csrf'].includes(key); })) {
          throw new Error('invalid-retool-page-read');
        }
      }
      var documentContract = null;
      if (recipe.responseDecoder === 'reviewed-document') {
        var documentHandler = reviewedHtmlHandler(recipe.id, origin);
        documentContract = documentHandler && documentHandler.htmlContract;
        if (!documentContract || opts.tabOrigin !== origin || recipe.tenantFamily || recipe.sessionContext
            || recipe.method !== 'GET' || recipe.authStrategy !== (documentContract.authStrategy || 'same-origin-cookie')
            || recipe.endpoint !== documentContract.endpoint
            || Object.keys(request).length !== 2 || !request.query || Object.keys(request.query).length
            || !request.header || Object.keys(request.header).length !== 1 || request.header.Accept !== documentContract.accept
            || JSON.stringify(recipe.emptyAsMissing) !== JSON.stringify(documentContract.emptyAsMissing)
            || recipe.maxBytes !== undefined || recipe.extract || recipe.expectedShape || recipe.responseShape || recipe.pagination
            || JSON.stringify(recipe.params) !== JSON.stringify(documentHandler.params)) {
          throw new Error('invalid-reviewed-document-request');
        }
      }
      var coinbaseGraphql = recipe.responseDecoder === 'coinbase-graphql';
      var coinbaseContract;
      if (coinbaseGraphql || (origin === 'https://www.coinbase.com' && request.graphql)) {
        var coinbase = global.FsbHandlerCoinbase;
        var coinbaseRead = coinbase && owns(coinbase, recipe.id) && coinbase[recipe.id];
        coinbaseContract = coinbaseRead && coinbaseRead.responseContract;
        if (!coinbaseRead || coinbaseRead.sideEffectClass !== 'read' || opts.tabOrigin !== origin
            || !coinbaseContract || !coinbaseContract.matches(recipe)) {
          throw new Error('invalid-coinbase-graphql-read');
        }
      }
      var starbucksOrchestra = recipe.responseDecoder === 'starbucks-orchestra';
      if ((request.orchestra || starbucksOrchestra) && (!global.FsbStarbucksOrchestra || !global.FsbStarbucksOrchestra.matches(recipe))) {
        throw new Error('invalid-starbucks-orchestra-read');
      }
      var yelpRead = recipe.responseDecoder === 'yelp-read';
      var pandaOlo = recipe.responseDecoder === 'pandaexpress-olo';
      var mastodonStatus = recipe.responseDecoder === 'mastodon-status';
      var tiktokProfile = recipe.responseDecoder === 'tiktok-profile-html';
      var vercelRead = recipe.responseDecoder === 'vercel-web';
      var workspaceUsers = recipe.responseDecoder === 'asana-workspace-users';
      var reviewedDecoder = workspaceUsers || tiktokProfile || vercelRead || mastodonStatus || starbucksOrchestra || yelpRead || pandaOlo
        || ['redfin-stingray', 'starbucks-html', 'starbucks-json', 'steam-store', 'webflow-dashboard', 'datadog-web']
          .includes(recipe.responseDecoder);
      if (reviewedDecoder) {
        var redfin = recipe.responseDecoder === 'redfin-stingray';
        var starbucksHtml = recipe.responseDecoder === 'starbucks-html';
        var steamStore = recipe.responseDecoder === 'steam-store';
        var reviewedHandlers = mastodonStatus ? global.FsbHandlerMastodon
          : workspaceUsers ? global.FsbHandlerAsana
          : tiktokProfile ? global.FsbHandlerTiktok
          : vercelRead ? global.FsbHandlerVercel
          : redfin ? global.FsbHandlerRedfin
          : yelpRead ? global.FsbHandlerYelp
          : pandaOlo ? global.FsbHandlerPandaexpress
          : steamStore ? global.FsbHandlerSteam
          : recipe.responseDecoder === 'webflow-dashboard' ? global.FsbHandlerWebflow
          : recipe.responseDecoder === 'datadog-web' ? global.FsbHandlerDatadog : global.FsbHandlerStarbucks;
        var reviewedHandler = reviewedHandlers && owns(reviewedHandlers, recipe.id) && reviewedHandlers[recipe.id];
        var reviewedContract = reviewedHandler && reviewedHandler.responseContract;
        if (!reviewedContract || reviewedHandler.origin !== origin || reviewedHandler.sideEffectClass !== 'read'
            || reviewedContract.kind !== recipe.responseDecoder || recipe.endpoint !== reviewedContract.endpoint
            || (redfin ? request.csrf !== 'redfin-cookie' : request.csrf !== undefined)
            || opts.tabOrigin !== origin || recipe.tenantFamily || recipe.method !== (starbucksOrchestra ? 'POST' : 'GET')
            || recipe.authStrategy !== (pandaOlo ? 'none' : 'same-origin-cookie') || !request.header
            || Object.keys(request.header).length !== (starbucksOrchestra ? 2 : 1)
            || request.header.Accept !== (yelpRead ? reviewedContract.accept
              : tiktokProfile ? 'text/html'
              : starbucksHtml ? 'text/html,application/json'
              : steamStore ? 'application/json, text/plain, */*' : 'application/json')
            || (starbucksHtml && (Object.keys(properties).length || Object.keys(request.query || {}).length))
            || (tiktokProfile && (recipe.sessionContext || Object.keys(request.query || {}).length
              || Object.keys(request).some(function(key) { return key !== 'header' && key !== 'query'; })))
            || Object.keys(request).some(function(key) {
              return !['query', 'header', 'csrf', 'omitEmptyQuery', 'orchestra'].includes(key);
            })) {
          throw new Error('invalid-reviewed-response-decoder');
        }
        if (workspaceUsers && (recipe.id !== 'asana.list_users_for_workspace' || recipe.sessionContext
            || recipe.dashboardRead || Object.keys(request).length !== 2 || Object.keys(request.query || {}).length !== 2
            || request.query.opt_fields !== 'name,email' || request.query.offset !== '{{offset?}}')) {
          throw new Error('invalid-asana-workspace-users-request');
        }
        if (vercelRead && (recipe.sessionContext || recipe.dashboardRead || recipe.emptyAsMissing
            || Object.keys(request).length !== 2 || JSON.stringify(request.query) !== JSON.stringify(reviewedContract.query)
            || JSON.stringify(recipe.params) !== JSON.stringify(reviewedHandler.params))) {
          throw new Error('invalid-vercel-read-request');
        }
        if (yelpRead && (recipe.sessionContext || recipe.dashboardRead || recipe.emptyAsMissing
            || Object.keys(request).length !== 2
            || JSON.stringify(request.query) !== JSON.stringify(reviewedContract.query)
            || JSON.stringify(recipe.params) !== JSON.stringify(reviewedHandler.params))) {
          throw new Error('invalid-yelp-read-request');
        }
        if (pandaOlo && (recipe.sessionContext || recipe.dashboardRead
            || JSON.stringify(recipe.emptyAsMissing) !== JSON.stringify(reviewedContract.emptyAsMissing)
            || JSON.stringify(recipe.params) !== JSON.stringify(reviewedHandler.params)
            || !request.query || Object.keys(request).length !== 2
            || Object.keys(request.query).length !== Object.keys(reviewedContract.query).length
            || Object.keys(reviewedContract.query).some(function (key) {
              return request.query[key] !== reviewedContract.query[key];
            }))) {
          throw new Error('invalid-pandaexpress-olo-request');
        }
      }
      if (mastodonStatus && (recipe.id !== 'mastodon.get_status' || recipe.sessionContext
          || Object.keys(properties).length !== 1 || properties.status_id?.type !== 'string'
          || Object.keys(request.query || {}).length || request.omitEmptyQuery)) {
        throw new Error('invalid-mastodon-status-request');
      }
      if (request.lucidHost || (recipe.sessionContext && recipe.sessionContext.startsWith('lucid-'))
          || recipe.responseDecoder === 'lucid-role') {
        var lucidHandlers = global.FsbHandlerLucid;
        var lucidRead = lucidHandlers && owns(lucidHandlers, recipe.id) && lucidHandlers[recipe.id];
        var lucidContract = lucidRead && lucidRead.readContract;
        var actualQuery = request.query || {};
        if (!lucidContract || origin !== 'https://lucid.app' || opts.tabOrigin !== origin || recipe.tenantFamily
            || recipe.method !== 'GET' || recipe.authStrategy !== 'same-origin-cookie'
            || lucidContract.endpoint !== recipe.endpoint || lucidContract.host !== request.lucidHost
            || lucidRead.sessionContext !== recipe.sessionContext || lucidContract.responseDecoder !== recipe.responseDecoder
            || (!recipe.responseDecoder && !recipe.responseShape) || owns(properties, 'context_id')
            || Object.keys(request.header || {}).length !== 1 || request.header.Accept !== lucidContract.accept
            || Object.keys(request).some(function(key) { return !['lucidHost', 'query', 'header', 'omitEmptyQuery'].includes(key); })
            || Object.keys(actualQuery).length !== Object.keys(lucidContract.query).length
            || Object.keys(actualQuery).some(function(key) {
              return !owns(lucidContract.query, key) || typeof actualQuery[key] !== 'string'
                || actualQuery[key].replace(/\?\}\}$/, '}}') !== lucidContract.query[key];
            })) {
          throw new Error('invalid-lucid-read-request');
        }
        if (contextId !== undefined && (typeof contextId !== 'string' || !/^[a-z0-9][a-z0-9_-]{0,127}$/i.test(contextId))) {
          throw new Error('invalid-lucid-context-id');
        }
        targetOrigin = 'https://' + lucidContract.host;
      }
      if (request.publicAppView) {
        if (!recipe.id.startsWith('bsky.') || origin !== 'https://bsky.app' || recipe.method !== 'GET'
            || recipe.authStrategy !== 'none' || !/^\/xrpc\/app\.bsky\.[a-z]+\.[A-Za-z]+$/.test(recipe.endpoint)) {
          throw new Error('invalid-public-appview-request');
        }
        targetOrigin = 'https://public.api.bsky.app';
      }
      if (request.repeatQuery && !request.publicAppView) { throw new Error('invalid-repeated-query'); }
      if (request.npmPackageName || owns(request.header || {}, 'x-spiferack')) {
        if (origin !== 'https://www.npmjs.com' || !recipe.id.startsWith('npm.') || recipe.method !== 'GET') {
          throw new Error('invalid-npm-request');
        }
        if (request.npmPackageName && recipe.endpoint !== '/package/{{name}}' && recipe.endpoint !== '/package/{{name}}/v/{{version}}') {
          throw new Error('invalid-npm-package-endpoint');
        }
      }
      if (request.redditPath && (origin !== 'https://www.reddit.com' || !recipe.id.startsWith('reddit.')
          || recipe.method !== 'GET' || (request.redditPath === 'subreddit'
            ? !recipe.endpoint.startsWith('/r/{{subreddit}}/') : !recipe.endpoint.startsWith('/user/{{username}}/')))) {
        throw new Error('invalid-reddit-path');
      }
      if (request.circleciProjectSlug && (origin !== 'https://app.circleci.com' || !recipe.id.startsWith('circleci.')
          || recipe.method !== 'GET' || !/^\/api\/v2\/(?:project|insights)\/\{\{project_slug\}\}(?:\/|$)/.test(recipe.endpoint))) {
        throw new Error('invalid-circleci-project-endpoint');
      }
      var wikipediaRest = null;
      if (request.wikipediaRest) {
        var wikipedia = global.FsbHandlerWikipedia;
        var handler = wikipedia && owns(wikipedia, recipe.id) && wikipedia[recipe.id];
        wikipediaRest = handler && handler.wikipediaRest;
        if (!wikipediaRest || origin !== 'https://en.wikipedia.org' || opts.tabOrigin !== origin
            || recipe.endpoint !== wikipediaRest.endpoint || recipe.method !== 'GET'
            || recipe.authStrategy !== 'same-origin-cookie' || recipe.tenantFamily || recipe.sessionContext
            || recipe.pageRead || recipe.dashboardRead || recipe.responseDecoder
            || Object.keys(request).length !== 2 || Object.keys(request.header || {}).length !== 1
            || request.header.Accept !== 'application/json') {
          throw new Error('invalid-wikipedia-rest-request');
        }
      }
      if (request.circleciPipelineMine && (recipe.id !== 'circleci.list_pipelines' || origin !== 'https://app.circleci.com'
          || opts.tabOrigin !== origin || recipe.endpoint !== '/api/v2/project/{{project_slug}}/pipeline'
          || recipe.method !== 'GET' || recipe.authStrategy !== 'same-origin-cookie'
          || recipe.sessionContext || recipe.tenantFamily || recipe.extract !== '@' || !recipe.responseShape
          || !request.circleciProjectSlug || Object.keys(request).length !== 4
          || !request.header || Object.keys(request.header).length !== 1 || request.header.Accept !== 'application/json'
          || !request.query || Object.keys(request.query).length !== 2
          || request.query.branch !== '{{branch?}}' || request.query['page-token'] !== '{{page_token?}}')) {
        throw new Error('invalid-circleci-pipeline-request');
      }
      if (request.datadogCurrentDowntimes && (recipe.id !== 'datadog.list_downtimes'
          || origin !== 'https://app.datadoghq.com' || opts.tabOrigin !== origin || recipe.endpoint !== '/api/v2/downtime'
          || recipe.method !== 'GET' || recipe.authStrategy !== 'same-origin-cookie' || recipe.tenantFamily || recipe.sessionContext
          || Object.keys(request).length !== 3 || Object.keys(request.header || {}).length !== 1
          || request.header.Accept !== 'application/json' || Object.keys(request.query || {}).length !== 3
          || request.query.current_only !== '{{current_only?}}'
          || request.query['page[limit]'] !== '{{page_limit}}' || request.query['page[offset]'] !== '{{page_offset}}')) {
        throw new Error('invalid-datadog-downtime-request');
      }
      var mine = request.circleciPipelineMine && args.mine === true;
      var endpoint = request.confluenceRoute ? confluenceEndpoint(recipe, args, request) : recipe.endpoint;
      if (request.gitlabUserProfile) {
        if (recipe.id !== 'gitlab.get_user_profile' || origin !== 'https://gitlab.com'
            || opts.tabOrigin !== origin || endpoint !== '/api/v4/user' || recipe.method !== 'GET'
            || recipe.authStrategy !== 'same-origin-cookie' || recipe.tenantFamily || recipe.sessionContext
            || Object.keys(request).length !== 3 || Object.keys(request.header || {}).length !== 1
            || request.header.Accept !== 'application/json' || Object.keys(request.query || {}).length !== 1
            || request.query.username !== '{{username?}}') {
          throw new Error('invalid-gitlab-user-profile-request');
        }
        if (args.username) { endpoint = '/api/v4/users'; }
      }
      var budget = v3Budget();
      if (pandaOlo && reviewedContract.alternateEndpoint && !args.slug) {
        if (!args.ext_ref) {
          return createRecipeError('RECIPE_DOM_FALLBACK_PENDING', {
            slug: recipe.id, reason: 'pandaexpress-required-input-missing', fellBackToDom: true
          });
        }
        endpoint = reviewedContract.alternateEndpoint;
      }
      var pathLength = endpoint.length;
      var reviewedPath = documentContract ? documentContract.buildPath(args) : null;
      if (documentContract && (typeof reviewedPath !== 'string' || !reviewedPath.startsWith('/')
          || /[#\\]/.test(reviewedPath) || reviewedPath.length > 16384)) {
        throw new Error('invalid-reviewed-document-path');
      }
      var path = documentContract ? reviewedPath.split('?', 1)[0] : wikipediaRest ? wikipediaRest.bindPath(args) : endpoint.replace(/\{\{([A-Za-z_][A-Za-z0-9_]{0,63})\}\}/g, function(match, name) {
        if (recipe.sessionContext && name === 'context_id') { return contextId || '0'; }
        if (!owns(args, name) || (typeof args[name] !== 'string' && typeof args[name] !== 'number')) {
          throw new Error('invalid-endpoint-param');
        }
        var value = String(args[name]);
        if (retoolPage && (!value || /[\\/]|%[a-f0-9]{2}/i.test(value))) { throw new Error('invalid-retool-page-id'); }
        if (mastodonStatus) {
          value = value.trim();
          if (!/^\d+$/.test(value)) { throw new Error('invalid-mastodon-status-id'); }
        }
        if (tiktokProfile) {
          value = reviewedContract.normalizeUsername(value);
          if (!value) { throw new Error('empty-tiktok-username'); }
        }
        if (request.storageRead && /[\\/]|%[a-f0-9]{2}/i.test(value)) { throw new Error('invalid-storage-read-id'); }
        if (yelpRead && name === 'alias' && /[\\/]|%[a-f0-9]{2}/i.test(value)) {
          throw new Error('invalid-yelp-business-alias');
        }
        var bound = encodeURIComponent(value);
        if (name === request.npmPackageName) {
          if (!/^(?:@[^/]+\/)?[^/]+$/.test(value)) { throw new Error('invalid-npm-package-name'); }
          bound = value.split('/').map(encodeURIComponent).join('/');
        } else if (name === 'project_slug' && request.circleciProjectSlug) {
          if (!/^[^/]+(?:\/[^/]+\/[^/]+)?$/.test(value)) { throw new Error('invalid-circleci-project-slug'); }
          bound = value.split('/').map(encodeURIComponent).join('/');
        } else if (name === request.redditPath) {
          var prefix = name === 'subreddit' ? /^\/?r\//i : /^\/?u\//i;
          var redditName = value.replace(prefix, '').trim();
          if (!redditName) { throw new Error('empty-reddit-name'); }
          bound = encodeURIComponent(redditName);
        }
        pathLength += bound.length - match.length;
        if (pathLength > 16384) { throw new Error('request-url-size'); }
        return bound;
      });
      if (wikipediaRest && !path) { throw new Error('invalid-wikipedia-rest-argument'); }
      if (/[{}]/.test(path)) { throw new Error('invalid-endpoint-template'); }
      if (mine) { path += '/mine'; }
      var url = new URL(path, targetOrigin);
      if (url.origin !== targetOrigin || url.pathname !== path) {
        return createRecipeError('RECIPE_ORIGIN_MISMATCH', { reason: 'request-target' });
      }
      var queryInput = request.query || {};
      if (request.lucidHost && queryInput.userId === '{{context_id}}') {
        queryInput = Object.assign({}, queryInput, { userId: contextId || '0' });
      }
      var query = yelpRead ? {} : bindV3Json(queryInput, budget, bindings, 0);
      if (recipe.id === 'datadog.list_metrics' && recipe.responseDecoder === 'datadog-web') {
        if (recipe.sessionContext || recipe.dashboardRead || Object.keys(request).length !== 2
            || Object.keys(queryInput).length !== 1 || queryInput.from !== '{{from?}}'
            || typeof reviewedContract.metricsFrom !== 'function') {
          throw new Error('invalid-datadog-metric-list-request');
        }
        query.from = reviewedContract.metricsFrom(args);
      }
      var queryPairs = [];
      for (var name of Object.keys(query)) {
        // The mine route takes a page token. Its branch filter runs on that page.
        if ((mine && name === 'branch')
            || (request.datadogCurrentDowntimes && name === 'current_only' && query[name] !== true)) { continue; }
        var value = query[name];
        if (recipe.responseDecoder === 'hackernews-html') {
          if (name === 'p' && value === 1) { continue; }
          if (name === 'id' && recipe.endpoint === '/user') {
            value = typeof value === 'string' ? value.trim() : '';
            if (!value) { throw new Error('empty-hackernews-username'); }
          }
        }
        if (facebookMarketplace) {
          value = typeof value === 'string' ? value.trim() : '';
          if (!value) {
            return createRecipeError('RECIPE_DOM_FALLBACK_PENDING', {
              slug: recipe.id, reason: 'facebook-invalid-args', fellBackToDom: true
            });
          }
        }
        if (request.confluenceRoute && recipe.id === 'confluence.get_page' && name === 'body-format' && !args.include_body) {
          continue;
        }
        if (value === '' && request.omitEmptyQuery && request.omitEmptyQuery.includes(name)) { continue; }
        if (request.repeatQuery && request.repeatQuery.includes(name)) {
          if (!Array.isArray(value) || value.length > 25 || value.some(function (item) { return typeof item !== 'string'; })) {
            throw new Error('invalid-repeated-query-param');
          }
          for (var item of value) {
            if (item !== '') { queryPairs.push(encodeURIComponent(name) + '=' + encodeURIComponent(item)); }
          }
          continue;
        }
        if (typeof value !== 'string' && typeof value !== 'boolean' && !Number.isFinite(value)) {
          throw new Error('invalid-query-param');
        }
        queryPairs.push(encodeURIComponent(name) + '=' + encodeURIComponent(String(value)));
      }
      var requestUrl = documentContract ? targetOrigin + reviewedPath
        : yelpRead ? new URL(url.href + reviewedContract.bindQuery(args)).href
        : url.href + (queryPairs.length ? '?' + queryPairs.join('&') : '');
      if (requestUrl.length > 16384) { throw new Error('request-url-size'); }
      if (calendlyHandler && !calendlyHandler.matchesReadRequest(args, requestUrl)) {
        throw new Error('invalid-calendly-read-contract');
      }

      var payload = null;
      var headers = Object.assign({}, request.header);
      if (recipe.sessionContext === 'amplitude-organization' && contextId !== undefined) {
        headers['X-Org'] = contextId;
      }
      if (starbucksOrchestra) {
        var orchestra = request.orchestra;
        var variables = bindV3Json(orchestra.variables, budget, bindings, 0);
        if (orchestra.operationId === 'get-previous-orders' && !owns(variables, 'storeNumber')) {
          variables.storeNumber = null;
        }
        payload = { operationId: orchestra.operationId, variables: variables };
      } else if (linearQuery) {
        payload = linearQuery.bind(args);
      } else if (request.graphql) {
        var graphql = request.graphql;
        // The named query is fixed by the recipe. Only its variables accept
        // caller input, and the request always selects that named operation.
        var operation = /^\s*query[\s,]+([_A-Za-z][_0-9A-Za-z]*)\b/.exec(graphql.query);
        if (!operation || operation[1] !== graphql.operationName) { throw new Error('graphql-query-required'); }
        payload = {
          operationName: graphql.operationName,
          query: graphql.query,
          variables: coinbaseContract?.bindVariables ? coinbaseContract.bindVariables(args)
            : bindV3Json(graphql.variables || {}, budget, Object.assign({ graphql: true }, bindings), 0)
        };
        for (var optionalVariable of graphql.omitEmptyVariables || []) {
          var variableTemplate = graphql.variables && graphql.variables[optionalVariable];
          if (!variableTemplate || typeof variableTemplate !== 'object' || Array.isArray(variableTemplate)) {
            throw new Error('invalid-optional-graphql-object');
          }
          if (!Object.keys(payload.variables[optionalVariable]).length) { delete payload.variables[optionalVariable]; }
        }
        if (graphql.singleElementBatch) {
          if (origin !== 'https://medium.com' || !recipe.id.startsWith('medium.') || recipe.method !== 'POST'
              || recipe.endpoint !== '/_/graphql' || recipe.authStrategy !== 'same-origin-cookie') {
            throw new Error('invalid-medium-graphql-request');
          }
          headers['graphql-operation'] = graphql.operationName;
          payload = [payload];
        }
      } else if (request.body) {
        payload = bindV3Json(request.body, budget, bindings, 0);
      }
      var body = payload === null ? null : JSON.stringify(payload);
      if (body !== null && new TextEncoder().encode(body).length > V3_MAX_REQUEST_BYTES) {
        throw new Error('request-data-size');
      }
      if (body !== null && !headers['Content-Type']) { headers['Content-Type'] = 'application/json'; }

      var spec = {
        schemaVersion: 3,
        url: requestUrl,
        method: recipe.method,
        origin: origin,
        authStrategy: recipe.authStrategy,
        headers: headers,
        body: body,
        extract: recipe.extract || null,
        expectedShape: recipe.expectedShape || null
      };
      if (recipe.responseShape !== undefined) { spec.responseShape = recipe.responseShape; }
      if (mine && query.branch) { spec.circleciPipelineBranch = query.branch; }
      if (recipe.dashboardRead) { spec.dashboardRead = recipe.dashboardRead; }
      if (calendlyHandler) { spec.calendlyDecoder = recipe.id; }
      if (recipe.responseDecoder === 'mongodb-current-user') { spec.mongodbProfile = true; }
      if (request.lucidHost) { spec.lucidHost = request.lucidHost; }
      if (recipe.responseDecoder === 'lucid-role') { spec.lucidRole = true; }
      if (linearQuery) {
        spec.linearWebRead = true;
        spec.linearDecode = { id: recipe.id, args: args };
      }
      if (recipe.responseDecoder === 'hackernews-html' || facebookMarketplace) {
        spec.htmlDecode = { kind: recipe.responseDecoder, id: recipe.id, args: args };
      }
      if (reviewedDecoder || documentContract || retoolPage || coinbaseGraphql) {
        spec.reviewedDecoder = { kind: recipe.responseDecoder, id: recipe.id, args: args };
      }
      if (typeof documentContract?.matchesFinalUrl === 'function') {
        spec.followRedirects = true;
      }
      if (documentContract?.authStrategy === 'none') { spec.credentials = 'omit'; }
      if (request.publicAppView) { spec.publicAppView = true; }
      if (request.storageRead) { spec.storageRead = recipe.id; }
      if (request.csrf === 'leetcode-cookie') {
        if (!recipe.id.startsWith('leetcode.') || origin !== 'https://leetcode.com' || recipe.method !== 'POST'
            || recipe.endpoint !== '/graphql/' || recipe.authStrategy !== 'same-origin-cookie' || !request.graphql) {
          throw new Error('invalid-leetcode-request');
        }
        spec.csrfSource = { from: 'cookie', selector: 'csrftoken', header: 'x-csrftoken' };
      } else if (request.csrf === 'retool-cookie') {
        if (!recipe.id.startsWith('retool.') || recipe.tenantFamily !== 'retool.com' || recipe.method !== 'GET'
            || !recipe.endpoint.startsWith('/api/') || recipe.authStrategy !== 'same-origin-cookie') {
          throw new Error('invalid-retool-request');
        }
        spec.csrfSource = { from: 'cookie', selector: 'xsrfToken', header: 'X-Xsrf-Token' };
      } else if (request.csrf === 'redfin-cookie') {
        if (!reviewedDecoder || recipe.responseDecoder !== 'redfin-stingray' || !reviewedContract.csrfSource) {
          throw new Error('invalid-redfin-request');
        }
        spec.csrfSource = reviewedContract.csrfSource;
      }
      if (recipe.maxBytes !== undefined) { spec.maxBytes = recipe.maxBytes; }
      if (recipe.timeoutMs !== undefined) { spec.timeoutMs = recipe.timeoutMs; }
      if (recipe.pagination) {
        var param = recipe.pagination.param;
        var field = owns(properties, param) ? properties[param] : null;
        if (!field || field.type !== 'string' || !Number.isInteger(field.minLength) || field.minLength < 1 ||
            !Number.isInteger(field.maxLength) || field.maxLength < 1 || field.maxLength > V3_MAX_CURSOR_LENGTH ||
            owns(field, 'default') || (recipe.params.required || []).includes(param) ||
            !bindings.optional.has(param)) {
          throw new Error('invalid-cursor-param');
        }
        spec.pagination = { next: recipe.pagination.next, maxLength: field.maxLength };
      }

      var shaped = authMod.bindAuthStrategy(recipe.authStrategy, spec, recipe);
      if (recipe.sessionContext && contextId === undefined) {
        return { success: true, sessionLookup: recipe.sessionContext };
      }
      return shaped && shaped.success === false ? shaped : { success: true, spec: shaped };
    } catch (err) {
      return createRecipeError('RECIPE_SCHEMA_INVALID', { reason: err.message });
    }
  }

  // ---- interpretRecipe -- validate -> bind -> emit spec (D-11) ------------
  //
  // RETURNS one of:
  //   { success:true, spec:{ url, method, headers, body, query, authStrategy,
  //                          csrfSource?, _authNeed?, credentials?, origin, extract } }
  //   { success:false, code:'RECIPE_UNKNOWN_FIELD'|'RECIPE_OPCODE_INVALID'|'RECIPE_SCHEMA_INVALID', ... }
  //
  // Order:
  //   1. validateRecipe(recipe core) via the schema module -- return its typed
  //      result verbatim on failure (closed-vocab / forbidden-name / bad-enum).
  //   1b. SIGNATURE VERIFY HOOK (Phase 30, SIGN-02, D-06): for a NON-bundled
  //      provenance envelope ONLY, AFTER schema-validate and BEFORE bind, verify
  //      the Ed25519/JCS signature; ok:false -> RECIPE_SIGNATURE_INVALID. The
  //      bundled/no-meta default path skips this entirely (D-07 exemption).
  //   2. validate args against recipe.params via a fresh cfworker Validator --
  //      invalid -> RECIPE_SCHEMA_INVALID.
  //   3. templateEndpoint(recipe.endpoint, args) -- typed error on unfilled {var}.
  //   4. buildRequest(recipe.request, args) -- static placement map applied.
  //   5. assemble the base spec.
  //   6. bindAuthStrategy(recipe.authStrategy, spec, recipe) -- if it returns a
  //      {success:false} shape, return that; otherwise the shaped spec is returned.
  // The interpreter performs NO network call and does NOT run the path query lib
  // against any live response (recipe.extract is carried unevaluated -- D-14).
  //
  // ENVELOPE vs BARE CORE (Phase 30, SIGN-02 / D-06 / D-07): the FIRST argument is
  // EITHER a bare schema-valid recipe core (today's callers + the Phase-29 head --
  // the bundled/no-meta exempt default path) OR a provenance ENVELOPE
  // { recipe:<core>, provenance:'bundled'|'server'|'learned', signature?,
  // capturedAt?, schemaHash? }. The recipe schema is additionalProperties:false,
  // so integrity metadata CANNOT live inside the schema-validated core -- it
  // travels in the wrapping envelope. An envelope is detected by a `recipe` object
  // property PLUS a string `provenance` property (a bare core has neither). When
  // an envelope is detected the core is unwrapped for schema-validate + bind and,
  // for NON-bundled provenance, the signature is verified after schema-validate
  // and before bind.
  //
  // RETURN-SHAPE contract (backward-compatible): the bare-core / bundled / no-meta
  // default path returns the typed result SYNCHRONOUSLY (a plain object) -- exactly
  // as the Phase-26 interpreter did -- so every current synchronous caller and the
  // existing capability-interpreter.test.js stay green untouched. ONLY the
  // NON-bundled envelope path returns a Promise (the Ed25519 verify is async). A
  // caller that may pass a non-bundled envelope (the router's _runDeclarativeTier,
  // and the Phase-30 hook test) `await`s the result; `await` on the synchronously
  // returned plain object is a no-op, so awaiting is always safe. This is why
  // interpretRecipe is NOT declared `async` (an async function would force a
  // Promise on the bundled path and break the sync callers): it is a sync
  // dispatcher that returns a Promise only on the verify branch.

  // Detect the Phase-30 provenance envelope. A bare recipe core has neither a
  // nested `recipe` object nor an integrity field, so a Phase-29 recipe is NEVER
  // misread as an envelope (the exempt default path is preserved). Returns null
  // for a bare core; an { core, signature, capturedAt, schemaHash } descriptor
  // for an envelope.
  //
  // HI-01 (trust boundary): the envelope shape is detected by the presence of a
  // nested `recipe` object PLUS the SIGNATURE-METADATA channel (a `signature`,
  // `capturedAt`, or `schemaHash` field) -- NEVER by the payload's self-asserted
  // `provenance` key. An envelope's embedded `provenance` is DELIBERATELY NOT
  // read here: provenance is a TRUSTED decision the LOADER makes from WHERE the
  // recipe came from (bundled-on-disk vs server vs learned), passed to
  // interpretRecipe as a separate trusted argument (opts.trustedProvenance). A
  // recipe data payload can therefore NEVER self-declare `bundled` to dodge the
  // signature-verify gate.
  function detectRecipeEnvelope(input) {
    if (!input || typeof input !== 'object') { return null; }
    if (!input.recipe || typeof input.recipe !== 'object') { return null; }
    // An envelope is anything that wraps a recipe core AND carries the integrity
    // channel (signature / capturedAt / schemaHash). The embedded `provenance`
    // field is intentionally IGNORED for trust purposes (HI-01).
    var hasIntegrityMeta =
      (typeof input.signature === 'string' && input.signature.length > 0) ||
      (typeof input.capturedAt === 'string' && input.capturedAt.length > 0) ||
      (typeof input.schemaHash === 'string' && input.schemaHash.length > 0) ||
      (typeof input.provenance === 'string' && input.provenance.length > 0);
    if (!hasIntegrityMeta) { return null; }
    return {
      core: input.recipe,
      signature: input.signature,
      capturedAt: input.capturedAt,
      schemaHash: input.schemaHash
    };
  }

  // interpretRecipe(recipeOrEnvelope, args, opts)
  //
  // opts.trustedProvenance (HI-01): the provenance the LOADER vouches for, derived
  // from the recipe's SOURCE (the bundled on-disk catalog vs a server/learned
  // channel) -- NEVER from a field inside the recipe payload. ONLY a trusted
  // 'bundled' here grants the no-verify exemption (D-07). A bare recipe core (no
  // envelope) is the bundled catalog path the router uses today, which is exempt
  // by source. Any envelope NOT vouched as 'bundled' by the loader is ALWAYS
  // signature-verified -- a payload carrying its own `provenance:'bundled'` can no
  // longer skip verification.
  function interpretRecipe(recipeOrEnvelope, args, opts) {
    // Unwrap a Phase-30 provenance envelope to its recipe core; a bare core is
    // used as-is (today's callers + the Phase-29 head -- the exempt default path).
    var envelope = detectRecipeEnvelope(recipeOrEnvelope);
    var recipe = envelope ? envelope.core : recipeOrEnvelope;

    // TRUSTED provenance comes ONLY from the call path (the loader), never from
    // the recipe payload. Absent => unvouched: a bare core is exempt by source
    // (bundled catalog), but an ENVELOPE with no trusted vouch must be verified.
    var trustedProvenance = (opts && typeof opts.trustedProvenance === 'string')
      ? opts.trustedProvenance : null;

    if (recipe && recipe.schemaVersion === 3 && trustedProvenance !== 'bundled') {
      return createRecipeError('RECIPE_SIGNATURE_INVALID', { reason: 'bundled-provenance-required' });
    }

    var schemaMod = getFSBRecipeSchema();
    if (!schemaMod || typeof schemaMod.validateRecipe !== 'function') {
      return createRecipeError('RECIPE_SCHEMA_INVALID', { error: 'recipe schema module unavailable' });
    }
    var authMod = getFSBAuthStrategies();
    if (!authMod || typeof authMod.bindAuthStrategy !== 'function') {
      return createRecipeError('RECIPE_SCHEMA_INVALID', { error: 'auth-strategies module unavailable' });
    }

    // 1. Recipe schema gate (delegated; typed RECIPE_* returned verbatim). This
    //    runs on the unwrapped CORE, so a schema-invalid envelope returns its
    //    SCHEMA error here -- BEFORE the signature hook (the hook is strictly
    //    after schema-validate, D-06). Runs synchronously for EVERY path so a
    //    schema error is always returned synchronously (never wrapped in a
    //    Promise), preserving the sync callers' contract on the failure path too.
    var recipeResult = schemaMod.validateRecipe(recipe);
    if (!recipeResult || recipeResult.success !== true) {
      return recipeResult;
    }

    // BARE-CORE / TRUSTED-BUNDLED / TRUSTED-LOCAL / NO-META default path: NO
    // signature verify (D-07/D-09). The exemption fires ONLY for (a) a bare recipe
    // core -- the bundled on-disk catalog path the router uses -- or (b) an
    // envelope the LOADER explicitly vouched as 'bundled' (on-disk catalog) or
    // 'local' (a locally-synthesized learned recipe, Phase 31) via
    // opts.trustedProvenance. Both vouched values short-circuit here BEFORE the
    // async verify branch below, so the exemption is observable as a zero
    // verifyEd25519 call. The recipe payload's OWN `provenance` field is NEVER
    // consulted here (HI-01): a tampered core relabeled `provenance:'bundled'` or
    // `provenance:'local'` in its data CANNOT reach this short-circuit (the
    // trustedProvenance was resolved from opts ONLY at :329-330), so it can no
    // longer dodge verification. Bind synchronously and return the typed result as
    // a plain object so every current synchronous caller behaves identically.
    if (!envelope || trustedProvenance === 'bundled' || trustedProvenance === 'local') {
      return bindRecipeCore(recipe, args, authMod, opts);
    }

    // 1b. SIGNATURE VERIFY HOOK (Phase 30, SIGN-02, D-06/D-07) -- any envelope NOT
    //     vouched 'bundled' by the loader, AFTER schema-validate (above) and
    //     BEFORE bind (below). The Ed25519 verify is async, so this branch returns
    //     a Promise; callers that may pass an envelope await it. Such a recipe MUST
    //     NOT bind without a verifier, so an absent signature module FAILS CLOSED.
    return (async function verifyThenBind() {
      var sigMod = getFSBCapabilitySignature();
      if (!sigMod || typeof sigMod.verifyRecipeEnvelope !== 'function') {
        return createRecipeError('RECIPE_SIGNATURE_INVALID', { reason: 'verifier-unavailable' });
      }
      var verifyResult;
      try {
        // Pass the TRUSTED provenance (from the loader, or null when unvouched) as
        // the SECOND argument so the signature module decides the exemption from
        // the trusted channel -- it must NOT honor a `provenance` embedded in the
        // envelope object. We deliberately do NOT forward any payload provenance.
        verifyResult = await sigMod.verifyRecipeEnvelope({
          recipe: recipe,
          signature: envelope.signature,
          capturedAt: envelope.capturedAt,
          schemaHash: envelope.schemaHash
        }, trustedProvenance);
      } catch (e) {
        // verifyRecipeEnvelope is fail-closed and should not throw, but guard the
        // public no-throw contract regardless -> treat any throw as invalid.
        return createRecipeError('RECIPE_SIGNATURE_INVALID', { reason: 'verify-threw' });
      }
      if (!verifyResult || verifyResult.ok !== true) {
        return createRecipeError('RECIPE_SIGNATURE_INVALID', {
          reason: (verifyResult && verifyResult.reason) ? verifyResult.reason : 'signature-invalid'
        });
      }
      // Verified -> bind the core (the same synchronous bind the exempt path uses).
      return bindRecipeCore(recipe, args, authMod);
    })();
  }

  // ---- bindRecipeCore -- the synchronous validate-args -> bind tail (D-11) ----
  //
  // Steps 2-6 of the original interpreter, factored out so BOTH the synchronous
  // bundled/no-meta path and the async verified-non-bundled path share ONE bind
  // implementation. Pure + synchronous: validates invoke args against the
  // recipe.params sub-schema, templates the endpoint, builds the static request
  // placement map, folds the query, re-asserts the origin-pin, and binds the auth
  // strategy -- performing NO network call and never running the path query lib
  // against any live response (recipe.extract is carried unevaluated -- D-14).
  // Returns the same typed shapes the interpreter has always returned.
  function bindRecipeCore(recipe, args, authMod, opts) {
    var isV3 = recipe.schemaVersion === 3;
    var safeArgs = (args && typeof args === 'object') ? args : {};
    if (isV3) {
      try {
        safeArgs = prepareV3Args(args == null ? {} : args, recipe);
      } catch (err) {
        return createRecipeError('RECIPE_SCHEMA_INVALID', { reason: err.message });
      }
    }

    // 2. Invoke-args gate: validate against the recipe's params sub-schema.
    //    recipe.params is an optional, intentionally-open JSON-Schema document
    //    (D-06) accepted verbatim from the untrusted recipe -- validateRecipe only
    //    asserts it is {type:'object'} and lets any shape through. The cfworker
    //    Validator constructor THROWS (uncaught) when the supplied schema carries
    //    an unresolvable $ref (e.g. params:{ "$ref":"https://evil/x.json" } or a
    //    "#/does/not/exist" pointer), and .validate() can throw on other hostile
    //    sub-schemas. D-15 promises "The public API never throws", so BOTH the
    //    construction AND the validate call are wrapped and converted to a typed
    //    RECIPE_SCHEMA_INVALID return (HI-01).
    if (recipe.params && typeof recipe.params === 'object') {
      // Defense-in-depth: refuse a params sub-schema that tries to pull a remote
      // or out-of-document schema via $ref/$dynamicRef (HI-01). The try/catch
      // below is still the load-bearing no-throw guarantee for anything this
      // pre-scan does not catch.
      if (paramsHasRemoteRef(recipe.params)) {
        return createRecipeError('RECIPE_SCHEMA_INVALID', { reason: 'invoke-params-ref' });
      }
      var paramValidator;
      var paramResult;
      try {
        paramValidator = getFSBRecipeValidator(recipe.params, '2020-12');
        if (!paramValidator) {
          return createRecipeError('RECIPE_SCHEMA_INVALID', { error: 'validator unavailable' });
        }
        paramResult = paramValidator.validate(safeArgs);
      } catch (e) {
        return createRecipeError('RECIPE_SCHEMA_INVALID', {
          reason: 'invoke-params-schema',
          error: (e && e.message) ? e.message : String(e)
        });
      }
      if (!paramResult || paramResult.valid !== true) {
        return createRecipeError('RECIPE_SCHEMA_INVALID', {
          reason: 'invoke-params',
          errors: (paramResult && paramResult.errors) ? paramResult.errors : []
        });
      }
    }

    if (isV3 && recipe.pageRead) {
      var pageRead = recipe.pageRead;
      if (recipe.id !== pageRead.namespace + '.' + pageRead.action) {
        return createRecipeError('RECIPE_SCHEMA_INVALID', { reason: 'page-read-operation' });
      }
      var boundRead = global.FsbCapabilityBoundRead && global.FsbCapabilityBoundRead.bindRecipe(recipe, safeArgs, opts.tabOrigin);
      if (boundRead) { return boundRead; }
      if (!SELECTED_PAGE_NAMESPACES.includes(pageRead.namespace)) {
        return createRecipeError('RECIPE_SCHEMA_INVALID', { reason: 'unreviewed-page-read' });
      }
      if (pageRead.namespace === 'dockerhub' && (recipe.origin !== 'https://hub.docker.com' || recipe.endpoint !== '/'
          || !['get_current_user', 'get_repository', 'get_tag', 'get_user_profile',
            'list_organizations', 'list_repositories', 'list_tags', 'search_catalog', 'search_repositories'].includes(pageRead.action))) {
        return createRecipeError('RECIPE_SCHEMA_INVALID', { reason: 'unreviewed-dockerhub-page-read' });
      }
      if (pageRead.namespace === 'airtable' && (recipe.origin !== 'https://airtable.com' || pageRead.action !== 'list_workspaces')) {
        return createRecipeError('RECIPE_SCHEMA_INVALID', { reason: 'unreviewed-airtable-page-read' });
      }
      if (pageRead.namespace === 'bitbucket' && (recipe.origin !== 'https://bitbucket.org'
          || recipe.endpoint !== '/' || pageRead.action !== 'get_file_content')) {
        return createRecipeError('RECIPE_SCHEMA_INVALID', { reason: 'unreviewed-bitbucket-page-read' });
      }
      if (pageRead.namespace === 'fiverr' && (recipe.origin !== 'https://www.fiverr.com'
          || !['get_current_page_context', 'draft_message'].includes(pageRead.action))) {
        return createRecipeError('RECIPE_SCHEMA_INVALID', { reason: 'unreviewed-fiverr-page-read' });
      }
      if (['ebay', 'facebook'].includes(pageRead.namespace)
          && (recipe.origin !== 'https://www.' + pageRead.namespace + '.com' || pageRead.action !== 'get_current_user')) {
        return createRecipeError('RECIPE_SCHEMA_INVALID', { reason: 'unreviewed-account-read' });
      }
      if (pageRead.namespace === 'gemini' && (recipe.origin !== 'https://gemini.google.com'
          || !['get_current_user', 'get_conversation', 'list_conversations'].includes(pageRead.action))) {
        return createRecipeError('RECIPE_SCHEMA_INVALID', { reason: 'unreviewed-gemini-page-read' });
      }
      if (pageRead.namespace === 'homedepot'
          && (recipe.origin !== 'https://www.homedepot.com' || pageRead.action !== 'get_store_context')) {
        return createRecipeError('RECIPE_SCHEMA_INVALID', { reason: 'unreviewed-store-context-read' });
      }
      if (pageRead.namespace === 'figma' && (recipe.origin !== 'https://www.figma.com'
          || !['get_current_user', 'get_team_info', 'list_files', 'list_recent_files', 'list_teams'].includes(pageRead.action))) {
        return createRecipeError('RECIPE_SCHEMA_INVALID', { reason: 'unreviewed-figma-page-read' });
      }
      if (pageRead.namespace === 'ganalytics' && (recipe.origin !== 'https://analytics.google.com'
          || !['check_compatibility', 'get_active_property', 'get_current_user', 'get_metadata',
            'list_accounts', 'run_batch_report', 'run_realtime_report', 'run_report'].includes(pageRead.action))) {
        return createRecipeError('RECIPE_SCHEMA_INVALID', { reason: 'unreviewed-ganalytics-page-read' });
      }
      if (pageRead.namespace === 'netlify' && (recipe.origin !== 'https://app.netlify.com' || recipe.endpoint !== '/'
          || !['get_env_var', 'list_env_vars'].includes(pageRead.action))) {
        return createRecipeError('RECIPE_SCHEMA_INVALID', { reason: 'unreviewed-netlify-environment-read' });
      }
      if (pageRead.namespace === 'stackoverflow' && (recipe.origin !== 'https://stackoverflow.com' || recipe.endpoint !== '/'
          || !['get_similar_questions', 'search_questions'].includes(pageRead.action))) {
        return createRecipeError('RECIPE_SCHEMA_INVALID', { reason: 'unreviewed-stackexchange-search' });
      }
      if (pageRead.namespace === 'steam' && pageRead.action === 'get_app_reviews') {
        var steamReviews = global.FsbHandlerSteam?.[recipe.id];
        if (!steamReviews?.publicReviews || recipe.origin !== steamReviews.origin || recipe.endpoint !== '/'
            || recipe.method !== 'GET' || recipe.authStrategy !== 'none' || recipe.request
            || JSON.stringify(recipe.params) !== JSON.stringify(steamReviews.params)
            || !steamReviews.publicReviews.bind(safeArgs)) {
          return createRecipeError('RECIPE_SCHEMA_INVALID', { reason: 'unreviewed-steam-reviews' });
        }
      }
      if (pageRead.namespace === 'terraform' && (recipe.origin !== 'https://app.terraform.io' || recipe.endpoint !== '/'
          || pageRead.action !== 'list_state_versions')) {
        return createRecipeError('RECIPE_SCHEMA_INVALID', { reason: 'unreviewed-terraform-state-read' });
      }
      if (pageRead.namespace === 'snowflake' && (recipe.origin !== 'https://app.snowflake.com' || recipe.endpoint !== '/'
          || !['diagnose', 'get_session', 'list_worksheets', 'list_folders', 'list_dashboards'].includes(pageRead.action))) {
        return createRecipeError('RECIPE_SCHEMA_INVALID', { reason: 'unreviewed-snowflake-page-read' });
      }
      var pageOrigin = recipe.origin;
      if (pageRead.namespace === 'aws') {
        var consoleRead = global.FsbHandlerAws?.[recipe.id];
        if (recipe.origin !== 'https://console.aws.amazon.com' || typeof consoleRead?.matchesConsoleOrigin !== 'function') {
          return createRecipeError('RECIPE_SCHEMA_INVALID', { reason: 'unreviewed-aws-console-read' });
        }
        if (!consoleRead.matchesConsoleOrigin(opts.tabOrigin)) {
          return createRecipeError('RECIPE_ORIGIN_MISMATCH', { reason: 'aws-console-origin' });
        }
        pageOrigin = opts.tabOrigin;
      }
      if (pageRead.namespace === 'temporal') {
        if (recipe.origin !== 'https://cloud.temporal.io' || recipe.endpoint !== '/'
            || !['count_workflows', 'get_schedule', 'get_settings', 'get_task_queue', 'get_workflow',
              'get_workflow_history', 'list_schedules', 'list_workflows'].includes(pageRead.action)) {
          return createRecipeError('RECIPE_SCHEMA_INVALID', { reason: 'unreviewed-temporal-page-read' });
        }
        if (/^https:\/\/(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+web\.tmprl\.cloud$/.test(opts.tabOrigin)) {
          pageOrigin = opts.tabOrigin;
        }
      }
      if (pageOrigin !== opts.tabOrigin) {
        return createRecipeError('RECIPE_ORIGIN_MISMATCH', { reason: 'page-read-origin' });
      }
      return {
        success: true,
        pageRead: { origin: pageOrigin, namespace: pageRead.namespace, action: pageRead.action, args: safeArgs }
      };
    }
    if (isV3) { return bindV3Request(recipe, safeArgs, authMod, opts); }

    // 3. Endpoint templating ({var} -> escaped validated args).
    var templated = templateEndpoint(recipe.endpoint, safeArgs);
    if (!templated || templated.success !== true) {
      return templated;
    }

    // 4. Static request placement map.
    var built = buildRequest(recipe.request, safeArgs);
    if (!built || built.success !== true) {
      return built;
    }

    // 5. Assemble the base bound request spec. extract is carried unevaluated.
    var spec = {
      url: templated.url,
      method: recipe.method,
      headers: built.headers,
      body: built.body,
      query: built.query,
      authStrategy: recipe.authStrategy,
      origin: recipe.origin,
      extract: (typeof recipe.extract === 'string') ? recipe.extract : null,
      // Phase 32 (D-05): carry the conservative rot-detection fields through the
      // spec, mirroring the `extract` carry exactly. The router/rot-detector reads
      // recipe.expectedShape directly per RESEARCH, so this carry is the belt-and-
      // suspenders path; both are unevaluated DATA here (no read-path run).
      expectedShape: (typeof recipe.expectedShape === 'string') ? recipe.expectedShape : null,
      capturedAt: (typeof recipe.capturedAt === 'string') ? recipe.capturedAt : null
    };

    // 5b. Query-fold (D-09, FETCH-03): fold the built query map into the URL
    //     BEFORE the origin-pin so the pin guards the TRUE effective request
    //     target. built.query VALUES are ALREADY encodeURIComponent-escaped by
    //     buildRequest -> fillPlacementMap(..., true); encode ONLY the key here,
    //     never the value (T-27-04: re-encoding the value would corrupt data, not
    //     add safety -- an accepted non-issue). When the query map is empty,
    //     effectiveUrl equals templated.url unchanged.
    var effectiveUrl = templated.url;
    var qkeys = Object.keys(built.query || {});
    if (qkeys.length) {
      var pairs = [];
      for (var qi = 0; qi < qkeys.length; qi++) {
        var qk = qkeys[qi];
        pairs.push(encodeURIComponent(qk) + '=' + built.query[qk]);
      }
      effectiveUrl = templated.url +
        (templated.url.indexOf('?') === -1 ? '?' : '&') +
        pairs.join('&');
    }

    // 5c. Origin-pin re-assertion (D-08 part 1, FETCH-03): resolve the EFFECTIVE
    //     (post-fold) URL against recipe.origin and reject any target whose origin
    //     does not match. This rejects a cross-origin re-target AND a protocol-
    //     relative effective target (new URL("//evil.com", origin) re-targets to a
    //     foreign host; the URL parser also normalizes a leading backslash the
    //     schema's leading-// guard does not catch) BEFORE any caller can act on
    //     the spec. Resolution failure (catch) is also a mismatch. Typed RETURN
    //     (never throw); BOTH code and errorCode are set by createRecipeError.
    var resolvedTarget;
    try {
      resolvedTarget = new URL(effectiveUrl, recipe.origin);
    } catch (urlErr) {
      resolvedTarget = null;
    }
    if (!resolvedTarget || resolvedTarget.origin !== recipe.origin) {
      return createRecipeError('RECIPE_ORIGIN_MISMATCH', {
        url: effectiveUrl,
        origin: recipe.origin
      });
    }

    // The bound spec carries the TRUE effective request target (replacing the
    // bare templated.url) so a downstream caller acts on exactly what was pinned.
    spec.url = effectiveUrl;

    // 6. Auth-strategy binding (enum -> bundled spec-shaping stub).
    var shaped = authMod.bindAuthStrategy(recipe.authStrategy, spec, recipe);
    if (shaped && shaped.success === false) {
      return shaped;
    }

    return { success: true, spec: shaped };
  }

  function reviewedHtmlHandler(slug, origin) {
    if (typeof slug !== 'string') { return null; }
    var handlers = null;
    if (slug.startsWith('ticketmaster.') && origin === 'https://www.ticketmaster.com') {
      handlers = global.FsbHandlerTicketmaster;
    } else if (slug.startsWith('stackoverflow.') && origin === 'https://stackoverflow.com') {
      handlers = global.FsbHandlerStackoverflow;
    }
    var handler = handlers && owns(handlers, slug) && handlers[slug];
    return handler && handler.origin === origin && handler.sideEffectClass === 'read'
      && handler.executionAvailable !== false && typeof handler.htmlContract?.buildPath === 'function'
      && typeof handler.htmlContract?.decode === 'function' ? handler : null;
  }

  // ---- Export shape (mirror value-extractor.js:218-229) -------------------

  var exportsObj = {
    interpretRecipe: interpretRecipe,
    templateEndpoint: templateEndpoint,
    validateStorefrontGetSpec: validateStorefrontGetSpec,
    getFSBJmespath: getFSBJmespath,
    reviewedDocumentHandler: reviewedDocumentHandler,
    reviewedDocumentUrl: reviewedDocumentUrl,
    reviewedHtmlHandler: reviewedHtmlHandler
  };

  global.FsbCapabilityInterpreter = exportsObj;   // SW importScripts consumer reads this global

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exportsObj;                    // Node tests require() this
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
