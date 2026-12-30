'use strict';

const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const test = require('node:test');
const { createObserver } = require('../extension/utils/capability-observation.js');

const origin = 'https://catalog.test';
const readRecipe = {
  schemaVersion: 3, id: 'catalog.list', origin, method: 'GET', endpoint: '/v3/items', expectedShape: 'items'
};
const readSpec = { schemaVersion: 3, origin, method: 'GET', url: origin + '/v3/items?operand=private-filter' };

function result(spec, status, data, extras) {
  return { success: true, status, finalUrl: spec.url, data, ...extras };
}

function digest(value) {
  return createHash('sha256').update(value).digest('hex');
}

function setup(recipe = readRecipe, options = {}) {
  let state;
  let nextGrant = 0;
  const cloned = value => value === undefined ? undefined : structuredClone(value);
  const observer = createObserver({
    replacements: options.replacements,
    getIndex: () => ({ recipes: [recipe], descriptors: [{ slug: recipe.id, sideEffectClass: options.sideEffectClass || 'read' }] }),
    read: async () => cloned(state),
    write: async value => { state = cloned(value); },
    nextGrant: () => String(++nextGrant),
    now: () => 1000,
    expectedShapeExists: (data, shape) => Array.isArray(data?.[shape]),
    hash: async value => digest(value),
    isSafeOrigin: async value => value === origin && (!options.sensitive || !options.sensitive()),
    canInvoke: async () => !options.blocked || !options.blocked()
  });
  return { observer, state: () => state };
}

test('observation is opt-in and retains only recognized status metadata', async () => {
  const { observer, state } = setup();
  const body = { items: [{ name: 'private-record' }], user: 'private-account' };
  const out = result(readSpec, 200, body, { headers: { 'set-cookie': 'private-header' } });
  const execute = async () => out;
  assert.strictEqual(await observer.run(readRecipe, origin, readSpec, execute), out);
  assert.equal(state(), undefined);
  assert.deepEqual(await observer.getSettings(), [{ origin, enabled: false, stale: false }]);
  assert.equal(await observer.setEnabled(origin + '/v3/items', true), false);
  assert.equal(await observer.setEnabled(origin, true), true);
  assert.strictEqual(await observer.run(readRecipe, origin, readSpec, execute), out);
  assert.deepEqual(state().records, [
    { origin, slug: 'catalog.list', outcome: 'healthy', stale: false, observedAt: 1000 }
  ]);
  assert.doesNotMatch(JSON.stringify(state()), /private-|\/v3\/items/);
});

test('learned lookalikes, other paths, and sensitive origins never produce observations', async () => {
  let sensitive = true;
  const { observer, state } = setup(readRecipe, { sensitive: () => sensitive });
  assert.deepEqual(await observer.getSettings(), []);
  assert.equal(await observer.setEnabled(origin, true), false);
  sensitive = false;
  await observer.setEnabled(origin, true);
  await observer.run({ ...readRecipe }, origin, readSpec, async spec => result(spec, 200, { items: [] }));
  await observer.run(readRecipe, origin, { ...readSpec, url: origin + '/other' }, async spec => result(spec, 200, { items: [] }));
  await observer.run(readRecipe, origin, { ...readSpec, method: 'POST' }, async spec => result(spec, 200, { items: [] }));
  sensitive = true;
  await observer.run(readRecipe, origin, readSpec, async spec => result(spec, 200, { items: [] }));
  assert.deepEqual(await observer.getSettings(), []);
  assert.deepEqual(state().records, []);

  const write = setup(readRecipe, { sideEffectClass: 'write' });
  assert.equal(await write.observer.setEnabled(origin, true), false);
});

test('shape drift is sticky through throttling and clears after a healthy read', async () => {
  const { observer, state } = setup();
  await observer.setEnabled(origin, true);
  await observer.run(readRecipe, origin, readSpec, async spec => result(spec, 200, { changed: [] }, { projectionMiss: true }));
  assert.equal(state().records[0].outcome, 'shape-drift');
  assert.equal((await observer.getSettings())[0].stale, true);
  await observer.run(readRecipe, origin, readSpec, async spec => result(spec, 429, {}));
  assert.equal(state().records[0].outcome, 'rate-limited');
  assert.equal((await observer.getSettings())[0].stale, true);
  await observer.run(readRecipe, origin, readSpec, async spec => result(spec, 200, { items: [] }));
  assert.equal((await observer.getSettings())[0].stale, false);
  await observer.setEnabled(origin, false);
  assert.deepEqual(state().records, []);
});

test('revocation even if re-enabled drops an in-flight reading', async () => {
  const { observer, state } = setup();
  await observer.setEnabled(origin, true);
  let entered;
  const started = new Promise(resolve => { entered = resolve; });
  let finish;
  const pending = new Promise(resolve => { finish = resolve; });
  const invocation = observer.run(readRecipe, origin, readSpec, async () => {
    entered();
    return pending;
  });
  await started;
  await observer.setEnabled(origin, false);
  await observer.setEnabled(origin, true);
  finish(result(readSpec, 200, { items: [] }));
  await invocation;
  assert.deepEqual(state().records, []);
});

