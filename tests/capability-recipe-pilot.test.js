'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');
const wikipedia = require('../catalog/recipes/pilot/wikipedia.get_article_sections.json');
const jira = require('../catalog/recipes/pilot/jira.search_issues.json');
const wikipediaHandler = require('../extension/catalog/handlers/wikipedia.js')[wikipedia.id];
const jiraHandler = require('../extension/catalog/handlers/jira.js')[jira.id];
const { executeBoundSpec } = require('../extension/utils/capability-fetch.js');
const { interpretRecipe } = require('../extension/utils/capability-interpreter.js');
const { classifyRecipeBroken } = require('../extension/utils/capability-rot-detector.js');
const compiler = import('../scripts/capability-recipe-compile.mjs');
const cohortGuide = import('../scripts/generate-capability-cohorts.mjs');

globalThis.jmespath = require('../extension/lib/jmespath.min.js');

const wikiArgs = { title: 'Walking & cycling / routes' };
const wikiResponse = {
  parse: { title: wikiArgs.title, sections: [{ index: '1', line: 'Equipment', anchor: 'Equipment' }] }
};
const jiraOrigin = 'https://sample-team.atlassian.net';
const jiraArgs = { jql: 'project = DEMO AND text ~ "a & b"' };
const jiraFirstPage = { issues: [{ key: 'DEMO-101' }], nextPageToken: 'page+2/=' };
const jiraSecondPage = { issues: [{ key: 'DEMO-102' }], isLast: true };

async function replayPair(recipe, handler, args, payload, origin = recipe.origin, http = {}) {
  const tabId = 7;
  const requests = [];
  const worlds = [];
  const original = { fetch: globalThis.fetch, chrome: globalThis.chrome, location: globalThis.location };
  globalThis.location = { origin };
  globalThis.fetch = async (url, init) => {
    const { method, headers, credentials, body, redirect, mode } = init;
    const normalized = Object.fromEntries(Object.entries(headers).map(([name, value]) => [name.toLowerCase(), value]));
    requests.push({ url, method, headers: normalized, credentials, body, redirect, mode });
    const response = new Response(http.body ?? JSON.stringify(payload), {
      status: http.status,
      headers: { 'Content-Type': 'application/json', ...http.headers }
    });
    Object.defineProperty(response, 'url', { value: url });
    return response;
  };
  globalThis.chrome = {
    tabs: { get: async id => {
      assert.equal(id, tabId);
      return { id, url: origin + '/current-tab' };
    } },
    scripting: { executeScript: async ({ world, target, func, args: scriptArgs }) => {
      assert.equal(target.tabId, tabId);
      worlds.push(world);
      return [{ result: await func(...scriptArgs) }];
    } }
  };
  try {
    const legacy = await handler.handle(args, { origin, tabId, url: origin + '/current-tab', executeBoundSpec });
    const bound = interpretRecipe(recipe, args, { trustedProvenance: 'bundled', tabOrigin: origin });
    assert.equal(bound.success, true, JSON.stringify(bound));
    const migrated = await executeBoundSpec(bound.spec, tabId);

    // The v3 transport additionally pins the origin. The data sent to the
    // vendor and the existing cookie policy must otherwise match exactly.
    assert.deepEqual(worlds, ['MAIN', 'ISOLATED']);
    assert.equal(requests.length, 2);
    const [previous, current] = requests;
    assert.equal(current.mode, 'same-origin');
    assert.equal(current.credentials, 'include');
    assert.equal(new URL(current.url).origin, origin);
    assert.deepEqual(current, { ...previous, mode: 'same-origin' });

    const verdict = classifyRecipeBroken(migrated, recipe);
    assert.equal(!verdict.code, legacy.success, recipe.id + ' response parity for ' + JSON.stringify(payload)
      + ' (' + (legacy.reason || legacy.code || 'legacy success') + ', ' + (verdict.code || 'recipe success') + ')');
    if (legacy.success) {
      if (Object.hasOwn(legacy, 'finalUrl')) assert.equal(migrated.finalUrl, legacy.finalUrl);
      if (Object.hasOwn(legacy, 'status')) assert.equal(migrated.status, legacy.status);
      assert.deepEqual(migrated.data, legacy.data);
    }
    return { legacy, migrated, request: current };
  } finally {
    for (const [name, value] of Object.entries(original)) {
      if (value === undefined) { delete globalThis[name]; }
      else { globalThis[name] = value; }
    }
  }
}

