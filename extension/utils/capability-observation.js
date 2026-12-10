(function(global) {
  'use strict';

  var STORAGE_KEY = 'fsbCapabilityObservation';
  var MAX_ORIGINS = 64;
  var MAX_RECORDS = 128;
  var OUTCOMES = new Set(['healthy', 'shape-drift', 'retired', 'rate-limited', 'unavailable']);
  var HASH = /^[a-f0-9]{64}$/;
  // Each optional entry ships with its reviewed query document and prior ID.
  var reviewedReplacements = Object.freeze([]);

  function canonicalOrigin(value) {
    try {
      var url = new URL(value);
      return url.protocol === 'https:' && url.origin === value ? value : '';
    } catch (_err) { return ''; }
  }

  function parsePersistedBody(value) {
    var body;
    try { body = typeof value === 'string' ? JSON.parse(value) : value; } catch (_err) { return null; }
    if (!body || typeof body !== 'object' || Array.isArray(body) ||
        !Object.keys(body).every(function (key) {
          return key === 'operationName' || key === 'variables' || key === 'extensions';
        }) || !/^[A-Za-z_][A-Za-z0-9_]{0,127}$/.test(body.operationName || '')) { return null; }
    var extensions = body.extensions;
    var persisted = extensions && extensions.persistedQuery;
    if (!persisted || Object.keys(extensions).length !== 1 ||
        Object.keys(persisted).length !== 2 || persisted.version !== 1 || !HASH.test(persisted.sha256Hash)) {
      return null;
    }
    return body;
  }

  function replaceId(spec, id) {
    var body = parsePersistedBody(spec.body);
    body.extensions.persistedQuery.sha256Hash = id;
    return Object.assign({}, spec, { body: JSON.stringify(body) });
  }

  function responseOriginMatches(result, spec) {
    if (!result || typeof result.finalUrl !== 'string') { return false; }
    try { return new URL(result.finalUrl).href === new URL(spec.url).href; }
    catch (_err) { return false; }
  }

  function validRecord(row) {
    return row && canonicalOrigin(row.origin) && typeof row.slug === 'string' && row.slug.length <= 128
      && OUTCOMES.has(row.outcome) && typeof row.stale === 'boolean' && Number.isFinite(row.observedAt);
  }

  function stateFrom(raw) {
    var grants = Object.create(null);
    var overrides = [];
    var records = [];
    if (raw && raw.version === 1) {
      Object.entries(raw.grants || {}).slice(-MAX_ORIGINS).forEach(function (entry) {
        if (canonicalOrigin(entry[0]) && typeof entry[1] === 'string' && entry[1].length <= 64) {
          grants[entry[0]] = entry[1];
        }
      });
      if (Array.isArray(raw.records)) {
        records = raw.records.slice(-MAX_RECORDS).filter(validRecord).map(function (row) {
          return { origin: row.origin, slug: row.slug, outcome: row.outcome, stale: row.stale, observedAt: row.observedAt };
        });
      }
      if (Array.isArray(raw.overrides)) {
        overrides = raw.overrides.slice(-MAX_RECORDS).filter(function (row) {
          return row && canonicalOrigin(row.origin) && typeof row.slug === 'string' && row.slug.length <= 128
            && HASH.test(row.previous) && HASH.test(row.replacement);
        }).map(function (row) {
          return { origin: row.origin, slug: row.slug, previous: row.previous, replacement: row.replacement };
        });
      }
    }
    return { version: 1, grants: grants, records: records, overrides: overrides };
  }

  function createObserver(deps) {
    var lock = Promise.resolve();
    var replacements = deps.replacements || [];

    function withLock(fn) {
      var next = lock.then(fn);
      lock = next.catch(function () {});
      return next;
    }

    async function readState() {
      return stateFrom(await deps.read());
    }

    function reviewedRecipe(recipe) {
      if (!recipe || recipe.schemaVersion !== 3 || typeof recipe.id !== 'string' || recipe.id.length > 128
          || !canonicalOrigin(recipe.origin) || recipe.tenantFamily || !recipe.expectedShape) {
        return false;
      }
      var index = deps.getIndex();
      return !!(index && Array.isArray(index.recipes) && index.recipes.includes(recipe)
        && Array.isArray(index.descriptors) && index.descriptors.some(function (descriptor) {
          return descriptor.slug === recipe.id && descriptor.sideEffectClass === 'read';
        }));
    }

    function reviewedReplacement(recipe) {
      if (recipe.method !== 'POST') { return null; }
      var body = parsePersistedBody(recipe.request && recipe.request.body);
      if (!body) { return null; }
      var previous = body.extensions.persistedQuery.sha256Hash;
      return replacements.find(function (entry) {
        return entry.slug === recipe.id && entry.origin === recipe.origin && entry.path === recipe.endpoint
          && entry.operationName === body.operationName && entry.previous === previous
          && HASH.test(entry.replacement) && entry.replacement !== previous
          && typeof entry.query === 'string' && entry.query.length <= 16384;
      }) || null;
    }

    function canObserveRecipe(recipe) {
      return reviewedRecipe(recipe) && (recipe.method === 'GET' || reviewedReplacement(recipe));
    }

    function matchingSpec(recipe, origin, spec) {
      if (!spec || spec.schemaVersion !== 3 || origin !== recipe.origin || spec.origin !== origin
          || spec.method !== recipe.method || spec.followRedirects === true) { return false; }
      try {
        var url = new URL(spec.url);
        var pathPattern = recipe.endpoint.split(/\{\{[A-Za-z_][A-Za-z0-9_]{0,63}\}\}/)
          .map(function (part) { return part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }).join('[^/]*');
        return url.origin === origin && !url.hash && !url.username && !url.password
          && new RegExp('^' + pathPattern + '$').test(url.pathname);
      } catch (_err) { return false; }
    }

    async function eligibleOrigins() {
      var index = deps.getIndex();
      var origins = index && Array.isArray(index.recipes)
        ? Array.from(new Set(index.recipes.filter(canObserveRecipe).map(function (recipe) { return recipe.origin; })))
        : [];
      var permitted = await Promise.all(origins.map(deps.isSafeOrigin));
      return origins.filter(function (_origin, i) { return permitted[i]; }).sort();
    }

    async function getSettings() {
      var settings = await Promise.all([eligibleOrigins(), readState()]);
      var state = settings[1];
      return settings[0].map(function (origin) {
        var enabled = !!state.grants[origin];
        return {
          origin: origin,
          enabled: enabled,
          stale: enabled && state.records.some(function (row) { return row.origin === origin && row.stale; })
        };
      });
    }

    async function setEnabled(origin, enabled) {
      if (!canonicalOrigin(origin) || typeof enabled !== 'boolean') { return false; }
      return withLock(async function () {
        var state = await readState();
        if (enabled) {
          if (!(await eligibleOrigins()).includes(origin)
              || (!state.grants[origin] && Object.keys(state.grants).length >= MAX_ORIGINS)) { return false; }
          if (state.grants[origin]) { return true; }
          state.grants[origin] = deps.nextGrant();
        } else {
          delete state.grants[origin];
          state.records = state.records.filter(function (row) { return row.origin !== origin; });
          state.overrides = state.overrides.filter(function (row) { return row.origin !== origin; });
        }
        await deps.write(state);
        return true;
      });
    }

    async function stillGranted(state, lease) {
      return state.grants[lease.origin] === lease.grant && await deps.isSafeOrigin(lease.origin)
        && await deps.canInvoke(lease.origin);
    }

    async function verifyReplacement(contract, spec) {
      var body = parsePersistedBody(spec.body);
      var namedRead = /^\s*query\s+([A-Za-z_][A-Za-z0-9_]*)\b/.exec(contract.query);
      if (!namedRead || namedRead[1] !== contract.operationName || !body ||
          body.operationName !== contract.operationName ||
          body.extensions.persistedQuery.sha256Hash !== contract.previous ||
          (spec.extract && spec.extract !== '@') ||
          spec.url !== contract.origin + contract.path) { return false; }
      return await deps.hash(contract.query) === contract.replacement;
    }

    async function start(recipe, origin, spec) {
      if (!canObserveRecipe(recipe) || !matchingSpec(recipe, origin, spec)) { return null; }
      var state = await readState();
      var grant = state.grants[origin];
      if (!grant) { return null; }
      var lease = { origin: origin, grant: grant, slug: recipe.id, spec: spec, approved: null, active: spec };
      if (!await stillGranted(state, lease)) { return null; }
      var contract = reviewedReplacement(recipe);
      if (contract && await verifyReplacement(contract, spec)) {
        lease.approved = contract;
        if (state.overrides.some(function (row) {
          return row.origin === origin && row.slug === recipe.id &&
            row.previous === contract.previous && row.replacement === contract.replacement;
        })) {
          lease.active = replaceId(spec, contract.replacement);
        }
      }
      return lease;
    }

    function isHealthy(recipe, spec, result) {
      return !!(result && result.success === true && result.status >= 200 && result.status < 300
        && !result.redirected && !result.projectionMiss && !result.truncated
        && !(result.data && Array.isArray(result.data.errors) && result.data.errors.length)
        && responseOriginMatches(result, spec) && deps.expectedShapeExists(result.data, recipe.expectedShape));
    }

    function rejectedPersistedId(result, spec) {
      return !!(result && (result.status === 200 || result.status === 400)
        && !result.redirected && !result.truncated && responseOriginMatches(result, spec)
        && result.data && Array.isArray(result.data.errors)
        && result.data.errors.slice(0, 16).some(function (error) {
          return error && error.extensions && error.extensions.code === 'PERSISTED_QUERY_NOT_FOUND';
        }));
    }

    function outcome(recipe, spec, result) {
      if (isHealthy(recipe, spec, result)) { return 'healthy'; }
      if (!responseOriginMatches(result, spec) || result.redirected || result.truncated) { return 'unavailable'; }
      if (result.status === 410) { return 'retired'; }
      if (result.status === 429) { return 'rate-limited'; }
      if ((result.success && result.status >= 200 && result.status < 300) || rejectedPersistedId(result, spec)) {
        return 'shape-drift';
      }
      return 'unavailable';
    }

    function recordOutcome(state, lease, current) {
      var prior = state.records.find(function (row) { return row.origin === lease.origin && row.slug === lease.slug; });
      state.records = state.records.filter(function (row) { return row !== prior; });
      state.records.push({
        origin: lease.origin,
        slug: lease.slug,
        outcome: current,
        stale: current === 'shape-drift' || current === 'retired' || (current !== 'healthy' && !!(prior && prior.stale)),
        observedAt: deps.now()
      });
      state.records = state.records.slice(-MAX_RECORDS);
    }

    async function storeOutcome(lease, current, replacement, rejectedActiveId) {
      return withLock(async function () {
        var state = await readState();
        if (!await stillGranted(state, lease)) { return false; }
        recordOutcome(state, lease, current);
        if (replacement || rejectedActiveId) {
          state.overrides = state.overrides.filter(function (row) {
            return row.origin !== lease.origin || row.slug !== lease.slug;
          });
        }
        if (replacement) {
          state.overrides.push({
            slug: lease.slug, origin: lease.origin, previous: replacement.previous, replacement: replacement.replacement
          });
          state.overrides = state.overrides.slice(-MAX_RECORDS);
        }
        await deps.write(state);
        return true;
      });
    }

    async function run(recipe, origin, spec, execute) {
      var lease = await start(recipe, origin, spec).catch(function () { return null; });
      if (!lease) { return execute(spec); }
      var result = await execute(lease.active);
      var rejected = lease.approved && rejectedPersistedId(result, lease.active);
      var retryAllowed = rejected && lease.active === spec && await readState().then(function (state) {
        return stillGranted(state, lease);
      }).catch(function () { return false; });
      if (retryAllowed) {
        var candidate = replaceId(spec, lease.approved.replacement);
        // This can only repeat the current user-authorized read with the reviewed ID.
        // No discovery, arbitrary response-derived identifiers, or background requests.
        var proof = await Promise.resolve().then(function () { return execute(candidate); })
          .catch(function () { return null; });
        if (isHealthy(recipe, candidate, proof) &&
            await storeOutcome(lease, 'healthy', lease.approved, false).catch(function () { return false; })) {
          return proof;
        }
      }
      await storeOutcome(lease, outcome(recipe, lease.active, result), null, rejected && lease.active !== spec)
        .catch(function () {});
      return result;
    }

    return { getSettings: getSettings, setEnabled: setEnabled, run: run };
  }

  var observer = createObserver({
    replacements: reviewedReplacements,
    getIndex: function () { return global.FsbRecipeIndex; },
    read: async function () {
      var stored = await global.chrome.storage.local.get(STORAGE_KEY);
      return stored && stored[STORAGE_KEY];
    },
    write: async function (state) {
      await global.chrome.storage.local.set({ [STORAGE_KEY]: state });
    },
    now: function () { return Date.now(); },
    nextGrant: function () { return global.crypto.randomUUID(); },
    isSafeOrigin: async function (origin) {
      var denylist = global.FsbServiceDenylist;
      if (!denylist || typeof denylist.load !== 'function' || typeof denylist.classify !== 'function'
          || typeof denylist.hasLoadedPolicy !== 'function') { return false; }
      await denylist.load();
      if (!denylist.hasLoadedPolicy()) { return false; }
      var policy = denylist.classify(origin);
      return !!policy && policy.denied === false && policy.sensitive === false;
    },
    canInvoke: async function (origin) {
      var store = global.FsbConsentPolicyStore;
      return !!store && store.getConsentForOrigin(await store.readPolicies(), origin).mode === 'auto';
    },
    expectedShapeExists: function (data, shape) {
      if (!data || typeof data !== 'object') { return false; }
      var interpreter = global.FsbCapabilityInterpreter;
      var engine = interpreter && interpreter.getFSBJmespath();
      if (!engine || typeof engine.search !== 'function') { return false; }
      try {
        var value = engine.search(data, shape);
        return value !== undefined && value !== null && value !== false;
      } catch (_err) { return false; }
    },
    hash: async function (query) {
      var bytes = new Uint8Array(await global.crypto.subtle.digest('SHA-256', new TextEncoder().encode(query)));
      return Array.from(bytes, function (byte) { return byte.toString(16).padStart(2, '0'); }).join('');
    }
  });

  global.FsbCapabilityObservation = observer;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { STORAGE_KEY: STORAGE_KEY, createObserver: createObserver };
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
