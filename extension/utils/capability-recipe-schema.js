(function(global) {
  'use strict';

  /**
   * Phase 26 plan 01 (v0.9.99 Native Capability Catalog) -- capability-recipe-schema.js
   *
   * The Wall-1 data spine: a versioned, CLOSED-vocabulary JSON Schema that
   * defines a capability recipe as pure DATA, plus a validateRecipe() that
   * RETURNS (never throws) a typed RECIPE_* result. This is the foundational
   * "no code fetched as data" constraint of the milestone -- a recipe is an
   * untrusted server/catalog payload crossing into the service worker, and it
   * must be rejected if it carries any out-of-vocabulary or script-like field.
   *
   * Module shell: the dual-export IIFE mirror of extension/utils/trigger-store.js
   * (open at :1-2, close at :185-200) and extension/utils/value-extractor.js
   * (the PURE, browser-API-free variant). Like value-extractor.js this module
   * OMITS any lazy chrome.* resolver -- it touches no browser API. It reads the
   * vendored validator only through a typeof-guarded global accessor, so it
   * loads cleanly under the Node test harness where the cfworker IIFE is
   * pre-loaded via vm.
   *
   * Locked decisions implemented here (26-CONTEXT.md):
   *   - D-06 versioned closed top-level vocabulary; additionalProperties:false
   *          at every structural object level.
   *   - D-07 the six script-like field names (script/expr/transform/code/fn/js)
   *          are actively rejected with a precise RECIPE_UNKNOWN_FIELD via a
   *          defense-in-depth pre-scan (additionalProperties:false alone yields
   *          a generic location -- Pitfall 2 -- so the pre-scan names the field).
   *   - D-08 authStrategy enum LOCKED at four members; persisted-query-hash /
   *          split-token are deferred to the Phase 29 bundled-handler head.
   *   - D-09 pagination is OUT of v1 (absent by construction).
   *   - D-10 schemaVersion envelope via FSB_RECIPE_SCHEMA_VERSION, mirroring the
   *          FSB_TRIGGER_REGISTRY_PAYLOAD_VERSION idiom.
   *   - D-13 validation is dynamic-code-free -- @cfworker/json-schema only; this
   *          file contains ZERO dynamic-code constructs (no run-string-as-code,
   *          no function-from-string, no dynamic module loader). It is on the
   *          Plan 03 CI-guard recipe-path allowlist, which scans even comments,
   *          so the literal forbidden patterns are kept out of this source.
   *   - D-15 typed-error RETURN shape { success:false, code:'RECIPE_*', ... };
   *          both `code` and `errorCode` are set so errors.ts resolveErrorKey
   *          picks it up either way (mirrors createMcpOwnershipError).
   *
   * Validator API (verified @cfworker/json-schema@4.1.1):
   *   new CfworkerJsonSchema.Validator(schema, '2020-12', false) // emit all errors
   *   validator.validate(value) -> { valid:boolean, errors: OutputUnit[] }
   *   OutputUnit = { keyword, keywordLocation, instanceLocation, error }
   *   NB: cfworker ASSERTS format:'uri' by default in 2020-12 (verified), which
   *   is why neither `origin` nor `endpoint` uses format:'uri'. Both are gated by
   *   explicit `pattern`s instead (ME-02/ME-03): `origin` by a scheme+authority
   *   pattern (http/https, no path/query/fragment) so javascript:/ftp: and full
   *   URLs are rejected; `endpoint` by a single-leading-slash, non-protocol-
   *   relative pattern plus a `..`-traversal `not` guard (Pitfall 4).
   *
   * NO EMOJIS, ASCII-only source.
   */

  // ---- Version envelope (mirror trigger-store.js:58-59) -------------------
  //
  // FSB_RECIPE_SCHEMA_VERSION is the CURRENT stamp NEW recipes (synthesized +
  // newly bundled) carry. Phase 32 (D-08) bumped it 1 -> 2 ADDITIVELY: the
  // backward-compat mechanism is the schemaVersion ENUM below ([1, 2]) -- NOT a
  // bumped const -- so a persisted/bundled schemaVersion:1 recipe (the Phase-31
  // LEARNED recipes carry :1, LEARN-04) STILL validates at runtime alongside a new
  // schemaVersion:2 recipe. The two new fields (capturedAt + expectedShape) are
  // OPTIONAL, so a v1 recipe that omits them still validates -- "v1 stays valid"
  // is literally true at runtime.

  var FSB_RECIPE_SCHEMA_VERSION = 2;
  var BUNDLED_RECIPE_SCHEMA_VERSION = 3;

  // ---- Forbidden script-like field names (D-07, Pitfall 2) ---------------
  //
  // additionalProperties:false rejects ALL unknown fields, but the rejection's
  // keywordLocation is identical for any stray key, so the closed-vocab error
  // cannot say WHICH forbidden field was present. This explicit list drives a
  // pre-scan that reports the offending forbidden name precisely. Per-name
  // reject fixtures (Task 3) prove each is rejected.

  var FORBIDDEN_FIELD_NAMES = ['script', 'expr', 'transform', 'code', 'fn', 'js'];

  // ---- The closed-vocabulary recipe JSON Schema (D-06) --------------------
  //
  // additionalProperties:false at the top level AND on every structural object
  // (request, csrf). `params` is the ONE intentionally-open object: it holds a
  // user-authored JSON-Schema sub-document validated against invoke args
  // downstream (Phase 28+), so its internal shape is not locked. `extract` is a
  // single read-only JMESPath string (D-14; the live read runs in Phase 27).

  var RECIPE_SCHEMA = {
    type: 'object',
    additionalProperties: false,
    required: ['schemaVersion', 'id', 'origin', 'endpoint', 'method', 'authStrategy'],
    properties: {
      // Envelope version -- an ENUM of the supported schema versions (D-08/D-10).
      // Phase 32 widened this from `const: FSB_RECIPE_SCHEMA_VERSION` (which was 1)
      // to `enum: [1, 2]` so a persisted/bundled schemaVersion:1 recipe STILL
      // validates at runtime next to a new schemaVersion:2 recipe -- this is the
      // backward-compat mechanism (NOT a bumped const). An OUT-OF-ENUM version
      // (e.g. 0 or 3) is still rejected, and schemaVersion remains in `required`,
      // so a missing version is still RECIPE_SCHEMA_INVALID. cfworker emits a
      // /properties/schemaVersion/ keywordLocation for an enum failure exactly as
      // it did for the const, so validateRecipe's 4a schemaVersion mapping is
      // undisturbed (it matched the property path, not the keyword name).
      schemaVersion: { enum: [1, 2] },
      // Recipe identity. Locked to the name `id` (NOT `slug`) to match the
      // valid-recipe.json accept fixture and the downstream catalog key.
      id: { type: 'string', minLength: 1 },
      // Full origin (e.g. https://example.com). A scheme+authority pattern --
      // NOT format:'uri' -- so the scheme is constrained to http/https and the
      // value is a bare origin with NO path/query/fragment (ME-02). This rejects
      // javascript:/ftp: pseudo-schemes and https://example.com/path?x=1 (a URL,
      // not an origin). origin flows verbatim into the bound spec and becomes the
      // Phase 27 trust anchor, so the schema is the cheapest place to gate it.
      origin: { type: 'string', pattern: '^https?://[^/?#\\s]+$' },
      // Relative endpoint template (e.g. /api/{id}). Pattern, NOT format:'uri'
      // (Pitfall 4: cfworker asserts uri format and a relative path is not a uri).
      // ME-03: a SINGLE leading slash that is NOT protocol-relative (rejects
      // //evil.com, which new URL("//evil.com", origin) would re-target to a
      // different host) and forbids any '..' path segment (rejects /a/../../b
      // traversal that would escape the declared path prefix). Phase 27 must
      // STILL re-assert new URL(endpoint, origin).origin === recipe.origin; the
      // schema just refuses to hand it an obviously hostile template.
      endpoint: {
        type: 'string',
        pattern: '^/(?!/)(?:[^\\s]*)$',
        not: { pattern: '(^|/)\\.\\.(/|$)' }
      },
      // HTTP verb -- closed enum of the five v1 verbs (D-06).
      method: { enum: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'] },
      // Auth strategy -- LOCKED at exactly the four D-08 members.
      authStrategy: { enum: ['same-origin-cookie', 'csrf-header-scrape', 'bearer-from-storage', 'none'] },
      // Nested JSON-Schema for invoke args (intentionally open sub-document).
      params: { type: 'object' },
      // Static param->placement map. Structural -> additionalProperties:false;
      // placements query / header / body (D-06).
      request: {
        type: 'object',
        additionalProperties: false,
        properties: {
          query: { type: 'object' },
          header: { type: 'object' },
          body: { type: 'object' }
        }
      },
      // Read-only JMESPath extract (single string).
      extract: { type: 'string' },
      // OPTIONAL ISO-8601 capture timestamp (Phase 32, D-05). Bookkeeping for
      // time-based rot age; pure data (a string), NOT in `required` -- a v1 recipe
      // that omits it still validates.
      capturedAt: { type: 'string' },
      // OPTIONAL conservative JMESPath shape assertion (Phase 32, D-05/D-06). The
      // SAME string kind as `extract`; the rot-detector runs it through the same
      // read-path engine to assert the read PATH resolves to a present container
      // (structure only, never values). NOT in `required` -- a v1 recipe that omits
      // it still validates, and the rot-detector simply skips the shape gate.
      expectedShape: { type: 'string' },
      // Optional CSRF source declaration -- pure data (selector + header name),
      // not code. Required only when authStrategy === 'csrf-header-scrape'
      // (expressed via the if/then below). Live scrape is Phase 27.
      csrf: {
        type: 'object',
        additionalProperties: false,
        required: ['from', 'header'],
        properties: {
          from: { enum: ['meta', 'cookie', 'response'] },
          selector: { type: 'string' },
          header: { type: 'string' }
        }
      }
    },
    // csrf is mandatory when (and only when) the csrf-header-scrape strategy is used.
    if: {
      properties: { authStrategy: { const: 'csrf-header-scrape' } },
      required: ['authStrategy']
    },
    then: { required: ['csrf'] }
  };

  // Keep the persisted v1/v2 schema stable. The interpreter separately checks
  // trusted bundled provenance before binding a v3 recipe.
  var parameterName = { type: 'string', pattern: '^[A-Za-z_][A-Za-z0-9_]{0,63}$' };
  var projection = { type: 'string', minLength: 1, maxLength: 4096 };
  var headerValue = { type: 'string', maxLength: 1024, pattern: '^[ -~]*$' };
  var payloadObject = { type: 'object', maxProperties: 128 };
  var RECIPE_V3_SCHEMA = {
    type: 'object',
    additionalProperties: false,
    required: ['schemaVersion', 'id', 'origin', 'endpoint', 'method', 'authStrategy'],
    properties: {
      schemaVersion: { const: BUNDLED_RECIPE_SCHEMA_VERSION },
      id: { type: 'string', pattern: '^[a-z0-9-]+\\.[A-Za-z0-9_.-]+$', maxLength: 128 },
      origin: { type: 'string', pattern: '^https://[a-z0-9][a-z0-9.-]*(?::[0-9]{1,5})?$', maxLength: 256 },
      tenantFamily: { enum: ['atlassian.net', 'retool.com', 'sentry.io', 'zendesk.com'] },
      endpoint: {
        type: 'string',
        pattern: '^/(?!/)[^?#\\s\\\\]*$',
        not: { pattern: '(^|/)\\.\\.(/|$)' },
        maxLength: 2048
      },
      method: { enum: ['GET', 'POST'] },
      authStrategy: { enum: ['none', 'same-origin-cookie'] },
      dashboardRead: { enum: ['stripe', 'cloudflare', 'tumblr', 'calendly', 'ynab'] },
      sessionContext: { enum: [
        'amplitude-organization', 'posthog-project', 'posthog-organization', 'posthog-account-organization', 'mongodb-project', 'mongodb-organization',
        'lucid-account', 'lucid-user', 'medium-viewer'
      ] },
      pageRead: {
        type: 'object',
        required: ['namespace', 'action'],
        additionalProperties: false,
        properties: {
          namespace: { enum: [
            'airbnb', 'airtable', 'aws', 'azure', 'bitbucket', 'booking', 'bsky', 'chatgpt', 'chipotle', 'claude', 'clickhouse',
            'clickup', 'cloudflare', 'cockroachdb', 'craigslist', 'datadog', 'discord', 'dockerhub', 'dominos', 'doordash', 'ebay',
            'etsy', 'eventbrite', 'excel', 'expedia', 'facebook', 'figma', 'fiverr', 'ganalytics', 'gcal', 'gcloud', 'gdocs',
            'gdrive', 'gemini', 'github', 'glama', 'gmaps', 'grafana', 'grubhub', 'homedepot', 'instagram', 'kayak', 'linkedin',
            'lyft', 'mastodon', 'minimax', 'msword', 'netlify', 'notebooklm', 'notion', 'onenote', 'opentable', 'outlook',
            'pinterest', 'powerpoint', 'shopify', 'slack', 'snowflake', 'spotify', 'stackoverflow', 'starbucks', 'steam',
            'stubhub', 'supabase', 'target', 'teams', 'telegram', 'temporal', 'terraform', 'threads', 'ticketmaster', 'tinder',
            'tripadvisor', 'twilio', 'twitch', 'uber', 'ubereats', 'whatsapp', 'x', 'ynab', 'zillow'
          ] },
          action: { type: 'string', pattern: '^[A-Za-z_][A-Za-z0-9_]{0,63}(?:\\.[A-Za-z_][A-Za-z0-9_]{0,63})?$' }
        }
      },
      params: {
        type: 'object',
        required: ['type', 'properties', 'additionalProperties'],
        properties: {
          type: { const: 'object' },
          properties: payloadObject,
          additionalProperties: { const: false }
        }
      },
      emptyAsMissing: { type: 'array', items: parameterName, uniqueItems: true, minItems: 1, maxItems: 32 },
      request: {
        type: 'object',
        additionalProperties: false,
        properties: {
          query: {
            type: 'object',
            maxProperties: 64,
            additionalProperties: { type: ['string', 'number', 'boolean'], maxLength: 8192 }
          },
          omitEmptyQuery: { type: 'array', items: parameterName, uniqueItems: true, minItems: 1, maxItems: 32 },
          confluenceRoute: { const: true },
          gitlabUserProfile: { const: true },
          datadogCurrentDowntimes: { const: true },
          npmPackageName: { const: 'name' },
          redditPath: { enum: ['subreddit', 'username'] },
          wikipediaRest: { const: true },
          circleciProjectSlug: { const: true },
          circleciPipelineMine: { const: true },
          publicAppView: { const: true },
          lucidHost: { enum: ['users.lucid.app', 'documents.lucid.app', 'userdocslist.lucid.app'] },
          pinterestResource: {
            type: 'object',
            additionalProperties: false,
            required: ['source', 'options'],
            properties: {
              source: { enum: ['home', 'board', 'pin', 'user', 'created', 'followers', 'following', 'search-boards', 'search-pins'] },
              options: payloadObject,
              bookmark: { const: true }
            }
          },
          storageRead: { enum: ['hack2hire', 'todoist'] },
          repeatQuery: { type: 'array', items: { enum: ['actors', 'uris'] }, uniqueItems: true, minItems: 1, maxItems: 2 },
          csrf: { enum: ['leetcode-cookie', 'redfin-cookie', 'retool-cookie'] },
          header: {
            type: 'object',
            additionalProperties: false,
            properties: {
              'Accept': headerValue,
              'Content-Type': { enum: ['application/json', 'application/json; charset=utf-8', 'application/vnd.api+json'] },
              'CB-CLIENT': { const: 'CoinbaseWeb' },
              'cb-version': { const: '2021-01-11' },
              'X-CB-Platform': { const: 'web' },
              'X-CB-Project-Name': { const: 'consumer' },
              'newrelic-requesting-services': { const: 'platform|nr1-ui' },
              'x-spiferack': { const: '1' },
              'x-client-identifier': { const: 'web' },
              'X-Requested-With': headerValue
            }
          },
          body: payloadObject,
          orchestra: {
            type: 'object', additionalProperties: false, required: ['operationId', 'variables'],
            properties: {
              operationId: { enum: ['get-favorite-products', 'get-previous-orders', 'get-store-time-slots'] },
              variables: payloadObject
            }
          },
          graphql: {
            type: 'object',
            additionalProperties: false,
            required: ['operationName', 'query'],
            properties: {
              operationName: parameterName,
              query: { type: 'string', minLength: 1, maxLength: 16384 },
              singleElementBatch: { const: true },
              variables: payloadObject,
              omitEmptyVariables: { type: 'array', items: parameterName, minItems: 1, maxItems: 16, uniqueItems: true }
            }
          },
          linearGraphql: {
            type: 'array', minItems: 1, maxItems: 2, uniqueItems: true,
            items: {
              type: 'object', additionalProperties: false, required: ['operationName', 'query'],
              properties: {
                operationName: parameterName,
                query: { type: 'string', minLength: 1, maxLength: 16384 }
              }
            }
          }
        },
        not: { required: ['body', 'graphql'] }
      },
      extract: projection,
      responseDecoder: { enum: [
        'airbnb-persisted', 'airtable-json', 'asana-workspace-users', 'bitbucket-code-search', 'coinbase-graphql', 'datadog-web', 'dominos-graphql', 'facebook-marketplace-html',
        'hackernews-html', 'lucid-role', 'mastodon-status', 'medium-viewer', 'mongodb-current-user', 'pandaexpress-olo', 'pinterest-resource', 'reddit-json',
        'redfin-stingray', 'retool-page', 'reviewed-document', 'starbucks-html', 'starbucks-json', 'starbucks-orchestra', 'steam-store',
        'storefront-get', 'tiktok-profile-html', 'vercel-web', 'webflow-dashboard', 'yelp-read'
      ] },
      responseShape: projection,
      expectedShape: projection,
      pagination: {
        type: 'object',
        additionalProperties: false,
        required: ['param', 'next'],
        properties: { param: parameterName, next: projection }
      },
      maxBytes: { type: 'integer', minimum: 1024, maximum: 4194304 },
      timeoutMs: { type: 'integer', minimum: 100, maximum: 15000 }
    },
    allOf: [
      { if: { required: ['responseShape'] }, then: { required: ['extract'] } },
      {
        if: { required: ['request'], properties: { request: { required: ['storageRead'] } } },
        then: {
          properties: {
            method: { const: 'GET' },
            request: { propertyNames: { enum: ['query', 'header', 'storageRead'] } }
          },
          not: { anyOf: ['tenantFamily', 'sessionContext', 'responseDecoder', 'pagination', 'extract', 'responseShape', 'expectedShape']
            .map(function (key) { return { required: [key] }; }) }
        }
      },
      {
        if: { required: ['responseDecoder'] },
        then: {
          required: ['request', 'params'],
          not: { anyOf: ['extract', 'responseShape', 'expectedShape', 'pagination', 'pageRead']
            .map(function (key) { return { required: [key] }; }) }
        }
      },
      {
        if: { properties: { method: { const: 'GET' } } },
        then: { properties: { request: { not: { anyOf: ['body', 'graphql', 'linearGraphql', 'orchestra'].map(function (key) {
          return { required: [key] };
        }) } } } }
      },
      {
        if: { required: ['dashboardRead'] },
        then: {
          required: ['request'],
          properties: { method: { const: 'GET' }, authStrategy: { const: 'same-origin-cookie' } },
          if: { properties: { dashboardRead: { const: 'calendly' } } },
          then: { not: { anyOf: ['extract', 'responseShape', 'expectedShape', 'pagination'].map(function (key) {
            return { required: [key] };
          }) } },
          else: { required: ['responseShape'] },
          not: { anyOf: ['pageRead', 'sessionContext', 'responseDecoder', 'tenantFamily'].map(function (key) { return { required: [key] }; }) }
        }
      },
      {
        if: { required: ['pageRead'] },
        then: {
          properties: { method: { const: 'GET' }, endpoint: { const: '/' }, authStrategy: { const: 'none' } },
          not: { anyOf: ['request', 'tenantFamily', 'sessionContext', 'dashboardRead', 'emptyAsMissing', 'pagination', 'extract', 'responseShape', 'expectedShape', 'maxBytes', 'timeoutMs']
            .map(function (key) { return { required: [key] }; }) }
        }
      }
    ]
  };

  // ---- Vendored-validator accessor ----------------------------------------
  //
  // typeof-guarded so the module loads where CfworkerJsonSchema is absent
  // (returns null -> validateRecipe maps to RECIPE_SCHEMA_INVALID). The SW
  // importScripts the cfworker IIFE before this module; the Node test pre-loads
  // it via vm.runInThisContext.

  function getFSBRecipeValidator(schema, draft) {
    if (typeof CfworkerJsonSchema === 'undefined' || !CfworkerJsonSchema || !CfworkerJsonSchema.Validator) {
      return null;
    }
    return new CfworkerJsonSchema.Validator(schema, draft || '2020-12', false /* emit all errors */);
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

  // ---- Forbidden-name pre-scan (D-07, Pitfall 2) -------------------------
  //
  // Walks the recipe's OWN top-level keys against FORBIDDEN_FIELD_NAMES and
  // returns the first offending name, or null. Top-level scan is sufficient:
  // the closed schema rejects nested unknown objects, and the forbidden names
  // are top-level recipe fields by the threat model.

  function findForbiddenField(recipe) {
    if (!recipe || typeof recipe !== 'object') { return null; }
    for (var i = 0; i < FORBIDDEN_FIELD_NAMES.length; i++) {
      var name = FORBIDDEN_FIELD_NAMES[i];
      if (Object.prototype.hasOwnProperty.call(recipe, name)) { return name; }
    }
    return null;
  }

  // ---- Offending-key extraction for additionalProperties failures --------
  //
  // For a generic unknown field, cfworker emits an OutputUnit whose
  // instanceLocation points at the offending key (e.g. '#/foo') with a
  // per-property `false` keyword. Pull that key so RECIPE_UNKNOWN_FIELD can
  // name the field. instanceLocation is a JSON Pointer like '#/foo'.

  function offendingKeyFromErrors(errors) {
    if (!errors || !errors.length) { return undefined; }
    for (var i = 0; i < errors.length; i++) {
      var e = errors[i];
      var inst = e && e.instanceLocation;
      // A per-property rejection has instanceLocation deeper than root '#'.
      if (typeof inst === 'string' && inst.length > 1 && inst.charAt(0) === '#') {
        // '#/foo' -> 'foo' ; '#/request/x' -> 'request/x' (first segment is enough).
        var seg = inst.slice(1).replace(/^\//, '');
        if (seg) { return seg.split('/')[0]; }
      }
    }
    return undefined;
  }

  // ---- validateRecipe -- the typed gate (D-15) ---------------------------
  //
  // RETURNS one of:
  //   { success:true }
  //   { success:false, code:'RECIPE_UNKNOWN_FIELD', field, ... }
  //   { success:false, code:'RECIPE_OPCODE_INVALID', ... }   (bad method/authStrategy enum)
  //   { success:false, code:'RECIPE_SCHEMA_INVALID', ... }   (bad/missing schemaVersion, structural, validator-missing)
  //
  // Mapping ORDER is load-bearing. cfworker emits a root additionalProperties
  // error ALONGSIDE an enum/const error when a KNOWN field fails its enum/const
  // (verified live). So enum/const must be classified BEFORE the generic
  // additionalProperties check, otherwise a bad method/authStrategy/schemaVersion
  // would be mis-reported as RECIPE_UNKNOWN_FIELD.

  function validateRecipe(recipe) {
    // 0. Normalize non-object input up front, BEFORE the validator is touched
    //    (ME-01). null / 42 / "str" / [] / {} are all handled downstream, but the
    //    literal `undefined` slips through findForbiddenField's guard and then
    //    makes cfworker throw "Instances of \"undefined\" type are not supported."
    //    -- breaking the D-15 "RETURNS (never throws)" contract. Reject every
    //    non-plain-object (undefined/null/array/primitive) with a typed result.
    if (recipe === null || recipe === undefined || typeof recipe !== 'object' || Array.isArray(recipe)) {
      return createRecipeError('RECIPE_SCHEMA_INVALID', { error: 'recipe is not an object' });
    }

    // 1. Defense-in-depth: forbidden script-like names -> name the field.
    var forbidden = findForbiddenField(recipe);
    if (forbidden) {
      return createRecipeError('RECIPE_UNKNOWN_FIELD', { field: forbidden, forbidden: true });
    }

    // 2. Validator availability.
    var schema = recipe.schemaVersion === BUNDLED_RECIPE_SCHEMA_VERSION ? RECIPE_V3_SCHEMA : RECIPE_SCHEMA;
    var validator = getFSBRecipeValidator(schema, '2020-12');
    if (!validator) {
      return createRecipeError('RECIPE_SCHEMA_INVALID', { error: 'validator unavailable' });
    }

    // 3. Validate against the closed schema.
    var result = validator.validate(recipe);
    if (result && result.valid) {
      return { success: true };
    }
    var errors = (result && result.errors) ? result.errors : [];

    // 4a. schemaVersion const failure -> RECIPE_SCHEMA_INVALID (version envelope).
    var versionErr = errors.find(function(e) {
      return e && typeof e.keywordLocation === 'string' &&
        /\/properties\/schemaVersion\//.test(e.keywordLocation);
    });
    if (versionErr) {
      return createRecipeError('RECIPE_SCHEMA_INVALID', {
        reason: 'schemaVersion', keywordLocation: versionErr.keywordLocation, errors: errors
      });
    }

    // 4b. method / authStrategy enum failure -> RECIPE_OPCODE_INVALID.
    var enumErr = errors.find(function(e) {
      return e && typeof e.keywordLocation === 'string' &&
        /\/properties\/(method|authStrategy)\//.test(e.keywordLocation);
    });
    if (enumErr) {
      var field = /authStrategy/.test(enumErr.keywordLocation) ? 'authStrategy' : 'method';
      return createRecipeError('RECIPE_OPCODE_INVALID', {
        field: field, keywordLocation: enumErr.keywordLocation, errors: errors
      });
    }

    // 4c. additionalProperties failure (out-of-vocabulary field) -> RECIPE_UNKNOWN_FIELD.
    //     cfworker ALSO emits the root additionalProperties error ALONGSIDE a value-level
    //     failure on a KNOWN field (e.g. a bad `origin` pattern or `endpoint` `..`-traversal),
    //     so a property-subschema failure means this is NOT an unknown field -- let it fall
    //     through to 4d (RECIPE_SCHEMA_INVALID) rather than mis-naming an existing field.
    var propertyViolation = errors.some(function(e) {
      return e && typeof e.keywordLocation === 'string' &&
        e.keywordLocation.indexOf('/properties/') !== -1;
    });
    var addlErr = !propertyViolation && errors.find(function(e) {
      return e && typeof e.keywordLocation === 'string' &&
        /additionalProperties/.test(e.keywordLocation);
    });
    if (addlErr) {
      return createRecipeError('RECIPE_UNKNOWN_FIELD', {
        field: offendingKeyFromErrors(errors),
        instanceLocation: addlErr.instanceLocation,
        errors: errors
      });
    }

    // 4d. Anything else (missing required, bad type, pattern, format, if/then) -> RECIPE_SCHEMA_INVALID.
    return createRecipeError('RECIPE_SCHEMA_INVALID', { errors: errors });
  }

  // ---- Export shape (mirror trigger-store.js:185-200) --------------------

  var exportsObj = {
    RECIPE_SCHEMA: RECIPE_SCHEMA,
    RECIPE_V3_SCHEMA: RECIPE_V3_SCHEMA,
    FSB_RECIPE_SCHEMA_VERSION: FSB_RECIPE_SCHEMA_VERSION,
    BUNDLED_RECIPE_SCHEMA_VERSION: BUNDLED_RECIPE_SCHEMA_VERSION,
    FORBIDDEN_FIELD_NAMES: FORBIDDEN_FIELD_NAMES,
    getFSBRecipeValidator: getFSBRecipeValidator,
    validateRecipe: validateRecipe
  };

  global.FsbCapabilityRecipeSchema = exportsObj;   // SW importScripts consumer reads this global

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exportsObj;                    // Node tests require() this
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