test('both checked-in pilot recipes can be reproduced from the shipped handlers', async () => {
  const { compileReadCandidate } = await compiler;
  for (const [recipe, handler] of [[wikipedia, wikipediaHandler], [jira, jiraHandler]]) {
    const { expectedShape, extract, pagination, tenantFamily } = recipe;
    const result = await compileReadCandidate(recipe.id, handler, {
      origin: recipe.origin, tenantFamily, expectedShape, extract, pagination
    });
    assert.equal(result.status, 'candidate', result.reason);
    assert.deepEqual(result.recipe, recipe);
  }
});

test('the compiler rejects a segment binding that changes a slash-delimited project slug', async () => {
  const { compileReadCandidate } = await compiler;
  const handler = require('../catalog/handlers/circleci.js')['circleci.get_project'];
  const result = await compileReadCandidate('circleci.get_project', handler);
  assert.equal(result.reason, 'request-parity');
});

test('the JSON compiler leaves document bootstraps and raw text reads for an adapter', async () => {
  const { compileReadCandidate } = await compiler;
  for (const slug of ['mongodb.get_current_user', 'gitlab.get_job_log']) {
    const app = slug.split('.')[0];
    const handler = require('../catalog/handlers/' + app + '.js')[slug];
    const result = await compileReadCandidate(slug, handler);
    assert.equal(result.reason, 'requires-non-json-response-adapter', slug);
  }
});

test('Wikipedia article sections preserve the escaped request and the full response', async () => {
  await compiler;
  const { migrated, request } = await replayPair(wikipedia, wikipediaHandler, wikiArgs, wikiResponse);
  assert.equal(new URL(request.url).searchParams.get('page'), wikiArgs.title);
  assert.deepEqual(migrated.data, wikiResponse);
});

test('Jira consumes the exact cursor returned by page one', async () => {
  await compiler;
  const first = await replayPair(jira, jiraHandler, jiraArgs, jiraFirstPage, jiraOrigin);
  const firstQuery = new URL(first.request.url).searchParams;
  assert.equal(firstQuery.get('maxResults'), '20');
  assert.equal(firstQuery.has('nextPageToken'), false);
  assert.equal(first.migrated.data.is_last, false);
  assert.equal(first.migrated.nextCursor, jiraFirstPage.nextPageToken);
  assert.equal(first.migrated.nextCursor, first.legacy.data.next_page_token);

  const second = await replayPair(jira, jiraHandler, {
    ...jiraArgs, max_results: 15, next_page_token: first.migrated.nextCursor
  }, jiraSecondPage, jiraOrigin);
  const secondQuery = new URL(second.request.url).searchParams;
  assert.equal(secondQuery.get('maxResults'), '15');
  assert.equal(secondQuery.get('nextPageToken'), jiraFirstPage.nextPageToken);
  assert.equal(second.migrated.data.is_last, true);
  assert.equal(second.migrated.nextCursor, null);
});

test('Jira normalizes absent, empty and non-string tokens while preserving an explicit false last-page flag', async () => {
  await compiler;
  const cases = [
    [{ issues: [], isLast: false }, false],
    [{ issues: [], nextPageToken: '' }, true],
    [{ issues: [], nextPageToken: ['not-a-token'], isLast: 'false' }, true],
    [{ issues: [], nextPageToken: 12 }, true]
  ];
  for (const [payload, isLast] of cases) {
    const { migrated } = await replayPair(jira, jiraHandler, jiraArgs, payload, jiraOrigin);
    assert.equal(migrated.data.next_page_token, null);
    assert.equal(migrated.data.is_last, isLast);
    assert.equal(migrated.nextCursor, null);
  }
  const oversizeToken = 'x'.repeat(jira.params.properties.next_page_token.maxLength + 1);
  const { migrated } = await replayPair(jira, jiraHandler, jiraArgs, {
    issues: [], nextPageToken: oversizeToken
  }, jiraOrigin);
  assert.equal(migrated.nextCursor, null);
});

test('pilot shape checks reject misleading vendor success envelopes', async () => {
  await compiler;
  for (const payload of [{}, { parse: {}, error: { code: 'missingtitle' } }]) {
    const { legacy } = await replayPair(wikipedia, wikipediaHandler, wikiArgs, payload);
    assert.equal(legacy.success, false);
  }
  for (const payload of [{ issues: {} }, { issues: [], errorMessages: ['Rejected'] }, ['invalid']]) {
    const { legacy } = await replayPair(jira, jiraHandler, jiraArgs, payload, jiraOrigin);
    assert.equal(legacy.success, false);
  }
});