test('a change to normal origin consent prevents a late observation write', async () => {
  let blocked = false;
  const { observer, state } = setup(readRecipe, { blocked: () => blocked });
  await observer.setEnabled(origin, true);
  await observer.run(readRecipe, origin, readSpec, async spec => {
    blocked = true;
    return result(spec, 200, { items: [] });
  });
  assert.deepEqual(state().records, []);
});

const query = 'query ReviewList { items { label } }';
const replacement = digest(query);
const previous = digest('query ReviewList { items { name } }');
const persisted = {
  operationName: 'ReviewList',
  extensions: { persistedQuery: { version: 1, sha256Hash: previous } }
};
const post = {
  schemaVersion: 3, id: 'catalog.reviewed-list', origin, method: 'POST', endpoint: '/v3/query',
  expectedShape: 'items', request: { body: persisted }
};
const bound = {
  schemaVersion: 3, method: 'POST', url: origin + post.endpoint, origin,
  body: JSON.stringify({ ...persisted, variables: { term: 'private-input' } })
};
const review = { slug: post.id, origin, path: post.endpoint, operationName: 'ReviewList', query, previous, replacement };
const rejected = spec => result(spec, 200, { errors: [{ extensions: { code: 'PERSISTED_QUERY_NOT_FOUND' } }] });

test('only a reviewed scalar proved by a fresh response replaces a persisted ID locally', async () => {
  const { observer, state } = setup(post, { replacements: [review] });
  await observer.setEnabled(origin, true);
  const specs = [];
  const actual = await observer.run(post, origin, bound, async spec => {
    specs.push(spec);
    if (spec === bound) return rejected(spec);
    return result(spec, 200, { items: [{ id: 'private-result' }] });
  });
  assert.equal(actual.data.items.length, 1);
  assert.equal(specs.length, 2);
  assert.deepEqual(specs[1], { ...bound, body: bound.body.replace(previous, replacement) });
  assert.deepEqual(state().overrides, [{ slug: post.id, origin, previous, replacement }]);
  assert.doesNotMatch(JSON.stringify(state()), /private-|\/v3\/query|ReviewList/);
  const next = [];
  await observer.run(post, origin, bound, async spec => {
    next.push(spec);
    return result(spec, 200, { items: [] });
  });
  assert.deepEqual(next, [specs[1]]);
  await observer.setEnabled(origin, false);
  assert.deepEqual(state().overrides, []);
});

test('unreviewed, mismatched, or unvalidated ID replacements cannot become active', async () => {
  const unreviewed = setup(post);
  assert.equal(await unreviewed.observer.setEnabled(origin, true), false);
  const wrongDigest = setup(post, { replacements: [{ ...review, replacement: 'f'.repeat(64) }] });
  await wrongDigest.observer.setEnabled(origin, true);
  let calls = 0;
  await wrongDigest.observer.run(post, origin, bound, async spec => {
    calls++;
    return rejected(spec);
  });
  assert.equal(calls, 1);
  assert.deepEqual(wrongDigest.state().overrides, []);

  const failed = setup(post, { replacements: [review] });
  await failed.observer.setEnabled(origin, true);
  const actual = await failed.observer.run(post, origin, bound, async spec => {
    if (spec === bound) return rejected(spec);
    return result(spec, 200, { items: [] }, { finalUrl: 'https://other.test/v3/query' });
  });
  assert.equal(actual.data.errors[0].extensions.code, 'PERSISTED_QUERY_NOT_FOUND');
  assert.deepEqual(failed.state().overrides, []);
  assert.equal(failed.state().records[0].stale, true);
});

test('the normal router records an allowed recipe and skips an invocation denied by consent', async () => {
  const { observer, state } = setup();
  const { invoke } = require('../extension/utils/capability-router.js');
  let allowed = false;
  let requests = 0;
  const globals = {
    FsbCapabilityObservation: observer,
    FsbRecipeIndex: { recipes: [readRecipe] },
    FsbCapabilityCatalog: { resolve: () => ({ tier: 'T1b', recipe: readRecipe }) },
    FsbConsentGate: {
      evaluate: async () => allowed
        ? { decision: 'allow', method: 'GET', sideEffectClass: 'read' }
        : { decision: 'off', error: { success: false, code: 'RECIPE_CONSENT_REQUIRED' } }
    },
    FsbCapabilityInterpreter: { interpretRecipe: () => ({ success: true, spec: readSpec }) },
    FsbCapabilityFetch: {
      executeBoundSpec: async (spec, tabId) => {
        assert.equal(tabId, 17);
        requests++;
        return result(spec, 200, { items: [] });
      }
    }
  };
  const originals = Object.fromEntries(Object.keys(globals).map(key => [key, global[key]]));
  Object.assign(global, globals);
  try {
    await observer.setEnabled(origin, true);
    assert.equal((await invoke(readRecipe.id, {}, { origin, tabId: 17 })).code, 'RECIPE_CONSENT_REQUIRED');
    assert.equal(requests, 0);
    assert.deepEqual(state().records, []);
    allowed = true;
    assert.equal((await invoke(readRecipe.id, {}, { origin, tabId: 17 })).tier, 'T1b');
    assert.equal(requests, 1);
    assert.equal(state().records[0].outcome, 'healthy');
  } finally {
    for (const [key, value] of Object.entries(originals)) {
      if (value === undefined) delete global[key];
      else global[key] = value;
    }
  }
});