test('reviewed cohorts preserve handler requests and results with optional input present and absent', async () => {
  const { sampleReadArguments, compileReadCandidate } = await compiler;
  const { cohortCases } = await cohortGuide;
  const migration = require('../catalog/recipe-migration.json');
  const operations = new Set(migration.cohorts.flatMap(cohort => cohort.operations));
  for (const { slug, handler, options, payloads } of cohortCases()) {
    assert.ok(operations.has(slug), slug + ' is included in its reviewed cohort');
    const recipe = require('../catalog/recipes/cohorts/' + slug + '.json');
    const generated = await compileReadCandidate(slug, handler, options);
    assert.deepEqual(generated.recipe, recipe, slug + ' has reproducible request bindings');
    const argsSamples = sampleReadArguments(handler.params);
    for (const key of options.emptyAsMissing || []) argsSamples.push({ ...argsSamples[0], [key]: '' });
    for (const args of argsSamples) {
      for (const payload of payloads) {
        const { legacy } = await replayPair(recipe, handler, args, payload);
        assert.equal(legacy.success, true, slug + ' honors its valid response contract');
      }
      const invalid = await replayPair(recipe, handler, args, { error: 'invalid fixture response' });
      assert.equal(invalid.legacy.success, false, slug + ' rejects a vendor error object');
      if (recipe.responseShape && !Array.isArray(payloads[0])) {
        const error = await replayPair(recipe, handler, args, { ...payloads[0], error: 'invalid fixture response' });
        assert.equal(error.legacy.success, false, slug + ' rejects an error alongside otherwise valid data');
        assert.equal(error.migrated.success, false);
        assert.equal(error.migrated.data, undefined);
        assert.equal(error.migrated.text, undefined);
      }
      if (slug.startsWith('wikipedia.') && !Array.isArray(payloads[0])) {
        const error = await replayPair(recipe, handler, args, { ...payloads[0], error: { code: 'missingtitle' } });
        assert.equal(error.legacy.success, false, slug + ' rejects an error alongside otherwise valid data');
      }
      if (recipe.tenantFamily) {
        const tenant = 'https://other-fixture-team.' + recipe.tenantFamily;
        await replayPair(recipe, handler, args, payloads[0], tenant);
      }
    }
  }
});

test('Zendesk recipes bind to the selected tenant origin and reject unrelated tab origins', async () => {
  await compiler;
  const recipe = require('../catalog/recipes/cohorts/zendesk.get_ticket.json');
  const options = { trustedProvenance: 'bundled' };
  const tabOrigin = 'https://fixture-tenant.zendesk.com';
  const args = { ticket_id: 314 };
  const valid = interpretRecipe(recipe, args, { ...options, tabOrigin });
  assert.equal(valid.spec.url, tabOrigin + '/api/v2/tickets/314.json');
  for (const invalid of ['https://fakezendesk.com', 'https://fixture.zendesk.com.example.test',
    'http://fixture.zendesk.com', 'https://user@fixture.zendesk.com', 'https://fixture.zendesk.com/path']) {
    const out = interpretRecipe(recipe, args, { ...options, tabOrigin: invalid });
    assert.equal(out.code, 'RECIPE_ORIGIN_MISMATCH', invalid);
  }
});

test('normalized reads suppress raw error bodies while preserving transport outcomes', async () => {
  await compiler;
  const recipe = require('../catalog/recipes/cohorts/zendesk.get_current_user.json');
  const handler = require('../catalog/handlers/zendesk.js')[recipe.id];
  const html = await replayPair(recipe, handler, {}, null, recipe.origin, {
    body: '<html>Sign in</html>', headers: { 'Content-Type': 'text/html' }
  });
  assert.equal(html.migrated.success, false);
  assert.equal(html.migrated.text, undefined);
  assert.equal(classifyRecipeBroken(html.migrated, recipe).broken, false);

  const limited = await replayPair(recipe, handler, {}, { error: 'rate limited' }, recipe.origin, {
    status: 429, headers: { 'Retry-After': '2' }
  });
  const verdict = classifyRecipeBroken(limited.migrated, recipe);
  assert.equal(verdict.status, 429);
  assert.equal(verdict.retryAfterMs, 2000);
  assert.equal(limited.migrated.data, undefined);
  assert.equal(limited.migrated.text, undefined);
});

test('Reddit subscription pagination preserves opaque cursors and treats a blank cursor as the first page', async () => {
  await compiler;
  const recipe = require('../catalog/recipes/cohorts/reddit.list_subscriptions.json');
  const handler = require('../catalog/handlers/reddit.js')[recipe.id];
  const first = await replayPair(recipe, handler, { limit: 1, after: '' }, {
    data: { children: [{ data: { display_name: 'fixture-one' } }], after: 't5_fixture+2/=' }
  });
  assert.equal(new URL(first.request.url).searchParams.has('after'), false);
  assert.equal(first.migrated.nextCursor, first.legacy.data.after);
  const second = await replayPair(recipe, handler, { limit: 1, after: first.migrated.nextCursor }, {
    data: { children: [{ data: { display_name: 'fixture-two' } }], after: null }
  });
  assert.equal(new URL(second.request.url).searchParams.get('after'), 't5_fixture+2/=');
  assert.equal(second.migrated.nextCursor, null);
});

test('Asana project listing binds a first-page cursor on the next request', async () => {
  await compiler;
  const recipe = require('../catalog/recipes/cohorts/asana.list_projects.json');
  const handler = require('../catalog/handlers/asana.js')[recipe.id];
  const args = { workspace_gid: '203', limit: 1 };
  const first = await replayPair(recipe, handler, args, {
    data: [{ gid: '101' }], next_page: { offset: 'after+1/=' }
  });
  assert.equal(first.migrated.nextCursor, 'after+1/=');
  const second = await replayPair(recipe, handler, { ...args, offset: first.migrated.nextCursor }, {
    data: [{ gid: '102' }], next_page: null
  });
  assert.equal(new URL(second.request.url).searchParams.get('offset'), first.migrated.nextCursor);
  assert.equal(second.migrated.nextCursor, null);
});

test('each page-read recipe preserves its existing bound action and result', async () => {
  const { compilePageReadCandidate } = await compiler;
  const { pageReadCohortCases } = await cohortGuide;
  const migration = require('../catalog/recipe-migration.json');
  const operations = new Set(migration.cohorts.flatMap(cohort => cohort.operations));
  for (const { slug, handler } of pageReadCohortCases()) {
    assert.ok(operations.has(slug));
    const recipe = require('../catalog/recipes/cohorts/' + slug + '.json');
    const result = await compilePageReadCandidate(slug, handler);
    assert.equal(result.status, 'candidate', slug + ': ' + result.reason);
    assert.deepEqual(result.recipe, recipe);
  }
});

test('bundled page reads invoke only the reviewed action on the selected origin', async () => {
  await compiler;
  const recipe = require('../catalog/recipes/cohorts/glama.get_current_user.json');
  const catalog = require('../extension/utils/capability-catalog.js');
  require('../catalog/handlers/glama.js');
  catalog.seedHeadHandlers();
  const original = { index: globalThis.FsbRecipeIndex, fetch: globalThis.FsbCapabilityFetch };
  const opts = { trustedProvenance: 'bundled', tabOrigin: recipe.origin };
  assert.equal(interpretRecipe(recipe, {}).code, 'RECIPE_SIGNATURE_INVALID');
  assert.equal(interpretRecipe({ ...recipe, request: { query: {} } }, {}, opts).code, 'RECIPE_SCHEMA_INVALID');
  const wrongAction = { ...recipe, pageRead: { namespace: 'glama', action: 'list_projects' } };
  assert.equal(interpretRecipe(wrongAction, {}, opts).code, 'RECIPE_SCHEMA_INVALID');
  try {
    globalThis.FsbRecipeIndex = { migration: require('../catalog/recipe-migration.json'), recipes: [recipe] };
    let calls = 0;
    globalThis.FsbCapabilityFetch = {
      executeBoundSpec: async () => assert.fail('Unexpected HTTP transport'),
      executeBoundPageRead: async (request, tabId) => {
        calls++;
        assert.equal(tabId, 43);
        assert.deepEqual(structuredClone(request), {
          origin: recipe.origin, namespace: 'glama', action: 'get_current_user', args: {}
        });
        return { success: true, data: { user: { id: 'fixture' } } };
      }
    };
    const { invoke } = require('../extension/utils/capability-router.js');
    const reply = await invoke(recipe.id, {}, { origin: recipe.origin, tabId: 43 });
    assert.deepEqual(reply, { success: true, tier: 'T1b', data: { user: { id: 'fixture' } } });
    const wrongOrigin = await invoke(recipe.id, {}, { origin: 'https://other.example', tabId: 43 });
    assert.equal(wrongOrigin.code, 'RECIPE_ORIGIN_MISMATCH');
    assert.equal(calls, 1);
  } finally {
    if (original.index === undefined) delete globalThis.FsbRecipeIndex;
    else globalThis.FsbRecipeIndex = original.index;
    globalThis.FsbCapabilityFetch = original.fetch;
  }
});

test('reviewed New Relic POST is classified as a read and retains request and result parity', async () => {
  await compiler;
  const recipe = require('../catalog/recipes/cohorts/newrelic.get_organization.json');
  const handler = require('../catalog/handlers/newrelic.js')[recipe.id];
  const catalog = require('../extension/utils/capability-catalog.js');
  const previousIndex = globalThis.FsbRecipeIndex;
  const previousCatalog = globalThis.FsbCapabilityCatalog;
  const previousFetch = globalThis.FsbCapabilityFetch;
  try {
    globalThis.FsbRecipeIndex = {
      migration: require('../catalog/recipe-migration.json'),
      recipes: [recipe]
    };
    catalog.seedHeadHandlers();
    const entry = catalog.resolve(recipe.id, recipe.origin);
    assert.equal(entry.tier, 'T1b');
    assert.equal(entry.postRead, true);
    const { FsbConsentGate, invoke } = require('../extension/utils/capability-router.js');
    const consent = await FsbConsentGate.evaluate({ slug: recipe.id, origin: recipe.origin, entry });
    assert.equal(consent.sideEffectClass, 'read');
    assert.equal(consent.method, 'POST');
    const { legacy } = await replayPair(recipe, handler, {}, {
      data: { actor: { organization: { id: 'fixture', name: 'Fixture' } } }
    });
    assert.equal(legacy.success, true);

    const altered = {
      ...recipe,
      request: { ...recipe.request, graphql: { ...recipe.request.graphql, query: 'query Another { actor { organization { id } } }' } }
    };
    assert.equal(catalog.isReviewedPostRead(altered), false);
    assert.equal(catalog.isReviewedPostRead({ ...recipe, origin: 'https://other.example' }), false);
    assert.equal(catalog.resolve(recipe.id, recipe.origin).legacyHandler.handler, handler);

    let requests = 0;
    globalThis.FsbCapabilityFetch = { executeBoundSpec: async () => {
      requests++;
      return { success: true, status: 200, data: { errors: [] }, projectionMiss: true };
    } };
    const invalidResponse = await invoke(recipe.id, {}, { origin: recipe.origin, tabId: 1 });
    assert.equal(invalidResponse.code, 'RECIPE_RESPONSE_SHAPE_INVALID');
    assert.equal(requests, 1);
    globalThis.FsbCapabilityCatalog = {
      ...catalog,
      resolve: () => ({ ...entry, recipe: altered })
    };
    globalThis.FsbRecipeIndex.recipes.push(altered);
    const unapproved = await invoke(recipe.id, {}, { origin: recipe.origin, tabId: 1 });
    assert.equal(unapproved.code, 'RECIPE_CONSENT_REQUIRED');
    assert.equal(requests, 1);
  } finally {
    if (previousIndex === undefined) delete globalThis.FsbRecipeIndex;
    else globalThis.FsbRecipeIndex = previousIndex;
    globalThis.FsbCapabilityCatalog = previousCatalog;
    globalThis.FsbCapabilityFetch = previousFetch;
  }
});

test('one cohort switch restores its existing handlers while leaving the other cohorts selected', () => {
  const catalog = require('../extension/utils/capability-catalog.js');
  const asana = require('../catalog/handlers/asana.js');
  require('../catalog/handlers/netlify.js');
  catalog.seedHeadHandlers();
  const previous = globalThis.FsbRecipeIndex;
  try {
    const bundle = require('../extension/catalog/recipe-index.generated.js');
    const migration = structuredClone(bundle.migration);
    globalThis.FsbRecipeIndex = { ...bundle, migration };
    assert.equal(catalog.resolve('asana.list_projects', asana['asana.list_projects'].origin).tier, 'T1b');
    migration.cohorts.find(cohort => cohort.id === 'asana-reads').enabled = false;
    const rolledBack = catalog.resolve('asana.list_projects', asana['asana.list_projects'].origin);
    assert.equal(rolledBack.tier, 'T1a');
    assert.equal(rolledBack.handler, asana['asana.list_projects']);
    assert.equal(catalog.resolve('netlify.list_accounts', 'https://app.netlify.com').tier, 'T1b');
  } finally {
    if (previous === undefined) delete globalThis.FsbRecipeIndex;
    else globalThis.FsbRecipeIndex = previous;
  }
});
