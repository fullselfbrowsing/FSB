'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');
const wikipedia = require('../catalog/recipes/pilot/wikipedia.get_article_sections.json');
const jira = require('../catalog/recipes/pilot/jira.search_issues.json');
const wikipediaHandler = require('../extension/catalog/handlers/wikipedia.js')[wikipedia.id];
const jiraHandler = require('../extension/catalog/handlers/jira.js')[jira.id];
const { capabilityFetchInPage, executeBoundSpec } = require('../extension/utils/capability-fetch.js');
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
const posthogProject = 42;
const posthogOrganization = 'a07e230e-86c3-43ca-8f11-06334ce819c1';
const posthogContextHtml = '<script>' + JSON.stringify({
  current_team: { id: posthogProject },
  current_project: { organization_id: posthogOrganization },
  other_account_metadata: 'internal fixture data'
}) + '</script>';
const dashboardFixtures = {
  stripe: {
    path: '/acct_FixtureMerchant/test/payments',
    document: { session_api_key: 'fixture-stripe-session', csrf_token: 'fixture-stripe-csrf',
      merchant: { id: 'acct_FixtureMerchant' }, STRIPE_VERSION: '2025-06-30.basil' }
  },
  cloudflare: {
    path: '/0123456789abcdef0123456789abcdef/example.test',
    document: { bootstrap: { atok: 'fixture-cloudflare-atok' } }
  },
  tumblr: {
    path: '/dashboard',
    scriptId: '___INITIAL_STATE___',
    document: { apiFetchStore: { API_TOKEN: 'fixture-tumblr-token' }, csrfToken: 'fixture-tumblr-csrf' }
  }
};
const linearOrigin = 'https://linear.app';
const linearApi = 'https://client-api.linear.app';
const linearStorage = {
  ApplicationStore: JSON.stringify({
    currentUserAccountId: 'fixture-account',
    currentUserId: 'fixture-user',
    userAccounts: { 'fixture-account': { users: [{ organization: { id: 'fixture-org' } }] } },
    unrelated: 'fixture-unreturned'
  }),
  clientId: 'fixture-client'
};

function dashboardFixtureHtml(dashboard) {
  const attributes = dashboard.scriptId ? ' id="' + dashboard.scriptId + '"' : '';
  return '<script' + attributes + '>' + JSON.stringify(dashboard.document) + '</script>';
}
const storageCarrier = 'fixture-bearer-only-in-page';
const storageUser = 'fixture-signed-in-user';
const storageFixture = {
  ALGRO_TOKEN: JSON.stringify(storageCarrier),
  USER_ID: JSON.stringify(storageUser),
  User: JSON.stringify({ token: storageCarrier, user_id: storageUser })
};

async function replayPair(recipe, handler, args, payload, origin = recipe.origin, http = {}) {
  const tabId = 7;
  const dashboard = dashboardFixtures[recipe.dashboardRead];
  const tabUrl = origin + (http.tabPath || http.dashboardPath || dashboard?.path || '/current-tab');
  const bootstrapUrl = http.bootstrapPath ? origin + http.bootstrapPath : tabUrl;
  const accountLookup = recipe.sessionContext === 'posthog-account-organization';
  const requests = [];
  const worlds = [];
  const linear = !!recipe.request.linearGraphql;
  const original = { fetch: globalThis.fetch, chrome: globalThis.chrome, location: globalThis.location, document: globalThis.document };
  const originalStorage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  globalThis.location = { origin, href: tabUrl };
  if (recipe.request.storageRead || linear) {
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true, value: { getItem: name => (linear ? linearStorage : storageFixture)[name] ?? null }
    });
  }
  if (recipe.request.csrf === 'leetcode-cookie') globalThis.document = { cookie: 'csrftoken=fixture-csrf' };
  if (recipe.request.csrf === 'redfin-cookie') globalThis.document = { cookie: 'RF_AUTH=fixture-csrf' };
  if (recipe.request.csrf === 'retool-cookie') globalThis.document = { cookie: 'xsrfToken=fixture-csrf' };
  if (recipe.responseDecoder === 'pinterest-resource') globalThis.document = { cookie: 'csrftoken=fixture-pinterest-csrf' };
  globalThis.fetch = async (url, init) => {
    const { method, headers, credentials, body, redirect, mode } = init;
    const normalized = Object.fromEntries(Object.entries(headers).map(([name, value]) => [name.toLowerCase(), value]));
    requests.push({ url, method, headers: normalized, credentials, body, redirect, mode });
    const response = accountLookup && url === origin + '/api/users/@me/'
      ? new Response(JSON.stringify({ organization: { id: posthogOrganization }, sensitive_field: 'unreturned' }), {
        headers: { 'Content-Type': 'application/json' }
      })
      : (recipe.sessionContext || dashboard) && url === bootstrapUrl
      ? new Response(http.bootstrapBody ?? (dashboard ? dashboardFixtureHtml(dashboard) : posthogContextHtml), {
        status: http.bootstrapStatus, headers: { 'Content-Type': 'text/html', ...http.bootstrapHeaders }
      })
      : new Response(http.body ?? JSON.stringify(payload), {
        status: http.status, headers: { 'Content-Type': 'application/json', ...http.headers }
      });
    Object.defineProperty(response, 'url', { value: new URL(url).href });
    return response;
  };
  globalThis.chrome = {
    tabs: { get: async id => {
      assert.equal(id, tabId);
      return { id, url: tabUrl };
    } },
    scripting: { executeScript: async ({ world, target, func, args: scriptArgs }) => {
      assert.equal(target.tabId, tabId);
      worlds.push(world);
      return [{ result: await func(...scriptArgs) }];
    } }
  };
  try {
    const legacy = await handler.handle(args, { origin, tabId, url: tabUrl, executeBoundSpec });
    const bound = interpretRecipe(recipe, args, { trustedProvenance: 'bundled', tabOrigin: origin });
    assert.equal(bound.success, true, JSON.stringify(bound));
    const migrated = http.invoke
      ? await http.invoke(recipe.id, args, { origin, tabId, url: tabUrl })
      : await executeBoundSpec(bound.spec, tabId);

    if (dashboard) {
      assert.deepEqual(worlds, ['MAIN', 'MAIN', 'ISOLATED']);
      assert.equal(requests.length, 4, recipe.id);
      assert.deepEqual(requests[2], { ...requests[0], mode: 'same-origin' });
      requests.splice(2, 1);
      requests.shift();
    } else if (accountLookup) {
      assert.equal(bound.sessionLookup, recipe.sessionContext);
      assert.equal(bound.spec, undefined);
      assert.equal(requests.length, 3);
      assert.equal(requests[1].url, origin + '/api/users/@me/');
      assert.equal(requests[1].mode, 'same-origin');
      assert.deepEqual(worlds, ['MAIN', 'ISOLATED', 'ISOLATED']);
      requests.splice(1, 1);
    } else if (recipe.sessionContext) {
      assert.equal(bound.sessionLookup, recipe.sessionContext);
      assert.equal(bound.spec, undefined);
      const newLookup = requests.length === 2 ? requests[1] : requests[2];
      assert.deepEqual(newLookup, { ...requests[0], mode: 'same-origin' });
      assert.equal(newLookup.url, bootstrapUrl);
      assert.equal(newLookup.headers.accept, http.bootstrapAccept ?? 'text/html,application/json');
      if (requests.length === 2) {
        assert.deepEqual(worlds, ['MAIN', 'ISOLATED']);
        assert.equal(legacy.success, false);
        assert.equal(migrated.success, false);
        return { legacy, migrated };
      }
      assert.equal(requests.length, 4);
      assert.deepEqual(worlds, ['MAIN', 'MAIN', 'ISOLATED', 'ISOLATED']);
      requests.splice(2, 1);
      requests.shift();
    } else {
      assert.deepEqual(worlds, ['MAIN', 'ISOLATED']);
    }
    // The v3 transport additionally pins the origin. The data sent to the
    // vendor and the existing cookie policy must otherwise match exactly.
    assert.equal(requests.length, 2);
    const [previous, current] = requests;
    const targetOrigin = recipe.request.publicAppView ? 'https://public.api.bsky.app'
      : linear ? linearApi : recipe.request.lucidHost ? 'https://' + recipe.request.lucidHost : recipe.request.storageRead === 'hack2hire' ? 'https://api.hack2hire.com' : origin;
    const mode = targetOrigin === origin ? 'same-origin' : 'cors';
    assert.equal(current.mode, mode);
    assert.equal(current.credentials, recipe.authStrategy === 'none' ? 'omit' : 'include');
    assert.equal(new URL(current.url).origin, targetOrigin);
    if (recipe.request.graphql?.singleElementBatch || recipe.sessionContext === 'amplitude-organization') {
      assert.deepEqual(JSON.parse(current.body), JSON.parse(previous.body));
      if (recipe.request.graphql.singleElementBatch) {
        assert.equal(current.headers['graphql-operation'], recipe.request.graphql.operationName);
      }
    } else if (linear) {
      const { operationName, ...payload } = JSON.parse(current.body);
      assert.ok(recipe.request.linearGraphql.some(document => document.operationName === operationName
        && document.query === payload.query));
      assert.deepEqual(payload, JSON.parse(previous.body));
      assert.deepEqual(current.headers, {
        accept: 'application/json', 'content-type': 'application/json', useraccount: 'fixture-account',
        user: 'fixture-user', organization: 'fixture-org', 'linear-client-id': 'fixture-client'
      });
    } else if (recipe.request.graphql && recipe.responseShape) {
      const { operationName, ...payload } = JSON.parse(current.body);
      assert.equal(operationName, recipe.request.graphql.operationName);
      assert.deepEqual(payload, JSON.parse(previous.body));
    } else if (recipe.request.orchestra) {
      assert.deepEqual(JSON.parse(current.body), JSON.parse(previous.body));
    }
    if (recipe.request.csrf === 'leetcode-cookie') assert.equal(current.headers['x-csrftoken'], 'fixture-csrf');
    if (recipe.request.csrf === 'redfin-cookie') assert.equal(current.headers['x-rf-secure'], 'fixture-csrf');
    if (recipe.request.csrf === 'retool-cookie') assert.equal(current.headers['x-xsrf-token'], 'fixture-csrf');
    const oldUrl = new URL(previous.url);
    if (recipe.request.publicAppView) assert.equal(oldUrl.origin, 'https://api.bsky.app');
    if (recipe.sessionContext === 'posthog-project') oldUrl.pathname = oldUrl.pathname.replace(/^\/api\/environments\//, '/api/projects/');
    if (accountLookup) oldUrl.pathname = '/api/organizations/' + posthogOrganization + '/';
    const expectedUrl = targetOrigin + oldUrl.pathname + oldUrl.search;
    assert.deepEqual(current, {
      ...previous, url: expectedUrl, mode,
      body: linear || (recipe.request.graphql && recipe.responseShape) || recipe.request.orchestra ? current.body : previous.body
    });

    const verdict = classifyRecipeBroken(migrated, recipe);
    assert.equal(migrated.success === true && !verdict.code, legacy.success, recipe.id + ' response parity for ' + JSON.stringify(payload)
      + ' (' + (legacy.reason || legacy.code || 'legacy success') + ', ' + (verdict.code || 'recipe success') + ')');
    if (legacy.success) {
      if (Object.hasOwn(legacy, 'finalUrl')) assert.equal(migrated.finalUrl, expectedUrl);
      if (Object.hasOwn(legacy, 'status')) assert.equal(migrated.status, legacy.status);
      assert.deepEqual(migrated.data, legacy.data);
    }
    return { legacy, migrated, request: current };
  } finally {
    if (recipe.request.storageRead || linear) {
      if (originalStorage) Object.defineProperty(globalThis, 'localStorage', originalStorage);
      else delete globalThis.localStorage;
    }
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

test('successful session fixtures expose follow-up requests before GET compilation', async () => {
  const { compileReadCandidate } = await compiler;
  for (const slug of ['chatgpt.get_current_user', 'claude.list_projects', 'dockerhub.get_current_user', 'figma.list_recent_files']) {
    const app = slug.split('.')[0];
    const handlers = require('../catalog/handlers/' + app + '.js');
    const result = await compileReadCandidate(slug, handlers[slug]);
    assert.equal(result.reason, 'requires-one-request', slug);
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
  for (const { slug, handler, options, payloads, invalidPayload = { error: 'invalid fixture response' } } of cohortCases()) {
    assert.ok(operations.has(slug), slug + ' is included in its reviewed cohort');
    const recipe = require('../catalog/recipes/cohorts/' + slug + '.json');
    const generated = await compileReadCandidate(slug, handler, options);
    assert.deepEqual(generated.recipe, recipe, slug + ' has reproducible request bindings');
    const argsSamples = sampleReadArguments(handler.params, options);
    for (const args of argsSamples) {
      for (const payload of payloads) {
        const { legacy } = await replayPair(recipe, handler, args, payload);
        assert.equal(legacy.success, true, slug + ' honors its valid response contract');
      }
      const invalid = await replayPair(recipe, handler, args, invalidPayload);
      assert.equal(invalid.legacy.success, false, slug + ' rejects a vendor error object');
      if (recipe.responseShape && !Array.isArray(payloads[0])) {
        const error = await replayPair(recipe, handler, args, { ...payloads[0], ...invalidPayload });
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

test('npm recipes scope package segments and preserve a blank page-one search', async () => {
  const lookup = require('../catalog/recipes/cohorts/npm.get_package.json');
  const search = require('../catalog/recipes/cohorts/npm.search_packages.json');
  const handlers = require('../catalog/handlers/npm.js');
  const scoped = await replayPair(lookup, handlers[lookup.id], { name: '@fixture/pkg' }, { readme: 'Fixture' });
  assert.equal(new URL(scoped.request.url).pathname, '/package/%40fixture/pkg');
  assert.equal(scoped.request.headers['x-spiferack'], '1');
  const blank = await replayPair(search, handlers[search.id], { query: '' }, { objects: [] });
  assert.equal(new URL(blank.request.url).search, '?page=0');
  const options = { trustedProvenance: 'bundled', tabOrigin: lookup.origin };
  for (const name of ['incorrect/path', '@fixture/..', '@fixture/pkg/extra']) {
    assert.equal(interpretRecipe(lookup, { name }, options).success, false, name);
  }
  const unrelated = { ...lookup, origin: 'https://fixture.example' };
  assert.equal(interpretRecipe(unrelated, { name: 'fixture' }, { ...options, tabOrigin: unrelated.origin }).success, false);
});

test('reviewed GraphQL recipes preserve named query variables, defaults, and response shapes', async () => {
  const { sampleReadArguments, compileGraphqlReadCandidate } = await compiler;
  const { leetCodeCohortCases, meticulousCohortCases, mediumCohortCases } = await cohortGuide;
  const operations = new Set(require('../catalog/recipe-migration.json').cohorts.flatMap(cohort => cohort.operations));
  for (const { slug, handler, payloads, options } of [...leetCodeCohortCases(), ...meticulousCohortCases(), ...mediumCohortCases()]) {
    assert.ok(operations.has(slug), slug);
    const recipe = require('../catalog/recipes/cohorts/' + slug + '.json');
    const compiled = await compileGraphqlReadCandidate(slug, handler, options);
    assert.deepEqual(compiled.recipe, recipe, slug);
    for (const args of sampleReadArguments(handler.params, options)) {
      for (const payload of payloads) {
        const { migrated } = await replayPair(recipe, handler, args, payload);
        assert.equal(migrated.success, true, slug);
        assert.equal(migrated.text, undefined, slug);
      }
      const invalid = await replayPair(recipe, handler, args, { errors: [{ message: 'Fixture error' }] });
      assert.equal(invalid.migrated.success, false, slug);
      assert.equal(invalid.migrated.data, undefined, slug);
    }
  }
  const slug = 'leetcode.get_current_user';
  const recipe = require('../catalog/recipes/cohorts/' + slug + '.json');
  const handler = require('../catalog/handlers/leetcode.js')[slug];
  const guest = await replayPair(recipe, handler, {}, { data: { userStatus: { isSignedIn: false } } });
  assert.equal(guest.migrated.success, false);
});

test('the packaged LeetCode cohort approves only the handler query on its own origin', async () => {
  await compiler;
  const catalog = require('../extension/utils/capability-catalog.js');
  require('../catalog/handlers/leetcode.js');
  catalog.seedHeadHandlers();
  const previous = globalThis.FsbRecipeIndex;
  try {
    globalThis.FsbRecipeIndex = require('../extension/catalog/recipe-index.generated.js');
    const origin = 'https://leetcode.com';
    const entry = catalog.resolve('leetcode.get_problem', origin);
    assert.equal(entry.tier, 'T1b');
    assert.equal(entry.postRead, true);
    assert.ok(entry.legacyHandler);
    const { FsbConsentGate, invoke } = require('../extension/utils/capability-router.js');
    const consent = await FsbConsentGate.evaluate({ slug: entry.recipe.id, origin, entry });
    assert.equal(consent.sideEffectClass, 'read');
    assert.equal(consent.method, 'POST');
    const { migrated } = await replayPair(entry.recipe, entry.legacyHandler.handler, { titleSlug: 'fixture-problem' },
      { data: { question: { title: 'Fixture problem' } } }, origin, { invoke });
    assert.equal(migrated.tier, 'T1b');
    const modified = structuredClone(entry.recipe);
    modified.request.graphql.query = 'query Other { question { title } }';
    assert.equal(catalog.isReviewedPostRead(modified), false);
    assert.equal(catalog.isReviewedPostRead({ ...entry.recipe, origin: 'https://fixture.example' }), false);
    modified.request.graphql.query = entry.recipe.request.graphql.query;
    delete modified.request.csrf;
    assert.equal(catalog.isReviewedPostRead(modified), false);
  } finally {
    if (previous === undefined) delete globalThis.FsbRecipeIndex;
    else globalThis.FsbRecipeIndex = previous;
  }
});

test('Retool binds the active tenant and keeps cookie credentials on that origin', async () => {
  await compiler;
  const recipe = require('../catalog/recipes/cohorts/retool.get_current_user.json');
  const handler = require('../catalog/handlers/retool.js')[recipe.id];
  const tenant = 'https://fixture-team.retool.com';
  const out = await replayPair(recipe, handler, {}, { user: { name: 'Fixture' } }, tenant);
  assert.equal(out.request.url, tenant + '/api/user');
  assert.equal(out.request.headers['x-xsrf-token'], 'fixture-csrf');
  for (const tabOrigin of ['https://retool.com.fixture.example', 'https://fixture.dev.retool.com', 'https://fixture.retool.com:444']) {
    const bound = interpretRecipe(recipe, {}, { trustedProvenance: 'bundled', tabOrigin });
    assert.equal(bound.code, 'RECIPE_ORIGIN_MISMATCH', tabOrigin);
  }
});

test('the packaged Meticulous read inverts the existing test-case flag through the capability router', async () => {
  await compiler;
  const catalog = require('../extension/utils/capability-catalog.js');
  require('../catalog/handlers/meticulous.js');
  catalog.seedHeadHandlers();
  const previous = globalThis.FsbRecipeIndex;
  try {
    globalThis.FsbRecipeIndex = require('../extension/catalog/recipe-index.generated.js');
    const origin = 'https://app.meticulous.ai';
    const entry = catalog.resolve('meticulous.get_test_run_test_cases', origin);
    assert.equal(entry.tier, 'T1b');
    assert.equal(entry.postRead, true);
    const { invoke } = require('../extension/utils/capability-router.js');
    for (const include_passes of [true, false, undefined]) {
      const args = { test_run_id: 'fixture-run', ...(include_passes === undefined ? {} : { include_passes }) };
      const { request, migrated } = await replayPair(entry.recipe, entry.legacyHandler.handler, args,
        { data: { testRun: { testCaseResults: [] } } }, origin, { invoke });
      assert.equal(migrated.tier, 'T1b');
      assert.equal(JSON.parse(request.body).variables.excludePasses, !include_passes);
    }
    const changed = structuredClone(entry.recipe);
    changed.request.graphql.operationName = 'Other';
    assert.equal(catalog.isReviewedPostRead(changed), false);
  } finally {
    if (previous === undefined) delete globalThis.FsbRecipeIndex;
    else globalThis.FsbRecipeIndex = previous;
  }
});

test('CircleCI keeps project path segments and consumes the next-page token', async () => {
  const recipe = require('../catalog/recipes/cohorts/circleci.get_workflow_runs.json');
  const handler = require('../catalog/handlers/circleci.js')[recipe.id];
  const args = { project_slug: 'gh/fixture/team-project', workflow_name: 'build and test' };
  const first = await replayPair(recipe, handler, args, { items: [{ id: 'first' }], next_page_token: 'second+page/=' });
  assert.equal(new URL(first.request.url).pathname, '/api/v2/insights/gh/fixture/team-project/workflows/build%20and%20test');
  const second = await replayPair(recipe, handler, { ...args, page_token: first.migrated.data.next_page_token },
    { items: [{ id: 'second' }], next_page_token: null });
  assert.equal(new URL(second.request.url).searchParams.get('page-token'), 'second+page/=');
});

test('Bluesky batches public profile reads without carrying session credentials', async () => {
  const recipe = require('../catalog/recipes/cohorts/bsky.get_user_profiles.json');
  const handler = require('../catalog/handlers/bsky.js')[recipe.id];
  const actors = ['did:plc:fixture-user', '', 'another.example'];
  const { request } = await replayPair(recipe, handler, { actors }, { profiles: [] });
  assert.deepEqual(new URL(request.url).searchParams.getAll('actors'), [actors[0], actors[2]]);
  assert.equal(request.credentials, 'omit');
  const altered = { ...recipe, authStrategy: 'same-origin-cookie' };
  assert.equal(interpretRecipe(altered, { actors }, { trustedProvenance: 'bundled', tabOrigin: recipe.origin }).success, false);
});

test('the packaged Medium read sends one named query through the capability router', async () => {
  await compiler;
  const catalog = require('../extension/utils/capability-catalog.js');
  require('../catalog/handlers/medium.js');
  catalog.seedHeadHandlers();
  const previous = globalThis.FsbRecipeIndex;
  try {
    globalThis.FsbRecipeIndex = require('../extension/catalog/recipe-index.generated.js');
    const origin = 'https://medium.com';
    const entry = catalog.resolve('medium.get_post', origin);
    assert.equal(entry.postRead, true);
    const { invoke } = require('../extension/utils/capability-router.js');
    const { request, migrated } = await replayPair(entry.recipe, entry.legacyHandler.handler, { post_id: 'fixture-post' },
      [{ data: { post: { id: 'fixture-post' } } }], origin, { invoke });
    assert.equal(migrated.tier, 'T1b');
    assert.equal(JSON.parse(request.body).length, 1);
    const modified = structuredClone(entry.recipe);
    delete modified.request.graphql.singleElementBatch;
    assert.equal(catalog.isReviewedPostRead(modified), false);
  } finally {
    if (previous === undefined) delete globalThis.FsbRecipeIndex;
    else globalThis.FsbRecipeIndex = previous;
  }
});

test('Stripe and Cloudflare dashboard recipes retain read parity through the packaged router', async () => {
  const { compileReadCandidate, sampleReadArguments } = await compiler;
  const { commerceDashboardCohortCases } = await cohortGuide;
  const cases = commerceDashboardCohortCases();
  const catalog = require('../extension/utils/capability-catalog.js');
  const { invoke } = require('../extension/utils/capability-router.js');
  const previous = globalThis.FsbRecipeIndex;
  try {
    catalog.seedHeadHandlers();
    globalThis.FsbRecipeIndex = require('../extension/catalog/recipe-index.generated.js');
    for (const { slug, handler, options, payloads, invalidPayload } of cases) {
      const entry = catalog.resolve(slug, handler.origin);
      assert.equal(entry.tier, 'T1b', slug);
      assert.ok(entry.legacyHandler, slug);
      assert.deepEqual((await compileReadCandidate(slug, handler, options)).recipe, entry.recipe, slug);
      for (const args of sampleReadArguments(handler.params, options)) {
        for (const data of payloads) {
          const { migrated, request } = await replayPair(entry.recipe, handler, args, data, handler.origin, { invoke });
          assert.equal(migrated.tier, 'T1b');
          assert.equal(migrated.text, undefined);
          assert.equal(request.headers['stripe-livemode'], options.dashboardRead === 'stripe' ? 'false' : undefined);
          assert.doesNotMatch(JSON.stringify(migrated), /fixture-(?:stripe-session|stripe-csrf|cloudflare-atok)/);
        }
      }
      const args = sampleReadArguments(handler.params, options)[0];
      const invalid = await replayPair(entry.recipe, handler, args, invalidPayload);
      assert.equal(invalid.migrated.responseShapeMismatch, true, slug);
      assert.equal(invalid.migrated.data, undefined, slug);
    }
    const stripeOrigin = 'https://dashboard.stripe.com';
    const stripe = catalog.resolve('stripe.list_customers', stripeOrigin);
    const first = await replayPair(stripe.recipe, stripe.legacyHandler.handler, { limit: 1 },
      { object: 'list', has_more: true, data: [{ id: 'cus_fixture_Page1' }] }, stripeOrigin, { invoke });
    const second = await replayPair(stripe.recipe, stripe.legacyHandler.handler,
      { limit: 1, starting_after: first.migrated.nextCursor },
      { object: 'list', has_more: false, data: [{ id: 'cus_fixture_Page2' }] }, stripeOrigin, {
        invoke, dashboardPath: '/acct_FixtureMerchant/payments'
      });
    assert.equal(new URL(second.request.url).searchParams.get('starting_after'), 'cus_fixture_Page1');
    assert.equal(second.request.headers['stripe-livemode'], 'true');
    assert.equal(second.migrated.nextCursor, null);
    const cloudflareOrigin = 'https://dash.cloudflare.com';
    const cloudflare = catalog.resolve('cloudflare.list_zones', cloudflareOrigin);
    const next = await replayPair(cloudflare.recipe, cloudflare.legacyHandler.handler, { page: 2, per_page: 10 },
      { success: true, result: [{ id: 'zone_fixture_2' }], result_info: { page: 2, per_page: 10 } }, cloudflareOrigin, { invoke });
    assert.equal(new URL(next.request.url).search, '?page=2&per_page=10');
    assert.equal(next.migrated.data.result_info.page, 2);
  } finally {
    if (previous === undefined) delete globalThis.FsbRecipeIndex;
    else globalThis.FsbRecipeIndex = previous;
  }
});

test('dashboard bootstrap fails closed on unsafe destinations, account changes, and missing context', async () => {
  await compiler;
  const stripe = require('../catalog/recipes/cohorts/stripe.list_customers.json');
  const cloudflare = require('../catalog/recipes/cohorts/cloudflare.list_dns_records.json');
  const original = { location: globalThis.location, fetch: globalThis.fetch };
  const cases = [
    { recipe: stripe, url: 'https://api.stripe.com/v1/customers', calls: 0, failure: 'origin' },
    { recipe: stripe, url: stripe.origin + '/v1/refunds', calls: 0, failure: 'origin' },
    { recipe: stripe, url: stripe.origin + '/v1/customers?account=acct_FixtureOther', calls: 0, failure: 'origin' },
    { recipe: stripe, method: 'POST', calls: 0, failure: 'origin' },
    { recipe: cloudflare, args: { zone_id: 'bad%2Fsegment' }, calls: 0, failure: 'origin' },
    { recipe: stripe, document: { ...dashboardFixtures.stripe.document, merchant: { id: 'acct_FixtureOther' } }, calls: 1, failure: 'auth' },
    { recipe: stripe, moved: true, calls: 1, failure: 'origin' },
    { recipe: stripe, reflect: true, calls: 2, failure: 'network' },
    { recipe: cloudflare, status: 401, calls: 1, code: 'RECIPE_LOGGED_OUT' },
    { recipe: stripe, status: 429, calls: 1, code: 'RECIPE_RATE_LIMITED' },
    { recipe: cloudflare, document: { bootstrap: {} }, calls: 1, failure: 'auth' }
  ];
  try {
    for (const row of cases) {
      const recipe = row.recipe;
      const dashboard = dashboardFixtures[recipe.dashboardRead];
      const page = recipe.origin + dashboard.path;
      globalThis.location = { href: page, origin: recipe.origin };
      const args = row.args || (recipe.dashboardRead === 'cloudflare' ? { zone_id: '1'.repeat(32) } : {});
      const { success, spec } = interpretRecipe(recipe, args, { trustedProvenance: 'bundled', tabOrigin: recipe.origin });
      assert.equal(success, true);
      let calls = 0;
      globalThis.fetch = async (url, init) => {
        calls++;
        assert.equal(init.method, 'GET');
        assert.equal(init.redirect, 'manual');
        assert.equal(init.mode, 'same-origin');
        if (calls === 1) {
          assert.equal(url, page);
          assert.equal(init.headers.Authorization, undefined);
          assert.equal(init.headers['x-atok'], undefined);
          if (row.moved) globalThis.location.href = page.replace('/test/', '/');
        }
        const text = calls === 1 ? '<script>' + JSON.stringify(row.document || dashboard.document) + '</script>'
          : JSON.stringify({ data: [], value: 'fixture-stripe-session' });
        const response = new Response(text, { status: row.status || 200 });
        Object.defineProperty(response, 'url', { value: url });
        return response;
      };
      const outcome = await capabilityFetchInPage({ ...spec, dashboardPageUrl: page,
        url: row.url || spec.url, method: row.method || spec.method });
      assert.equal(calls, row.calls);
      assert.equal(outcome.failureKind, row.failure);
      if (row.code) assert.equal(classifyRecipeBroken({ ...outcome, success: false }, recipe).code, row.code);
      assert.doesNotMatch(JSON.stringify(outcome), /fixture-(?:stripe-session|stripe-csrf|cloudflare-atok)/);
    }
  } finally {
    for (const [name, value] of Object.entries(original)) {
      if (value === undefined) delete globalThis[name];
      else globalThis[name] = value;
    }
  }
});

test('Amplitude recipes send the same named queries within the current organization', async () => {
  const { compileGraphqlReadCandidate, sampleReadArguments } = await compiler;
  const { amplitudeCohortCases } = await cohortGuide;
  const catalog = require('../extension/utils/capability-catalog.js');
  const { invoke } = require('../extension/utils/capability-router.js');
  const before = globalThis.FsbRecipeIndex;
  const origin = 'https://app.amplitude.com';
  const id = 'fixture-org_42';
  const bootstrapBody = '<script>intercomSettings = {"org_id":"' + id + '","other":"fixture private value"};</script>';
  try {
    catalog.seedHeadHandlers();
    globalThis.FsbRecipeIndex = require('../extension/catalog/recipe-index.generated.js');
    for (const { slug, handler, options, payloads } of amplitudeCohortCases()) {
      const entry = catalog.resolve(slug, origin);
      assert.equal(entry.tier, 'T1b', slug);
      assert.equal(entry.postRead, true, slug);
      assert.equal(entry.legacyHandler.tier, 'T1a', slug);
      assert.deepEqual((await compileGraphqlReadCandidate(slug, handler, options)).recipe, entry.recipe, slug);
      for (const args of sampleReadArguments(handler.params, options)) {
        for (const payload of payloads) {
          const { request, migrated } = await replayPair(entry.recipe, handler, args, payload, origin, { invoke, bootstrapBody });
          assert.equal(migrated.tier, 'T1b', slug);
          assert.equal(request.url, origin + '/t/graphql/org/' + id + '?q=' + handler.queryContract.operationName, slug);
          assert.equal(request.headers['x-org'], id, slug);
          assert.equal(migrated.text, undefined, slug);
        }
      }
      for (const invalid of [{ errors: [{ message: 'Unavailable' }] }, { data: {} }, {
        data: { ...payloads[0].data, error: 'Fixture error' }
      }]) {
        const { migrated } = await replayPair(entry.recipe, handler, sampleReadArguments(handler.params, options)[0],
          invalid, origin, { invoke, bootstrapBody });
        assert.equal(migrated.code, 'RECIPE_RESPONSE_SHAPE_INVALID', slug);
        assert.equal(migrated.data, undefined, slug);
        catalog.clearBundledQuarantine(slug);
      }
    }
    const entry = catalog.resolve('amplitude.list_users', origin);
    const payload = { data: { users: [] } };
    for (const source of [
      '<html>Logged out</html>',
      '<script>intercomSettings = {"org_id":"fixture/other"}</script>',
      '<script>intercomSettings = {"org_id":"' + 'a'.repeat(129) + '"}</script>',
      '<script>intercomSettings = {"org_id":"first","orgId":"second"}</script>'
    ]) {
      const { migrated } = await replayPair(entry.recipe, entry.legacyHandler.handler, {}, payload,
        origin, { invoke, bootstrapBody: source });
      assert.equal(migrated.code, 'RECIPE_DOM_FALLBACK_PENDING');
      assert.equal(migrated.data, undefined);
    }
    const recipe = entry.recipe;
    const opts = { trustedProvenance: 'bundled', tabOrigin: origin, sessionContextId: id };
    assert.equal(interpretRecipe(recipe, { context_id: 'different-org' }, opts).success, false);
    assert.equal(interpretRecipe(recipe, {}, { ...opts, sessionContextId: '../different-org' }).success, false);
    assert.equal(interpretRecipe(recipe, {}, { ...opts, tabOrigin: 'https://analytics.amplitude.com' }).success, false);
    for (const mutate of [
      r => { r.request.graphql.query = 'query Users { users { id } }'; },
      r => { r.request.query.q = 'OtherOperation'; },
      r => { r.request.header['X-Org'] = 'different-org'; },
      r => { r.endpoint += '/other'; }
    ]) {
      const modified = structuredClone(recipe);
      mutate(modified);
      assert.equal(interpretRecipe(modified, {}, opts).success, false);
    }
    const index = globalThis.FsbRecipeIndex;
    globalThis.FsbRecipeIndex = { ...index, migration: {
      ...index.migration, cohorts: index.migration.cohorts.map(cohort =>
        cohort.id === 'amplitude-reads' ? { ...cohort, enabled: false } : cohort)
    } };
    assert.equal(catalog.resolve(recipe.id, origin).tier, 'T1a');
    assert.equal(catalog.resolve('amplitude.check_permissions', origin)?.postRead, undefined);
  } finally {
    if (before === undefined) delete globalThis.FsbRecipeIndex;
    else globalThis.FsbRecipeIndex = before;
  }
});

test('Tumblr reads match legacy browser requests and response guards through the packaged router', async () => {
  const { compileReadCandidate, sampleReadArguments } = await compiler;
  const { tumblrDashboardCohortCases } = await cohortGuide;
  const catalog = require('../extension/utils/capability-catalog.js');
  const { invoke } = require('../extension/utils/capability-router.js');
  const previous = globalThis.FsbRecipeIndex;
  try {
    catalog.seedHeadHandlers();
    globalThis.FsbRecipeIndex = require('../extension/catalog/recipe-index.generated.js');
    for (const { slug, handler, options, payloads, invalidPayloads } of tumblrDashboardCohortCases()) {
      const entry = catalog.resolve(slug, handler.origin);
      assert.equal(entry.tier, 'T1b', slug);
      assert.ok(entry.legacyHandler, slug);
      assert.deepEqual((await compileReadCandidate(slug, handler, options)).recipe, entry.recipe);
      const samples = sampleReadArguments(handler.params, options);
      for (const args of samples) {
        for (const payload of payloads) {
          const { migrated, request } = await replayPair(entry.recipe, handler, args, payload, handler.origin, { invoke });
          assert.equal(request.headers['x-version'], 'redpop/3/0//redpop/');
          assert.equal(request.headers.authorization, 'Bearer fixture-tumblr-token');
          assert.equal(request.headers['x-csrf'], undefined);
          assert.equal(migrated.tier, 'T1b');
          assert.equal(migrated.text, undefined);
          assert.doesNotMatch(JSON.stringify(migrated), /fixture-tumblr-(?:token|csrf)/);
        }
      }
      for (const payload of invalidPayloads) {
        const { migrated } = await replayPair(entry.recipe, handler, samples[0], payload);
        assert.equal(migrated.responseShapeMismatch, true, slug);
        assert.equal(migrated.data, undefined, slug);
      }
    }
    const origin = 'https://www.tumblr.com';
    const entry = catalog.resolve('tumblr.search_tagged', origin);
    const first = await replayPair(entry.recipe, entry.legacyHandler.handler, { tag: 'bird & tree', limit: 1 },
      { response: [{ id: 'fixture_first', timestamp: 1700000001.5 }] }, origin, { invoke });
    const second = await replayPair(entry.recipe, entry.legacyHandler.handler,
      { tag: 'bird & tree', limit: 1, before: first.migrated.data[0].timestamp },
      { response: [{ id: 'fixture_second', timestamp: 1700000000 }] }, origin, { invoke });
    assert.equal(new URL(second.request.url).searchParams.get('before'), '1700000001.5');
    assert.equal(second.migrated.data[0].id, 'fixture_second');
  } finally {
    if (previous === undefined) delete globalThis.FsbRecipeIndex;
    else globalThis.FsbRecipeIndex = previous;
  }
});

test('Tumblr pins both GETs to the active origin and suppresses redirects and reflected browser state', async () => {
  await compiler;
  const recipe = require('../catalog/recipes/cohorts/tumblr.get_blog_posts.json');
  const { spec } = interpretRecipe(recipe, { blog_name: 'fixture' }, { trustedProvenance: 'bundled', tabOrigin: recipe.origin });
  const dashboard = dashboardFixtures.tumblr;
  const page = recipe.origin + dashboard.path;
  const original = { location: globalThis.location, fetch: globalThis.fetch };
  const cases = [
    { url: 'https://api.tumblr.com/v2/blog/fixture/posts', failure: 'origin', calls: 0 },
    { url: recipe.origin + '/api/v2/user/follow', failure: 'origin', calls: 0 },
    { url: recipe.origin + '/api/v2/blog/a%2F..%2Ffixture/posts', failure: 'origin', calls: 0 },
    { url: recipe.origin + '/api/v2/blog/a%252F..%252Ffixture/posts', failure: 'origin', calls: 0 },
    { url: spec.url + '&limit=3&limit=4', failure: 'origin', calls: 0 },
    { url: spec.url + '&reblog_key=fixture', failure: 'origin', calls: 0 },
    { method: 'POST', failure: 'origin', calls: 0 },
    { pathname: '/api/v2/user/info', failure: 'origin', calls: 0 },
    { statusAt: 1, status: 302, code: 'RECIPE_LOGGED_OUT', calls: 1 },
    { statusAt: 2, status: 302, code: 'RECIPE_LOGGED_OUT', calls: 2 },
    { moved: true, failure: 'origin', calls: 1 },
    { noState: true, failure: 'auth', calls: 1 },
    { reflect: '{"response":{"posts":[{"body":"fixture-tumblr-token"}]}}', failure: 'network', calls: 2 },
    { reflect: '{"response":{"posts":[{"body":"\\u0066ixture-tumblr-csrf"}]}}', failure: 'network', calls: 2 }
  ];
  try {
    for (const row of cases) {
      const activePage = row.pathname ? recipe.origin + row.pathname : page;
      globalThis.location = { origin: recipe.origin, href: activePage };
      let calls = 0;
      globalThis.fetch = async (url, init) => {
        calls++;
        assert.equal(new URL(url).origin, recipe.origin);
        assert.equal(init.method, 'GET');
        assert.equal(init.mode, 'same-origin');
        assert.equal(init.credentials, 'include');
        assert.equal(init.redirect, 'manual');
        if (calls === 1) {
          assert.equal(url, page);
          assert.deepEqual(init.headers, { Accept: 'text/html,application/json' });
          if (row.moved) globalThis.location.href = recipe.origin + '/following';
        }
        const status = calls === row.statusAt ? row.status : 200;
        const body = calls === 1 && !row.noState ? dashboardFixtureHtml(dashboard) : row.reflect || '{}';
        const response = new Response(body, { status, headers: {
          Location: 'https://elsewhere.example/',
          'Retry-After': 'fixture-tumblr-token',
          'X-Csrf': 'fixture-tumblr-csrf'
        } });
        Object.defineProperty(response, 'url', { value: url });
        return response;
      };
      const outcome = await capabilityFetchInPage({
        ...spec, dashboardPageUrl: activePage, url: row.url || spec.url, method: row.method || spec.method
      });
      assert.equal(calls, row.calls);
      assert.equal(outcome.failureKind, row.failure);
      if (row.code) assert.equal(classifyRecipeBroken({ ...outcome, success: false }, recipe).code, row.code);
      assert.doesNotMatch(JSON.stringify(outcome), /fixture-tumblr-|___INITIAL_STATE___|elsewhere\.example/);
    }
  } finally {
    for (const [name, value] of Object.entries(original)) {
      if (value === undefined) delete globalThis[name];
      else globalThis[name] = value;
    }
  }
});

test('PostHog recipes bind the current session to reviewed GETs and preserve fallback outcomes', async () => {
  const { compileReadCandidate, sampleReadArguments } = await compiler;
  const { posthogSessionCohortCases } = await cohortGuide;
  const catalog = require('../extension/utils/capability-catalog.js');
  const { invoke } = require('../extension/utils/capability-router.js');
  const before = globalThis.FsbRecipeIndex;
  try {
    catalog.seedHeadHandlers();
    globalThis.FsbRecipeIndex = require('../extension/catalog/recipe-index.generated.js');
    const origin = 'https://us.posthog.com';
    for (const { slug, handler, options, payloads } of posthogSessionCohortCases()) {
      const entry = catalog.resolve(slug, origin);
      assert.equal(entry.tier, 'T1b', slug);
      assert.ok(entry.legacyHandler, slug);
      assert.deepEqual((await compileReadCandidate(slug, handler, options)).recipe, entry.recipe, slug);
      const id = options.sessionContext === 'posthog-project' ? String(posthogProject) : posthogOrganization;
      for (const args of sampleReadArguments(handler.params, options)) {
        for (const payload of payloads) {
          const { migrated, request } = await replayPair(entry.recipe, handler, args, payload, origin, { invoke });
          assert.equal(migrated.tier, 'T1b', slug);
          assert.equal(new URL(request.url).pathname.split('/')[3], id, slug);
          assert.equal(migrated.text, undefined);
        }
      }
    }
    const sample = catalog.resolve('posthog.list_dashboards', origin);
    const args = { limit: 1, offset: 1 };
    const replay = options => replayPair(sample.recipe, sample.legacyHandler.handler, args, { results: [] }, origin, { invoke, ...options });
    const next = await replay({});
    assert.equal(new URL(next.request.url).search, '?limit=1&offset=1');
    const unavailable = await replay({ bootstrapBody: '<html>Fixture context unavailable</html>' });
    assert.equal(unavailable.migrated.code, 'RECIPE_DOM_FALLBACK_PENDING');
    assert.equal(unavailable.migrated.data, undefined);
    const rateLimited = await replay({ bootstrapStatus: 429, bootstrapHeaders: { 'Retry-After': '3' } });
    assert.equal(rateLimited.migrated.code, 'RECIPE_RATE_LIMITED');
    assert.equal(rateLimited.migrated.retryAfterMs, 3000);
    const options = { trustedProvenance: 'bundled', tabOrigin: origin };
    assert.equal(interpretRecipe(sample.recipe, { ...args, context_id: '43' }, options).success, false);
    assert.equal(interpretRecipe(sample.recipe, args, { ...options, sessionContextId: '../43' }).success, false);
    assert.equal(interpretRecipe(sample.recipe, args, { ...options, tabOrigin: 'https://eu.posthog.com' }).success, false);
    const invalid = await replayPair(sample.recipe, sample.legacyHandler.handler, args,
      { results: [], detail: 'Fixture error' }, origin, { invoke });
    assert.equal(invalid.migrated.code, 'RECIPE_RESPONSE_SHAPE_INVALID');
    assert.equal(invalid.migrated.data, undefined);
  } finally {
    if (before === undefined) delete globalThis.FsbRecipeIndex;
    else globalThis.FsbRecipeIndex = before;
  }
});

test('Atlas recipes use the selected dashboard IDs and return only the profile projection', async () => {
  const { compileReadCandidate, compileHtmlReadCandidate, sampleReadArguments } = await compiler;
  const { mongodbSessionCohortCases } = await cohortGuide;
  const catalog = require('../extension/utils/capability-catalog.js');
  const { invoke } = require('../extension/utils/capability-router.js');
  const origin = 'https://cloud.mongodb.com';
  const projectId = '7a0a1e7e0f2912c554080adc';
  const orgId = '8a0a1e7e0f2912c554080adc';
  const profile = { id: 'fixture-user', first_name: 'Fixture', last_name: 'User', email: 'fixture@example.test' };
  const bootstrapBody = '<script>var PARAMS = ' + JSON.stringify({
    currentGroup: { id: projectId }, currentOrganization: { id: orgId },
    appUser: { id: profile.id, firstName: profile.first_name, last_name: profile.last_name, emailAddress: profile.email },
    privateField: 'fixture-bootstrap-only'
  }) + ';</script>';
  const replayOptions = { invoke, bootstrapBody, bootstrapAccept: 'text/html,application/xhtml+xml' };
  const prior = globalThis.FsbRecipeIndex;
  try {
    catalog.seedHeadHandlers();
    globalThis.FsbRecipeIndex = require('../extension/catalog/recipe-index.generated.js');
    for (const { slug, handler, options, payloads } of mongodbSessionCohortCases()) {
      const entry = catalog.resolve(slug, origin);
      assert.equal(entry.tier, 'T1b', slug);
      assert.ok(entry.legacyHandler, slug);
      assert.deepEqual((await compileReadCandidate(slug, handler, options)).recipe, entry.recipe, slug);
      const id = options.sessionContext === 'mongodb-project' ? projectId : orgId;
      for (const args of sampleReadArguments(handler.params, options)) {
        for (const payload of payloads) {
          const { migrated, request } = await replayPair(entry.recipe, handler, args, payload, origin, replayOptions);
          assert.equal(migrated.tier, 'T1b', slug);
          assert.ok(new URL(request.url).pathname.split('/').includes(id), slug);
          assert.equal(migrated.text, undefined);
        }
      }
    }
    const current = catalog.resolve('mongodb.get_current_user', origin);
    assert.equal(current.tier, 'T1b');
    const compiled = await compileHtmlReadCandidate(current.recipe.id, current.legacyHandler.handler);
    assert.deepEqual(compiled.recipe, current.recipe);
    const { migrated } = await replayPair(current.recipe, current.legacyHandler.handler, {}, null, origin,
      { invoke, body: bootstrapBody, headers: { 'Content-Type': 'text/html' } });
    assert.deepEqual(migrated, { success: true, data: { user: profile }, tier: 'T1b' });
    assert.equal(globalThis.FsbMongodbContext.currentUser({
      data: { appUser: { id: profile.id, firstName: { internalFixture: 'unreturned' } } }
    }), null);
    const noUser = await replayPair(current.recipe, current.legacyHandler.handler, {}, null, origin,
      { invoke, body: '<html>Please sign in</html>', headers: { 'Content-Type': 'text/html' } });
    assert.equal(noUser.migrated.code, 'RECIPE_DOM_FALLBACK_PENDING');

    const clusters = catalog.resolve('mongodb.list_clusters', origin);
    const missingContext = await replayPair(clusters.recipe, clusters.legacyHandler.handler, {}, [], origin,
      { ...replayOptions, bootstrapBody: '<html>Select a project</html>' });
    assert.equal(missingContext.migrated.code, 'RECIPE_DOM_FALLBACK_PENDING');
    assert.equal(missingContext.migrated.data, undefined);
    const mismatched = await replayPair(clusters.recipe, clusters.legacyHandler.handler, {}, { error: 'Fixture error' }, origin, replayOptions);
    assert.equal(mismatched.migrated.code, 'RECIPE_RESPONSE_SHAPE_INVALID');
    assert.equal(mismatched.migrated.data, undefined);
    const bindOptions = { trustedProvenance: 'bundled', tabOrigin: origin };
    assert.equal(interpretRecipe(clusters.recipe, { context_id: orgId }, bindOptions).success, false);
    assert.equal(interpretRecipe(clusters.recipe, {}, { ...bindOptions, sessionContextId: '../fixtures' }).success, false);
    assert.equal(interpretRecipe({ ...clusters.recipe, endpoint: '/orgs/{{context_id}}' }, {}, bindOptions).success, false);
    assert.equal(interpretRecipe(clusters.recipe, {}, { ...bindOptions, tabOrigin: 'https://example.test' }).success, false);
  } finally {
    if (prior === undefined) delete globalThis.FsbRecipeIndex;
    else globalThis.FsbRecipeIndex = prior;
  }
});

test('Redfin and Starbucks keep fixed first-party GETs and normalized response parity', async () => {
  const { compileReadCandidate, sampleReadArguments } = await compiler;
  const { consumerReadCohortCases } = await cohortGuide;
  const catalog = require('../extension/utils/capability-catalog.js');
  const { invoke } = require('../extension/utils/capability-router.js');
  const before = globalThis.FsbRecipeIndex;
  try {
    catalog.seedHeadHandlers();
    globalThis.FsbRecipeIndex = require('../extension/catalog/recipe-index.generated.js');
    for (const { slug, handler, options, payloads } of consumerReadCohortCases()) {
      const entry = catalog.resolve(slug, handler.origin);
      assert.equal(entry.tier, 'T1b', slug);
      assert.ok(entry.legacyHandler, slug);
      assert.deepEqual((await compileReadCandidate(slug, handler, options)).recipe, entry.recipe, slug);
      const documentRead = options.responseDecoder === 'starbucks-html';
      const tabPath = documentRead
        ? (slug === 'starbucks.get_cart' ? '/menu/cart' : handler.responseContract.endpoint)
        : undefined;
      const samples = sampleReadArguments(handler.params, options);
      if (slug === 'redfin.get_favorites') samples.push({ market_status: 'off_market' });
      for (const args of samples) {
        for (const payload of payloads) {
          const body = documentRead
            ? '<script>window.__PRELOADED_STATE__ = ' + JSON.stringify({ ...payload, unrelated: 'fixture-private' }) + ';</script>'
            : slug.startsWith('redfin.') ? '{}&&' + JSON.stringify(payload) : undefined;
          const { migrated, request } = await replayPair(entry.recipe, handler, args, payload, handler.origin, { invoke, body, tabPath });
          assert.equal(migrated.tier, 'T1b', slug);
          assert.equal(migrated.text, undefined, slug);
          assert.equal(migrated.headers, undefined, slug);
          if (documentRead) {
            assert.equal(request.url, handler.origin + tabPath);
            assert.equal(JSON.stringify(migrated.data).includes('fixture-private'), false);
          }
          if (slug === 'starbucks.get_payment_methods' && migrated.data.payment_methods.length) {
            assert.deepEqual(migrated.data.payment_methods.map(method => method.last_four), ['0123', '']);
          }
        }
        const refused = await replayPair(entry.recipe, handler, args, { resultCode: 4, payload: {} }, handler.origin, { invoke, tabPath });
        assert.equal(refused.migrated.success, false, slug);
        assert.equal(refused.migrated.data, undefined, slug);
      }
      const args = samples[0];
      const trusted = { trustedProvenance: 'bundled', tabOrigin: handler.origin };
      assert.equal(interpretRecipe({ ...entry.recipe, endpoint: '/unreviewed' }, args, trusted).success, false, slug);
      assert.equal(interpretRecipe(entry.recipe, args, { ...trusted, tabOrigin: 'https://example.invalid' }).success, false, slug);
    }
    const redfin = catalog.resolve('redfin.get_current_user', 'https://www.redfin.com');
    const user = await replayPair(redfin.recipe, redfin.legacyHandler.handler, {}, {
      resultCode: '0', payload: { data: { loginId: 17 }, vendorField: 'not-projected' }
    }, redfin.recipe.origin, { invoke });
    assert.deepEqual(user.migrated.data, { user: { login_id: 17, first_name: '', photo_url: '' } });
    const malformed = await replayPair(redfin.recipe, redfin.legacyHandler.handler, {}, undefined, redfin.recipe.origin,
      { invoke, body: '{}&&<invalid>' });
    assert.equal(malformed.migrated.code, 'RECIPE_DOM_FALLBACK_PENDING');
    const request = { ...redfin.recipe.request, csrf: 'retool-cookie' };
    assert.equal(interpretRecipe({ ...redfin.recipe, request }, {}, {
      trustedProvenance: 'bundled', tabOrigin: redfin.recipe.origin
    }).success, false);
    const authorize = require('../extension/utils/capability-catalog.js').isReviewedPostRead;
    for (const slug of ['starbucks.price_order', 'starbucks.navigate_to_checkout']) {
      const entry = catalog.resolve(slug, 'https://www.starbucks.com');
      assert.equal(entry.tier, 'T1a');
      assert.equal(authorize({ id: slug, method: 'POST', origin: 'https://www.starbucks.com' }), false);
    }
    const starbucks = catalog.resolve('starbucks.get_cart', 'https://www.starbucks.com');
    const bound = interpretRecipe(starbucks.recipe, {}, { trustedProvenance: 'bundled', tabOrigin: starbucks.recipe.origin });
    assert.equal(bound.success, true);
    const chromeBefore = globalThis.chrome;
    globalThis.chrome = { tabs: { get: async () => ({ url: 'https://www.starbucks.com/apiproxy/v1/orchestra/price-order' }) },
      scripting: { executeScript: async () => assert.fail('A page-state read must not refetch an API URL') } };
    try {
      const unsafe = await executeBoundSpec(bound.spec, 7);
      assert.equal(unsafe.code, 'RECIPE_DOM_FALLBACK_PENDING');
      assert.equal(unsafe.reason, 'starbucks-account-document-unavailable');
      const wallet = catalog.resolve('starbucks.get_payment_methods', starbucks.recipe.origin);
      const walletSpec = interpretRecipe(wallet.recipe, {}, { trustedProvenance: 'bundled', tabOrigin: wallet.recipe.origin }).spec;
      globalThis.chrome.tabs.get = async () => ({ url: 'https://www.starbucks.com/account/for-you' });
      const wrongWalletPage = await executeBoundSpec(walletSpec, 7);
      assert.equal(wrongWalletPage.reason, 'starbucks-account-document-unavailable');
    } finally {
      if (chromeBefore === undefined) delete globalThis.chrome;
      else globalThis.chrome = chromeBefore;
    }
  } finally {
    if (before === undefined) delete globalThis.FsbRecipeIndex;
    else globalThis.FsbRecipeIndex = before;
  }
});

test('Lucid uses its three first-party read hosts and keeps browser-derived IDs out of the caller arguments', async () => {
  const { compileReadCandidate, sampleReadArguments } = await compiler;
  const { lucidReadCohortCases } = await cohortGuide;
  const catalog = require('../extension/utils/capability-catalog.js');
  const { invoke } = require('../extension/utils/capability-router.js');
  const { capabilityFetchInPage } = require('../extension/utils/capability-fetch.js');
  const origin = 'https://lucid.app';
  const userId = 'fixture-111';
  const accountId = 'fixture-222';
  const bootstrapBody = '<script>' + JSON.stringify({ userId, accountId, internalFixture: 'unreturned' }) + '</script>';
  const replayOptions = { invoke, bootstrapBody, bootstrapPath: '/documents', bootstrapAccept: 'text/html,application/json,text/plain,*/*' };
  const prior = globalThis.FsbRecipeIndex;
  const origins = new Set();
  try {
    catalog.seedHeadHandlers();
    globalThis.FsbRecipeIndex = require('../extension/catalog/recipe-index.generated.js');
    for (const { slug, handler, options, payloads } of lucidReadCohortCases()) {
      const entry = catalog.resolve(slug, origin);
      assert.equal(entry.tier, 'T1b', slug);
      assert.ok(entry.legacyHandler, slug);
      assert.deepEqual((await compileReadCandidate(slug, handler, options)).recipe, entry.recipe, slug);
      for (const args of sampleReadArguments(handler.params, options)) {
        for (const payload of payloads) {
          const { migrated, request } = await replayPair(entry.recipe, handler, args, payload, origin, replayOptions);
          const target = new URL(request.url);
          origins.add(target.origin);
          assert.equal(migrated.tier, 'T1b', slug);
          assert.equal(migrated.text, undefined);
          if (options.sessionContext) {
            const id = options.sessionContext === 'lucid-user' ? userId : accountId;
            assert.ok(target.pathname.split('/').includes(id) || target.searchParams.get('userId') === id, slug);
          }
        }
      }
    }
    assert.deepEqual([...origins].sort(), ['https://documents.lucid.app', 'https://userdocslist.lucid.app', 'https://users.lucid.app']);
    const docs = catalog.resolve('lucid.list_documents', origin);
    const missing = await replayPair(docs.recipe, docs.legacyHandler.handler, {}, [], origin,
      { ...replayOptions, bootstrapBody: '<html>Choose an account</html>' });
    assert.equal(missing.migrated.code, 'RECIPE_DOM_FALLBACK_PENDING');
    assert.equal(missing.migrated.data, undefined);
    const invalid = await replayPair(docs.recipe, docs.legacyHandler.handler, {}, { error: 'Fixture result' }, origin, replayOptions);
    assert.equal(invalid.migrated.code, 'RECIPE_RESPONSE_SHAPE_INVALID');
    assert.equal(invalid.migrated.data, undefined);
    const role = catalog.resolve('lucid.get_document_role', origin);
    const plain = await replayPair(role.recipe, role.legacyHandler.handler, { document_id: 'fixture-doc' }, null, origin,
      { invoke, body: 'editor', headers: { 'Content-Type': 'text/plain' } });
    assert.deepEqual(plain.migrated.data, { role: 'editor' });
    const badRole = await replayPair(role.recipe, role.legacyHandler.handler, { document_id: 'fixture-doc' }, { error: 'Fixture result' }, origin, { invoke });
    assert.equal(badRole.migrated.code, 'RECIPE_DOM_FALLBACK_PENDING');

    const opts = { trustedProvenance: 'bundled', tabOrigin: origin };
    const documentEntry = catalog.resolve('lucid.get_document', origin);
    const documentArgs = { document_id: 'fixture-doc' };
    const misbound = { ...documentEntry.recipe, request: { ...documentEntry.recipe.request, lucidHost: 'users.lucid.app' } };
    assert.equal(interpretRecipe(misbound, documentArgs, opts).success, false);
    assert.equal(interpretRecipe(documentEntry.recipe, documentArgs, { ...opts, tabOrigin: 'https://documents.lucid.app' }).success, false);
    assert.equal(interpretRecipe(docs.recipe, { context_id: 'fixture-other' }, { ...opts, sessionContextId: userId }).success, false);
    assert.equal(interpretRecipe(docs.recipe, {}, { ...opts, sessionContextId: '../other' }).success, false);
    const bound = interpretRecipe(documentEntry.recipe, documentArgs, opts);
    assert.equal(bound.success, true);
    const oldFetch = globalThis.fetch;
    const oldLocation = globalThis.location;
    try {
      let calls = 0;
      globalThis.location = { origin };
      globalThis.fetch = async () => { calls++; throw new Error('Unexpected request'); };
      const illegal = [
        { ...bound.spec, url: 'https://other.lucid.app/documents/fixture-doc' },
        { ...bound.spec, url: bound.spec.url + '?redirect=other' },
        { ...bound.spec, followRedirects: true },
        { ...bound.spec, headers: { Accept: 'application/json', Authorization: 'fixture' } },
        { ...bound.spec, method: 'POST' }
      ];
      for (const spec of illegal) assert.equal((await capabilityFetchInPage(spec)).failureKind, 'origin');
      assert.equal(calls, 0);
    } finally {
      globalThis.fetch = oldFetch;
      if (oldLocation === undefined) delete globalThis.location;
      else globalThis.location = oldLocation;
    }
  } finally {
    if (prior === undefined) delete globalThis.FsbRecipeIndex;
    else globalThis.FsbRecipeIndex = prior;
  }
});

test('Starbucks permits only the three pinned ordering reads through POST consent', async () => {
  const { compileStarbucksOrchestraCandidate, sampleReadArguments } = await compiler;
  const { starbucksOrchestraCohortCases } = await cohortGuide;
  const catalog = require('../extension/utils/capability-catalog.js');
  const { FsbConsentGate, invoke } = require('../extension/utils/capability-router.js');
  const before = globalThis.FsbRecipeIndex;
  try {
    catalog.seedHeadHandlers();
    globalThis.FsbRecipeIndex = require('../extension/catalog/recipe-index.generated.js');
    const origin = 'https://www.starbucks.com';
    for (const { slug, handler, payloads } of starbucksOrchestraCohortCases()) {
      const entry = catalog.resolve(slug, origin);
      assert.equal(entry.tier, 'T1b', slug);
      assert.ok(entry.legacyHandler, slug);
      assert.equal(entry.postRead, true, slug);
      assert.deepEqual((await compileStarbucksOrchestraCandidate(slug, handler)).recipe, entry.recipe);
      const consent = await FsbConsentGate.evaluate({ slug, origin, entry });
      assert.equal(consent.sideEffectClass, 'read', slug);
      assert.equal(consent.method, 'POST', slug);
      for (const args of sampleReadArguments(handler.params, { emptyAsMissing: entry.recipe.emptyAsMissing })) {
        for (const data of payloads) {
          const { migrated, request } = await replayPair(entry.recipe, handler, args, { data }, origin, { invoke });
          const payload = JSON.parse(request.body);
          assert.equal(migrated.tier, 'T1b', slug);
          assert.equal(migrated.text, undefined);
          assert.equal(payload.operationId, entry.recipe.request.orchestra.operationId);
          if (slug === 'starbucks.get_previous_orders' && !args.store_number) assert.equal(payload.variables.storeNumber, null);
        }
      }
      const malformed = await replayPair(entry.recipe, handler, sampleReadArguments(handler.params)[0], { errors: [] }, origin, { invoke });
      assert.equal(malformed.migrated.code, 'RECIPE_DOM_FALLBACK_PENDING', slug);
      const changed = structuredClone(entry.recipe);
      changed.request.orchestra.operationId = 'price-order';
      assert.equal(catalog.isReviewedPostRead(changed), false);
      changed.request.orchestra.operationId = entry.recipe.request.orchestra.operationId;
      changed.request.orchestra.variables.order = 'fixture-write';
      assert.equal(catalog.isReviewedPostRead(changed), false);
      assert.equal(interpretRecipe(changed, sampleReadArguments(handler.params)[0], {
        trustedProvenance: 'bundled', tabOrigin: origin
      }).success, false);
    }
  } finally {
    if (before === undefined) delete globalThis.FsbRecipeIndex;
    else globalThis.FsbRecipeIndex = before;
  }
});

test('Pinterest binds exact first-party resources and preserves normalized results and bookmarks', async () => {
  const { compilePinterestReadCandidate, sampleReadArguments } = await compiler;
  const { pinterestReadCohortCases } = await cohortGuide;
  const catalog = require('../extension/utils/capability-catalog.js');
  const { invoke } = require('../extension/utils/capability-router.js');
  const origin = 'https://www.pinterest.com';
  const previous = globalThis.FsbRecipeIndex;
  const cursor = 'fixture/plus+%==';

  try {
    catalog.seedHeadHandlers();
    globalThis.FsbRecipeIndex = require('../extension/catalog/recipe-index.generated.js');
    for (const { slug, handler, resource, payload } of pinterestReadCohortCases()) {
      const entry = catalog.resolve(slug, origin);
      assert.equal(entry.tier, 'T1b', slug);
      assert.ok(entry.legacyHandler, slug);
      assert.deepEqual((await compilePinterestReadCandidate(slug, handler, resource)).recipe, entry.recipe, slug);
      const response = { resource_response: { data: payload, bookmark: cursor }, unused: 'fixture-private-field' };
      for (const args of sampleReadArguments(handler.params, { emptyAsMissing: entry.recipe.emptyAsMissing })) {
        const { migrated, request } = await replayPair(entry.recipe, handler, args, response, origin, { invoke });
        assert.equal(migrated.tier, 'T1b', slug);
        assert.equal(migrated.text, undefined);
        assert.equal(request.headers['x-csrftoken'], 'fixture-pinterest-csrf');
        assert.equal(JSON.stringify(migrated).includes('fixture-private-field'), false);
        if (resource.bookmark) assert.equal(migrated.data.bookmark, cursor);
      }
    }

    const entry = catalog.resolve('pinterest.get_home_feed', origin);
    const next = await replayPair(entry.recipe, entry.legacyHandler.handler, { bookmark: cursor },
      { resource_response: { data: [], bookmark: '' } }, origin, { invoke });
    assert.deepEqual(JSON.parse(new URL(next.request.url).searchParams.get('data')).options.bookmarks, [cursor]);
    const malformed = await replayPair(entry.recipe, entry.legacyHandler.handler, {}, {
      resource_response: { status: 'failure', data: [{ id: 'not-returned' }] }
    }, origin, { invoke });
    assert.equal(malformed.migrated.success, false);
    assert.equal(malformed.migrated.data, undefined);
    assert.equal(catalog.resolve('pinterest.get_current_user', origin).tier, 'T1a');
    const opts = { trustedProvenance: 'bundled', tabOrigin: origin };
    assert.equal(interpretRecipe({ ...entry.recipe, endpoint: '/resource/UserHomefeedResource/delete/' }, {}, opts).success, false);
    assert.equal(interpretRecipe(entry.recipe, {}, { ...opts, tabOrigin: 'https://example.test' }).success, false);
    const board = catalog.resolve('pinterest.get_board_sections', origin);
    assert.equal(interpretRecipe(board.recipe, { board_id: 'fixture', board_url: '//example.test/board' }, opts).success, false);

    const bound = interpretRecipe(entry.recipe, {}, opts);
    assert.equal(bound.success, true);
    const globals = { fetch: globalThis.fetch, document: globalThis.document, location: globalThis.location };
    let requests = 0;
    let status = 200;
    let data = ['fixture-pinterest-csrf'];
    globalThis.location = { origin };
    globalThis.document = { cookie: 'csrftoken=fixture-pinterest-csrf' };
    globalThis.fetch = async (url, init) => {
      requests++;
      assert.equal(init.redirect, 'manual');
      assert.equal(init.mode, 'same-origin');
      const response = new Response(JSON.stringify({ resource_response: { data } }), {
        status, headers: { Location: 'https://elsewhere.example/' }
      });
      Object.defineProperty(response, 'url', { value: new URL(url).href });
      return response;
    };
    try {
      assert.equal((await capabilityFetchInPage({ ...bound.spec, method: 'POST' })).failureKind, 'origin');
      assert.equal((await capabilityFetchInPage({
        ...bound.spec, url: bound.spec.url.replace('/UserHomefeedResource/get/', '/UserHomefeedResource/delete/')
      })).failureKind, 'origin');
      assert.equal(requests, 0);
      const echoed = await capabilityFetchInPage(bound.spec);
      assert.equal(echoed.error, 'pinterest-response-rejected');
      assert.equal(JSON.stringify(echoed).includes('fixture-pinterest-csrf'), false);
      status = 302;
      const redirected = await capabilityFetchInPage(bound.spec);
      assert.deepEqual(redirected, { status, redirected: true, json: null, text: null });
      assert.equal(requests, 2);
      status = 200;
      data = { results: [] };
      const search = catalog.resolve('pinterest.search_pins', origin);
      const searchBound = interpretRecipe(search.recipe, { query: "owner's pins" }, opts);
      assert.equal(searchBound.success, true);
      const escaped = await capabilityFetchInPage(searchBound.spec);
      assert.equal(escaped.redirected, false);
      assert.equal(escaped.finalUrl, new URL(searchBound.spec.url).href);
      assert.deepEqual(escaped.json, { resource_response: { data } });
    } finally {
      for (const [name, value] of Object.entries(globals)) {
        if (value === undefined) delete globalThis[name];
        else globalThis[name] = value;
      }
    }
  } finally {
    if (previous === undefined) delete globalThis.FsbRecipeIndex;
    else globalThis.FsbRecipeIndex = previous;
  }
});

test('Hacker News recipes parse the same documents and preserve page and username bindings', async () => {
  const { compileHtmlReadCandidate, sampleHtmlReadArguments } = await compiler;
  const { htmlReadCohortCases } = await cohortGuide;
  const migration = require('../catalog/recipe-migration.json');
  const operations = new Set(migration.cohorts.flatMap(cohort => cohort.operations));
  const storyHtml = '<table><tr class="athing" id="123"><td><span class="titleline">'
    + '<a href="https://example.test/story">Fixture &amp; story</a></span></td></tr>'
    + '<tr><td><span class="score">42 points</span><a class="hnuser">fixture</a></td></tr>'
    + '<tr class="athing comtr" id="456"><td><span class="commtext">Fixture comment</span></td></tr>'
    + '</table><a class="morelink" href="news?p=2">More</a>';
  const userHtml = '<table><tr><td>user:</td><td>fixture</td></tr><tr><td>karma:</td><td>42</td></tr></table>';
  for (const { slug, handler } of htmlReadCohortCases()) {
    assert.ok(operations.has(slug), slug);
    const recipe = require('../catalog/recipes/cohorts/' + slug + '.json');
    const compiled = await compileHtmlReadCandidate(slug, handler);
    assert.deepEqual(compiled.recipe, recipe, slug);
    for (const args of sampleHtmlReadArguments(handler.params)) {
      const headers = { 'Content-Type': 'text/html' };
      const body = slug === 'hackernews.get_user' ? userHtml : storyHtml;
      const { migrated, request } = await replayPair(recipe, handler, args, null, recipe.origin, { headers, body });
      const query = new URL(request.url).searchParams;
      assert.equal(migrated.success, true, slug);
      assert.equal(migrated.text, undefined, slug);
      assert.equal(query.get('p'), args.page > 1 ? String(args.page) : null, slug);
      if (args.username) assert.equal(query.get('id'), args.username.trim());
      const invalid = await replayPair(recipe, handler, args, null, recipe.origin, { headers, body: '<html>Sign in</html>' });
      assert.equal(invalid.migrated.code, 'RECIPE_DOM_FALLBACK_PENDING', slug);
      assert.equal(invalid.migrated.text, undefined, slug);
    }
  }
  const recipe = require('../catalog/recipes/cohorts/hackernews.list_top_stories.json');
  const handler = require('../catalog/handlers/hackernews.js')[recipe.id];
  const limited = await replayPair(recipe, handler, {}, null, recipe.origin, { status: 429, headers: { 'Retry-After': '2' } });
  assert.equal(classifyRecipeBroken(limited.migrated, recipe).retryAfterMs, 2000);
  const opts = { trustedProvenance: 'bundled', tabOrigin: recipe.origin };
  assert.equal(interpretRecipe({ ...recipe, endpoint: '/login' }, {}, opts).success, false);
  assert.equal(interpretRecipe({ ...recipe, request: { ...recipe.request, query: { unrelated: 'fixture' } } }, {}, opts).success, false);
  assert.equal(interpretRecipe(recipe, {}, { ...opts, trustedProvenance: 'learned' }).success, false);

  const large = await replayPair(recipe, handler, {}, null, recipe.origin, {
    body: '<html>' + ' '.repeat(256 * 1024) + '</html>', headers: { 'Content-Type': 'text/html' }
  });
  assert.equal(classifyRecipeBroken(large.migrated, recipe).code, 'RECIPE_RESPONSE_TOO_LARGE');

  const catalog = require('../extension/utils/capability-catalog.js');
  catalog.seedHeadHandlers();
  const previous = globalThis.FsbRecipeIndex;
  try {
    globalThis.FsbRecipeIndex = require('../extension/catalog/recipe-index.generated.js');
    const entry = catalog.resolve(recipe.id, recipe.origin);
    assert.equal(entry.tier, 'T1b');
    const { invoke } = require('../extension/utils/capability-router.js');
    const { migrated } = await replayPair(entry.recipe, entry.legacyHandler.handler, { page: 2 }, null, recipe.origin, {
      invoke, body: storyHtml, headers: { 'Content-Type': 'text/html' }
    });
    assert.equal(migrated.tier, 'T1b');
    assert.equal(migrated.data.stories[0].title, 'Fixture & story');
  } finally {
    if (previous === undefined) delete globalThis.FsbRecipeIndex;
    else globalThis.FsbRecipeIndex = previous;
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

test('Reddit resolves prefixed names and defaults to the popular listing on the packaged route', async () => {
  await compiler;
  const catalog = require('../extension/utils/capability-catalog.js');
  const { invoke } = require('../extension/utils/capability-router.js');
  const before = globalThis.FsbRecipeIndex;
  try {
    catalog.seedHeadHandlers();
    globalThis.FsbRecipeIndex = require('../extension/catalog/recipe-index.generated.js');
    const origin = 'https://www.reddit.com';
    const profile = catalog.resolve('reddit.get_user', origin);
    const read = await replayPair(profile.recipe, profile.legacyHandler.handler, { username: '/U/fixture  ' }, {
      data: { name: 'fixture', id: 'fixture-id', modhash: 'fixture-unreturned' }
    }, origin, { invoke });
    assert.equal(read.request.url, origin + '/user/fixture/about.json');
    assert.equal(read.migrated.tier, 'T1b');
    assert.equal(read.migrated.data.user.modhash, undefined);
    assert.equal(read.migrated.text, undefined);

    const listing = catalog.resolve('reddit.list_popular_subreddits', origin);
    const first = await replayPair(listing.recipe, listing.legacyHandler.handler, { after: '' }, {
      data: { children: [{ data: { display_name: 'fixture-one' } }], after: 'fixture-next/+=2' }
    }, origin, { invoke });
    assert.equal(first.request.url, origin + '/subreddits/popular.json?limit=25');
    assert.equal(first.migrated.tier, 'T1b');
    const second = await replayPair(listing.recipe, listing.legacyHandler.handler,
      { after: first.migrated.nextCursor }, { data: { children: [], after: null } }, origin, { invoke });
    assert.equal(new URL(second.request.url).searchParams.get('after'), 'fixture-next/+=2');
    const defaults = await replayPair(listing.recipe, listing.legacyHandler.handler,
      { category: 'default' }, { data: { children: [], after: null } }, origin, { invoke });
    assert.equal(new URL(defaults.request.url).pathname, '/subreddits/default.json');
  } finally {
    if (before === undefined) delete globalThis.FsbRecipeIndex;
    else globalThis.FsbRecipeIndex = before;
  }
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

test('reviewed Linear reads preserve mapped results, GraphQL variants, and cursor arguments', async () => {
  const { compileLinearReadCandidate, sampleLinearReadArguments } = await compiler;
  const { linearReadCohortCases } = await cohortGuide;
  const catalog = require('../extension/utils/capability-catalog.js');
  const { invoke, FsbConsentGate } = require('../extension/utils/capability-router.js');
  const viewer = { id: 'fixture-viewer', name: 'Fixture User', email: 'fixture@example.test', active: true };
  const team = { id: 'fixture-team', key: 'DEMO', name: 'Fixture Team' };
  const record = { id: 'fixture-record', name: 'Fixture', title: 'Fixture Title', body: 'Fixture text' };
  const page = (...nodes) => ({ nodes, pageInfo: { hasNextPage: true, endCursor: 'fixture+next/=' } });
  const relations = page({ id: 'fixture-relation', type: 'blocks',
    relatedIssue: { id: 'fixture-related', identifier: 'DEMO-43', state: { name: 'Open' } } });
  const issue = {
    ...record, identifier: 'DEMO-42', state: { name: 'In progress' }, assignee: { displayName: 'Fixture User' },
    team, labels: page({ name: 'Fixture label' }), relations,
    attachments: page(record), comments: page({ ...record, user: viewer }),
    children: page({ id: 'fixture-child', title: 'Fixture Child' }), history: page({ ...record, actor: viewer })
  };
  const project = { ...record, labels: page(record), projectMilestones: page(record), projectUpdates: page(record) };
  const fixtures = {
    GetAttachment: { attachment: record },
    GetCycle: { cycle: { ...record, number: 42 } },
    GetDocument: { document: { ...record, content: 'Fixture document' } },
    GetInitiative: { initiative: { ...record, projects: page(project) } },
    GetIssue: { issue },
    GetIssueByIdentifier: { searchIssues: page(issue) },
    GetMilestone: { projectMilestone: record },
    GetProject: { project },
    GetTeam: { team },
    GetUser: { user: viewer },
    GetViewer: { viewer: { ...viewer, organization: { name: 'Fixture Org', urlKey: 'fixture-org' } } },
    ListAttachments: { issue },
    ListComments: { issue },
    ListCycles: { team: { ...team, cycles: page({ ...record, number: 42 }) } },
    ListDocuments: { documents: page(record) },
    ListInitiatives: { initiatives: page({ ...record, status: 'Active' }) },
    ListIssueHistory: { issue },
    ListIssueRelations: { issue },
    ListIssueRelationsByIdentifier: { searchIssues: page(issue) },
    ListIssues: { issues: page(issue) },
    ListLabels: { issueLabels: page(record) },
    ListMilestones: { project },
    ListProjectLabels: { project },
    ListProjectUpdates: { project },
    ListProjects: { projects: page(project) },
    ListSubIssues: { issue },
    ListTeamMembers: { team: { ...team, members: page(viewer) } },
    ListTeams: { teams: page(team) },
    ListUsers: { users: page(viewer) },
    ListWorkflowStates: { team: { ...team, states: page({ name: 'Later', position: 5 }, { name: 'Earlier', position: 1 }) } },
    SearchIssues: { searchIssues: { ...page(issue), totalCount: 12 } }
  };

  const prior = globalThis.FsbRecipeIndex;
  try {
    catalog.seedHeadHandlers();
    const bundle = require('../extension/catalog/recipe-index.generated.js');
    globalThis.FsbRecipeIndex = bundle;
    const covered = new Set();
    for (const { slug, handler } of linearReadCohortCases()) {
      const entry = catalog.resolve(slug, linearOrigin);
      assert.equal(entry.tier, 'T1b', slug);
      assert.equal(entry.postRead, true, slug);
      assert.ok(entry.legacyHandler, slug);
      assert.deepEqual((await compileLinearReadCandidate(slug, handler)).recipe, entry.recipe, slug);
      for (const args of sampleLinearReadArguments(handler.params)) {
        const bound = interpretRecipe(entry.recipe, args, { trustedProvenance: 'bundled', tabOrigin: linearOrigin });
        assert.equal(bound.success, true, slug);
        const { operationName } = JSON.parse(bound.spec.body);
        assert.ok(fixtures[operationName], operationName);
        covered.add(operationName);
        const payload = { data: fixtures[operationName] };
        const { migrated } = await replayPair(entry.recipe, handler, args, payload, linearOrigin, { invoke });
        assert.equal(migrated.tier, 'T1b', slug);
        assert.equal(migrated.text, undefined);
        const failure = await replayPair(entry.recipe, handler, args, {
          ...payload, errors: [{ message: 'fixture-private-error' }]
        }, linearOrigin, { invoke });
        assert.equal(failure.migrated.code, 'RECIPE_DOM_FALLBACK_PENDING', slug);
        assert.equal(failure.migrated.data, undefined);
        assert.equal(failure.migrated.text, undefined);
      }
    }
    assert.deepEqual([...covered].sort(), Object.keys(fixtures).sort());
    const search = catalog.resolve('linear.search_issues', linearOrigin);
    const readConsent = await FsbConsentGate.evaluate({ origin: linearOrigin, slug: search.recipe.id, method: 'POST', entry: search });
    assert.equal(readConsent.decision, 'allow');
    assert.equal(readConsent.sideEffectClass, 'read');
    const first = await replayPair(search.recipe, search.legacyHandler.handler, { query: '', limit: 100, priority: 0 },
      { data: { issues: page(issue) } }, linearOrigin, { invoke });
    assert.deepEqual(JSON.parse(first.request.body).variables, { first: 50, filter: { priority: { eq: 0 } } });
    assert.equal(first.migrated.data.pagination.end_cursor, 'fixture+next/=');
    const quoted = 'fixture "query"';
    const next = await replayPair(search.recipe, search.legacyHandler.handler, { query: quoted, after: first.migrated.data.pagination.end_cursor },
      { data: { searchIssues: { nodes: [], pageInfo: { hasNextPage: false, endCursor: null }, totalCount: 0 } } },
      linearOrigin, { invoke });
    assert.deepEqual(JSON.parse(next.request.body).variables, { query: quoted, first: 25, after: 'fixture+next/=' });
    assert.equal(next.migrated.data.pagination.has_next_page, false);
    assert.deepEqual(next.migrated.data.issues, []);
    const altered = structuredClone(search.recipe);
    altered.request.linearGraphql[0].query = 'query ListIssues { viewer { id } }';
    assert.equal(catalog.isReviewedPostRead(altered), false);
    assert.equal(catalog.isReviewedPostRead({ ...search.recipe, endpoint: '/other' }), false);
    assert.equal(interpretRecipe(altered, {}, { trustedProvenance: 'bundled', tabOrigin: linearOrigin }).success, false);
    assert.equal(interpretRecipe(search.recipe, {}, { trustedProvenance: 'bundled', tabOrigin: linearApi }).success, false);
    assert.equal(interpretRecipe(search.recipe, { operationName: 'Other' },
      { trustedProvenance: 'bundled', tabOrigin: linearOrigin }).success, false);
    const denied = await replayPair(search.recipe, search.legacyHandler.handler, {}, {}, linearOrigin,
      { invoke, status: 429, headers: { 'Retry-After': '4' } });
    assert.equal(denied.migrated.code, 'RECIPE_RATE_LIMITED');
    const rolledBack = structuredClone(bundle.migration);
    rolledBack.cohorts.find(cohort => cohort.id === 'linear-reads').enabled = false;
    globalThis.FsbRecipeIndex = { ...bundle, migration: rolledBack };
    assert.equal(catalog.resolve(search.recipe.id, linearOrigin).tier, 'T1a');
  } finally {
    if (prior === undefined) delete globalThis.FsbRecipeIndex;
    else globalThis.FsbRecipeIndex = prior;
  }
});

test('Linear page transport fails closed before reading account context for any other destination', async () => {
  await compiler;
  const recipe = require('../catalog/recipes/cohorts/linear.get_viewer.json');
  require('../catalog/handlers/linear.js');
  const { capabilityFetchInPage } = require('../extension/utils/capability-fetch.js');
  const bound = interpretRecipe(recipe, {}, { trustedProvenance: 'bundled', tabOrigin: linearOrigin });
  assert.equal(bound.success, true);
  const before = { location: globalThis.location, localStorage: globalThis.localStorage, fetch: globalThis.fetch };
  let contextReads = 0;
  let requests = 0;
  try {
    globalThis.location = { origin: linearOrigin };
    globalThis.localStorage = { getItem() { contextReads++; return 'invalid JSON'; } };
    globalThis.fetch = async () => { requests++; throw new Error('unexpected fixture request'); };
    for (const spec of [
      { ...bound.spec, url: linearOrigin + '/graphql' },
      { ...bound.spec, url: linearApi + '/graphql?next=fixture' },
      { ...bound.spec, followRedirects: true },
      { ...bound.spec, body: JSON.stringify({ operationName: 'GetViewer', query: 'mutation GetViewer { fixture }', variables: {} }) }
    ]) {
      assert.equal(typeof (await capabilityFetchInPage(spec)).error, 'string');
    }
    globalThis.location = { origin: 'https://fixture.example' };
    assert.equal((await capabilityFetchInPage(bound.spec)).failureKind, 'origin');
    assert.equal(contextReads, 0);
    globalThis.location = { origin: linearOrigin };
    assert.deepEqual(await capabilityFetchInPage(bound.spec), {
      error: 'linear-account-context-unavailable', failureKind: 'auth'
    });
    assert.equal(requests, 0);
  } finally {
    for (const [name, value] of Object.entries(before)) {
      if (value === undefined) delete globalThis[name];
      else globalThis[name] = value;
    }
  }
});

test('packaged Hack2Hire reads preserve signed-in request and response parity', async () => {
  const { hack2hireCohortCases } = await cohortGuide;
  const { sampleReadArguments } = await compiler;
  const catalog = require('../extension/utils/capability-catalog.js');
  const bundle = require('../extension/catalog/recipe-index.generated.js');
  const previous = globalThis.FsbRecipeIndex;
  try {
    const migration = structuredClone(bundle.migration);
    globalThis.FsbRecipeIndex = { ...bundle, migration };
    catalog.seedHeadHandlers();
    for (const { slug, handler, payloads, options } of hack2hireCohortCases()) {
      const entry = catalog.resolve(slug, handler.origin);
      assert.equal(entry.tier, 'T1b', slug);
      assert.equal(entry.legacyHandler.handler.sideEffectClass, 'read');
      const args = sampleReadArguments(handler.params, options);
      for (const [i, input] of args.entries()) {
        const { request, migrated } = await replayPair(entry.recipe, entry.legacyHandler.handler,
          input, payloads[i % payloads.length]);
        assert.equal(migrated.success, true);
        assert.equal(request.redirect, 'manual');
        assert.equal(request.headers.authorization, 'Bearer ' + storageCarrier);
        assert.equal(request.headers['x-user-id'], storageUser);
        assert.equal(migrated.headers, undefined);
      }
      const failed = await replayPair(entry.recipe, entry.legacyHandler.handler, args[0], {
        ...payloads[0], status: { code: 403 }
      });
      assert.equal(failed.migrated.success, false);
      assert.equal(failed.migrated.data, undefined);
      assert.equal(failed.migrated.text, undefined);
    }
    const comments = catalog.resolve('hack2hire.list_question_comments', 'https://www.hack2hire.com').recipe;
    assert.equal(interpretRecipe(comments, {}, { trustedProvenance: 'bundled', tabOrigin: comments.origin }).success, false);
    const { FsbConsentGate } = require('../extension/utils/capability-router.js');
    const entry = catalog.resolve(comments.id, comments.origin);
    const consent = await FsbConsentGate.evaluate({ slug: comments.id, origin: comments.origin, entry });
    assert.equal(consent.sideEffectClass, 'read');
    assert.equal(consent.method, 'GET');
    migration.cohorts.find(cohort => cohort.id === 'hack2hire-reads').enabled = false;
    assert.equal(catalog.resolve(comments.id, comments.origin).tier, 'T1a');
  } finally {
    if (previous === undefined) delete globalThis.FsbRecipeIndex;
    else globalThis.FsbRecipeIndex = previous;
  }
});

test('Hack2Hire storage reads reject other origins and request shapes before reading auth', async () => {
  await cohortGuide;
  require('../catalog/handlers/hack2hire.js');
  const recipe = require('../catalog/recipes/cohorts/hack2hire.get_question.json');
  const options = { trustedProvenance: 'bundled', tabOrigin: recipe.origin };
  const bound = interpretRecipe(recipe, { postId: 'fixture-post' }, options);
  assert.equal(bound.success, true);
  assert.equal(interpretRecipe(recipe, { postId: 'fixture/post' }, options).success, false);
  assert.equal(interpretRecipe(recipe, { postId: 'fixture%2fpost' }, options).success, false);
  assert.equal(interpretRecipe(recipe, { postId: 'fixture-post' }, { ...options, tabOrigin: 'https://evil.example' }).success, false);
  const original = { location: globalThis.location, fetch: globalThis.fetch };
  const originalStorage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  globalThis.location = { origin: recipe.origin };
  let lookups = 0;
  let requests = 0;
  let values = storageFixture;
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true, value: { getItem: name => { lookups++; return values[name] ?? null; } }
  });
  let body = { data: { id: 'fixture-post' } };
  let bodyHeaders;
  let responseType;
  globalThis.fetch = async url => {
    requests++;
    const response = new Response(JSON.stringify(body), { headers: bodyHeaders });
    Object.defineProperty(response, 'url', { value: url });
    if (responseType) Object.defineProperty(response, 'type', { value: responseType });
    return response;
  };
  try {
    const spec = bound.spec;
    for (const override of [
      { url: spec.url.replace('api.hack2hire.com', 'example.test') },
      { url: spec.url + '?user_id=other' },
      { url: spec.url.replace('fixture-post', 'filter') },
      { url: spec.url.replace('fixture-post', 'fixture%2Fpost') },
      { url: spec.url.replace('/algro/v1/post/', '/algro/v1/user/') },
      { origin: 'https://example.test' },
      { method: 'POST' },
      { body: '{}' },
      { followRedirects: true },
      { credentials: 'include' },
      { headers: { ...spec.headers, Authorization: 'fixture-override' } },
      { _authNeed: { kind: 'bearer', tokenKey: 'other' } }
    ]) {
      const rejected = await capabilityFetchInPage({ ...spec, ...override });
      assert.equal(rejected.failureKind, 'origin', JSON.stringify(override));
    }
    assert.equal(lookups, 0);
    assert.equal(requests, 0);
    values = { ...storageFixture, ALGRO_TOKEN: '{incomplete' };
    assert.equal((await capabilityFetchInPage(spec)).failureKind, 'auth');
    values = { ...storageFixture, USER_ID: undefined };
    assert.equal((await capabilityFetchInPage(spec)).failureKind, 'auth');
    assert.equal(requests, 0);
    values = storageFixture;
    body = { data: { credentialEcho: storageCarrier } };
    const echo = await capabilityFetchInPage(spec);
    assert.equal(echo.failureKind, 'auth');
    assert.equal(JSON.stringify(echo).includes(storageCarrier), false);
    body = { data: { id: 'fixture-post' } };
    bodyHeaders = { 'Retry-After': storageCarrier };
    assert.equal((await capabilityFetchInPage(spec)).failureKind, 'auth');
    bodyHeaders = undefined;
    responseType = 'opaqueredirect';
    const redirect = await capabilityFetchInPage(spec);
    assert.equal(redirect.redirected, true);
    assert.equal(redirect.json, null);
    assert.equal(redirect.finalUrl, undefined);
  } finally {
    if (originalStorage) Object.defineProperty(globalThis, 'localStorage', originalStorage);
    else delete globalThis.localStorage;
    for (const [name, value] of Object.entries(original)) {
      if (value === undefined) delete globalThis[name];
      else globalThis[name] = value;
    }
  }
});

test('Snowflake page reads project session data and replay fixed entity reads on the owned tab', async () => {
  await compiler;
  const { executeBoundPageRead } = require('../extension/utils/capability-fetch.js');
  const catalog = require('../extension/utils/capability-catalog.js');
  const { invoke } = require('../extension/utils/capability-router.js');
  const origin = 'https://app.snowflake.com';
  const tabId = 7;
  const url = origin + '/fixture-account?code=private-fixture#private-fragment';
  const appServerUrl = 'https://fixture.snowflakecomputing.com';
  const cursor = 'fixture+next/=';
  const user = { id: 'fixture-user', email: 'reader@example.test' };
  const org = { id: '42', shortName: 'FIXTURE' };
  const role = 'FIXTURE_READER';
  const requests = [];
  const injections = [];
  let directRequests = 0;
  let failEntities = false;
  const saved = Object.fromEntries(['FsbRecipeIndex', 'chrome', 'location', 'numeracy', 'fetch'].map(key => [key, globalThis[key]]));
  const ctx = { origin, tabId, url, executeBoundPageRead };
  require('../extension/catalog/handlers/snowflake.js');
  catalog.seedHeadHandlers();
  globalThis.FsbRecipeIndex = require('../extension/catalog/recipe-index.generated.js');
  globalThis.location = { origin, href: url };
  globalThis.numeracy = {
    api: { backendHttp: { getRequestContext: () => ({
      appServerUrl: appServerUrl + '?code=private-fixture',
      decodedUserKey: 'private-decoded-key', userKey: 'private-user-key', role
    }) } },
    pageState: { user },
    stores: { organization: { activeOrg: org }, entity: { api: { async post(request) {
      requests.push(request);
      if (failEntities) throw new Error('private-fixture entity failure');
      const { types: [type], from } = JSON.parse(request.data.options);
      const id = type + (from ? '-second' : '-first');
      return { entities: [
        { entityId: id, entityType: type, info: {
          name: 'Fixture ' + id, url: '/worksheets/' + id, folderId: 'folder-1', role, hidden: 'private-fixture'
        } },
        type === 'dashboard' ? null : { entityType: 'unrequested', info: { name: 'Exclude this' } }
      ], next: from ? '' : cursor };
    } } } }
  };
  globalThis.fetch = async () => {
    directRequests++;
    throw new Error('Unexpected direct request');
  };
  globalThis.chrome = {
    tabs: { get: async id => {
      assert.equal(id, tabId);
      return { id, url };
    } },
    scripting: { executeScript: async ({ world, target, func, args }) => {
      assert.equal(world, 'MAIN');
      assert.deepEqual(target, { tabId });
      injections.push(args[0]);
      const result = await func(...args);
      assert.doesNotMatch(JSON.stringify(result), /private-fixture|private-fragment|private-decoded-key|private-user-key/);
      return [{ result }];
    } }
  };
  try {
    const replay = async (action, args, expected) => {
      const slug = 'snowflake.' + action;
      const entry = catalog.resolve(slug, origin);
      assert.equal(entry.tier, 'T1b', slug);
      assert.equal(entry.legacyHandler.tier, 'T1a', slug);
      const legacy = await entry.legacyHandler.handler.handle(args, ctx);
      const migrated = await invoke(slug, args, ctx);
      assert.equal(migrated.tier, 'T1b', slug);
      assert.equal(migrated.success, true, slug);
      assert.equal(migrated.status, 200, slug);
      assert.deepEqual(migrated.data, expected, slug);
      assert.deepEqual(legacy, { success: true, status: 200, data: expected });
      return migrated.data;
    };
    await replay('diagnose', {}, {
      available: true, url: origin + '/fixture-account', hasRequestContext: true, appServerUrl, role,
      hasUser: true, orgId: org.id, storeKeys: ['organization', 'entity'], hasNufetch: false
    });
    await replay('get_session', {}, { userEmail: user.email, role, orgId: org.id, orgShortName: org.shortName, appServerUrl });
    assert.equal(requests.length, 0);

    const expectedRequest = (type, limit, from) => ({
      path: '/organizations/' + org.id + '/entities/list',
      data: {
        options: JSON.stringify({
          sort: { col: 'modified', dir: 'desc' }, limit, owner: null, types: [type],
          showNeverViewed: 'if-invited', excludeModels: true, ...(from ? { from } : {})
        }),
        location: type === 'dashboard' ? 'dashboards' : 'worksheets'
      }
    });
    const expectedEntity = (type, page) => {
      const id = type + '-' + page;
      return {
        entityId: id, name: 'Fixture ' + id, created: '', modified: '', url: '/worksheets/' + id, visibility: '',
        ...(type === 'query' ? { folderId: 'folder-1', role, queryLanguage: 'sql' } : {})
      };
    };
    for (const [key, type] of [['worksheets', 'query'], ['folders', 'folder'], ['dashboards', 'dashboard']]) {
      const action = 'list_' + key;
      const first = await replay(action, {}, { [key]: [expectedEntity(type, 'first')], cursor });
      await replay(action, { limit: 1, cursor: first.cursor }, { [key]: [expectedEntity(type, 'second')], cursor: '' });
      assert.deepEqual(requests.splice(0), [
        expectedRequest(type, 50), expectedRequest(type, 50), expectedRequest(type, 1, cursor), expectedRequest(type, 1, cursor)
      ]);
    }

    const opts = { trustedProvenance: 'bundled', tabOrigin: origin };
    const recipe = catalog.resolve('snowflake.list_worksheets', origin).recipe;
    for (const action of ['get_context', 'list_entities', 'get_query', 'run_query']) {
      assert.equal(interpretRecipe({ ...recipe, id: 'snowflake.' + action, pageRead: { ...recipe.pageRead, action } }, {}, opts).success, false);
    }
    for (const args of [{ org_id: 'different-org' }, { owner: 'other-user' }, { types: ['folder'] }, { limit: 101 }]) {
      assert.equal(interpretRecipe(recipe, args, opts).success, false);
    }
    const request = { origin, namespace: 'snowflake', action: 'list_worksheets', args: {} };
    const beforeMismatch = injections.length;
    assert.equal((await executeBoundPageRead({ ...request, origin: appServerUrl }, tabId)).code, 'RECIPE_ORIGIN_MISMATCH');
    assert.equal(injections.length, beforeMismatch);
    globalThis.location = { origin: appServerUrl, href: appServerUrl + '/' };
    assert.equal((await executeBoundPageRead(request, tabId)).code, 'RECIPE_ORIGIN_MISMATCH');
    globalThis.location = { origin, href: url };
    org.id = 'path/escape';
    assert.equal((await executeBoundPageRead(request, tabId)).code, 'RECIPE_DOM_FALLBACK_PENDING');
    org.id = '42';
    globalThis.numeracy.pageState = {};
    assert.equal((await executeBoundPageRead(request, tabId)).code, 'RECIPE_DOM_FALLBACK_PENDING');
    globalThis.numeracy.pageState = { user };
    assert.equal(requests.length, 0);
    failEntities = true;
    assert.equal((await executeBoundPageRead(request, tabId)).code, 'RECIPE_DOM_FALLBACK_PENDING');
    assert.deepEqual(requests.splice(0), [expectedRequest('query', 50)]);
    failEntities = false;

    const index = globalThis.FsbRecipeIndex;
    globalThis.FsbRecipeIndex = { ...index, migration: {
      ...index.migration, cohorts: index.migration.cohorts.map(cohort =>
        cohort.id === 'snowflake-page-reads' ? { ...cohort, enabled: false } : cohort)
    } };
    const rollback = await invoke(recipe.id, { limit: 1 }, ctx);
    assert.equal(rollback.tier, 'T1a');
    assert.deepEqual(rollback.data, { worksheets: [expectedEntity('query', 'first')], cursor });
    assert.deepEqual(requests, [expectedRequest('query', 1)]);
    assert.equal(directRequests, 0);
  } finally {
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) delete globalThis[key];
      else globalThis[key] = value;
    }
  }
});

test('packaged Todoist reads preserve browser requests and mapped task data through the router', async () => {
  const { todoistCohortCases } = await cohortGuide;
  const { sampleReadArguments } = await compiler;
  const catalog = require('../extension/utils/capability-catalog.js');
  const { FsbConsentGate, invoke } = require('../extension/utils/capability-router.js');
  const bundle = require('../extension/catalog/recipe-index.generated.js');
  const previous = globalThis.FsbRecipeIndex;
  try {
    const migration = structuredClone(bundle.migration);
    globalThis.FsbRecipeIndex = { ...bundle, migration };
    catalog.seedHeadHandlers();
    for (const { slug, handler, payloads, options } of todoistCohortCases()) {
      const entry = catalog.resolve(slug, handler.origin);
      assert.equal(entry.tier, 'T1b', slug);
      assert.equal(entry.legacyHandler.handler.sideEffectClass, 'read');
      const args = slug === 'todoist.list_comments' ? [{ task_id: 'fixture-task' }, { project_id: 'fixture-project' },
        { task_id: '', project_id: 'fixture-project' }] : sampleReadArguments(handler.params, options);
      for (const input of args) {
        for (const payload of payloads) {
          const { request, migrated } = await replayPair(entry.recipe, entry.legacyHandler.handler,
            input, payload, handler.origin, { invoke });
          assert.equal(migrated.tier, 'T1b', slug);
          assert.equal(request.credentials, 'include');
          assert.equal(request.redirect, 'manual');
          assert.equal(request.headers.authorization, 'Bearer ' + storageCarrier);
          assert.equal(request.headers['x-user-id'], undefined);
          assert.equal(migrated.headers, undefined);
          assert.equal(JSON.stringify(migrated).includes('unreturned'), false);
          assert.equal(Object.hasOwn(migrated.data, 'next_cursor'), Object.hasOwn(payload, 'next_cursor'));
          assert.equal(migrated.data.next_cursor, payload.next_cursor);
        }
      }
      const failed = await replayPair(entry.recipe, entry.legacyHandler.handler, args[0], {
        ...payloads[0], error: 'Fixture vendor error'
      });
      assert.equal(failed.migrated.responseShapeMismatch, true);
      assert.equal(failed.migrated.data, undefined);
      assert.equal(failed.migrated.text, undefined);
    }
    const origin = 'https://app.todoist.com';
    const entry = catalog.resolve('todoist.get_task', origin);
    const consent = await FsbConsentGate.evaluate({ slug: entry.recipe.id, origin, entry });
    assert.equal(consent.sideEffectClass, 'read');
    assert.equal(consent.method, 'GET');
    assert.equal(catalog.resolve('todoist.create_task', origin).tier, 'T1a');
    const limited = await replayPair(entry.recipe, entry.legacyHandler.handler, { task_id: 'fixture-task' }, {
      error: 'Fixture rate limit'
    }, origin, { invoke, status: 429, headers: { 'Retry-After': '2' } });
    assert.equal(limited.migrated.code, 'RECIPE_RATE_LIMITED');
    assert.equal(limited.migrated.retryAfterMs, 2000);
    migration.cohorts.find(cohort => cohort.id === 'todoist-reads').enabled = false;
    assert.equal(catalog.resolve(entry.recipe.id, origin).tier, 'T1a');
  } finally {
    if (previous === undefined) delete globalThis.FsbRecipeIndex;
    else globalThis.FsbRecipeIndex = previous;
  }
});

test('Todoist storage transport stays on the selected browser origin and requires a valid User object', async () => {
  await cohortGuide;
  require('../catalog/handlers/todoist.js');
  const recipe = require('../catalog/recipes/cohorts/todoist.get_task.json');
  const bound = interpretRecipe(recipe, { task_id: 'fixture-task' }, {
    trustedProvenance: 'bundled', tabOrigin: recipe.origin
  });
  assert.equal(bound.success, true);
  const original = { location: globalThis.location, fetch: globalThis.fetch };
  const originalStorage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  globalThis.location = { origin: recipe.origin };
  let lookups = 0;
  let requests = 0;
  let user = storageFixture.User;
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true, value: { getItem: name => {
      lookups++;
      assert.equal(name, 'User');
      return user;
    } }
  });
  globalThis.fetch = async () => { requests++; throw new Error('Fixture error containing ' + storageCarrier); };
  try {
    const spec = bound.spec;
    for (const override of [
      { url: spec.url.replace('app.todoist.com', 'api.todoist.com') },
      { url: spec.url.replace('/api/v1/tasks/', '/api/v1/sync/') },
      { url: spec.url + '?public_key=foreign' },
      { origin: 'https://api.todoist.com' },
      { method: 'DELETE' },
      { credentials: 'omit' },
      { followRedirects: true }
    ]) {
      assert.equal((await capabilityFetchInPage({ ...spec, ...override })).failureKind, 'origin');
    }
    assert.equal(lookups, 0);
    assert.equal(requests, 0);
    for (const stored of [null, 'malformed', JSON.stringify('wrong type'), JSON.stringify({ user_id: 'missing-token' })]) {
      user = stored;
      assert.equal((await capabilityFetchInPage(spec)).failureKind, 'auth');
    }
    assert.equal(requests, 0);
    user = storageFixture.User;
    const failed = await capabilityFetchInPage(spec);
    assert.equal(failed.failureKind, 'network');
    assert.equal(JSON.stringify(failed).includes(storageCarrier), false);
    assert.equal(requests, 1);
  } finally {
    if (originalStorage) Object.defineProperty(globalThis, 'localStorage', originalStorage);
    else delete globalThis.localStorage;
    for (const [name, value] of Object.entries(original)) {
      if (value === undefined) delete globalThis[name];
      else globalThis[name] = value;
    }
  }
});

test('packaged Datadog reads keep the legacy requests, results and failures', async () => {
  await compiler;
  require('../extension/catalog/handlers/datadog.js');
  const catalog = require('../extension/utils/capability-catalog.js');
  const { FsbConsentGate, invoke } = require('../extension/utils/capability-router.js');
  const bundle = require('../extension/catalog/recipe-index.generated.js');
  const previous = globalThis.FsbRecipeIndex;
  const origin = 'https://app.datadoghq.com';
  const cases = {
    'datadog.get_service_dependencies': {
      requests: [
        [{ service_name: 'fixture-web' }, '/api/v1/service_dependencies/fixture-web?env=production'],
        [{ service_name: 'fixture web/a&é%', env: 'fixture staging&é' },
          '/api/v1/service_dependencies/fixture%20web%2Fa%26%C3%A9%25?env=fixture%20staging%26%C3%A9']
      ],
      payloads: [{ name: 'fixture-web', calls: ['fixture-db'], called_by: ['fixture-edge'] },
        { calls: [], called_by: [] }, {}, []],
      invalid: [{ calls: ['fixture-db'], errors: ['Fixture forbidden'] }, { name: 'fixture-web', error: 'Fixture error' }, 'fixture'],
      blank: [{ service_name: '' }, { service_name: 'fixture-web', env: '' }]
    },
    'datadog.list_metric_tags': {
      requests: [
        [{ metric_name: 'system.cpu.user' }, '/api/ui/metrics/all-tags/system.cpu.user'],
        [{ metric_name: 'fixture metric/a&é%' }, '/api/ui/metrics/all-tags/fixture%20metric%2Fa%26%C3%A9%25']
      ],
      payloads: [{ tags: ['host:fixture-a', 'env:fixture'] }, { tags: [] }, {}],
      invalid: [{ tags: ['host:fixture-a'], errors: ['Fixture forbidden'] }, { tags: [], error: 'Fixture error' },
        { tags: 'host:fixture-a' }, { tags: null }, ['host:fixture-a']],
      blank: [{ metric_name: '' }]
    },
    'datadog.list_monitor_tags': {
      requests: [[{}, '/api/v1/monitor/tags']],
      payloads: [{ tags: ['env:fixture', 'team:fixture'] }, { tags: [] }, {}],
      invalid: [{ tags: ['env:fixture'], errors: ['Fixture forbidden'] }, { tags: {} }, ['env:fixture']],
      blank: []
    }
  };
  try {
    const migration = structuredClone(bundle.migration);
    globalThis.FsbRecipeIndex = { ...bundle, migration };
    catalog.seedHeadHandlers();
    for (const [slug, { requests, payloads, invalid, blank }] of Object.entries(cases)) {
      const entry = catalog.resolve(slug, origin);
      const handler = entry.legacyHandler.handler;
      assert.equal(entry.tier, 'T1b', slug);
      assert.equal(entry.recipe.origin, origin);
      assert.equal(entry.recipe.tenantFamily, undefined);
      assert.equal(handler.sideEffectClass, 'read');
      const consent = await FsbConsentGate.evaluate({ slug, origin, entry });
      assert.equal(consent.sideEffectClass, 'read');
      assert.equal(consent.method, 'GET');
      for (const [args, path] of requests) {
        for (const payload of payloads) {
          const { legacy, migrated, request } = await replayPair(entry.recipe, handler, args, payload, origin, { invoke });
          assert.equal(legacy.success, true, slug);
          assert.equal(migrated.tier, 'T1b', slug);
          assert.equal(request.url, origin + path);
          assert.equal(request.method, 'GET');
          assert.equal(request.credentials, 'include');
          assert.equal(request.redirect, 'manual');
          assert.deepEqual(request.headers, { accept: 'application/json' });
          assert.deepEqual(migrated.data, payload);
        }
      }
      // A broken read quarantines the bundled route for the session; clear it before the next replay.
      const routed = async (...input) => {
        try {
          return await invoke(...input);
        } finally {
          catalog.clearBundledQuarantine(slug);
        }
      };
      for (const [args] of requests) {
        for (const payload of invalid) {
          const failed = await replayPair(entry.recipe, handler, args, payload, origin, { invoke: routed });
          assert.equal(failed.legacy.success, false, slug + ' ' + JSON.stringify(payload));
          assert.equal(failed.migrated.success, false, slug + ' ' + JSON.stringify(payload));
          assert.equal(failed.migrated.code, 'RECIPE_RESPONSE_SHAPE_INVALID', slug + ' ' + JSON.stringify(payload));
          assert.equal(failed.migrated.data, undefined);
          assert.equal(failed.migrated.text, undefined);
        }
        for (const [status, code] of [[401, 'RECIPE_LOGGED_OUT'], [403, 'RECIPE_FORBIDDEN'], [429, 'RECIPE_RATE_LIMITED']]) {
          const denied = await replayPair(entry.recipe, handler, args, { errors: ['Fixture denied'] }, origin, {
            invoke: routed, status, headers: status === 429 ? { 'Retry-After': '2' } : {}
          });
          assert.equal(denied.legacy.success, false);
          assert.equal(denied.migrated.success, false);
          assert.equal(denied.migrated.code, code, slug + ' ' + status);
          assert.equal(denied.migrated.data, undefined);
          assert.equal(denied.migrated.text, undefined);
        }
        const moved = await replayPair(entry.recipe, handler, args, payloads[0], origin, {
          invoke: routed, status: 302, headers: { Location: 'https://elsewhere.example.test/' }
        });
        assert.equal(moved.legacy.success, false);
        assert.equal(moved.migrated.success, false);
        assert.equal(moved.migrated.data, undefined);
        assert.equal(moved.migrated.text, undefined);
      }
      for (const args of blank) {
        assert.equal(interpretRecipe(entry.recipe, args, { trustedProvenance: 'bundled', tabOrigin: origin }).success, false);
        let calls = 0;
        const saved = globalThis.fetch;
        globalThis.fetch = async () => { calls++; throw new Error('blank input must not reach the vendor'); };
        try {
          const out = await invoke(slug, args, { origin, tabId: 7, url: origin + '/apm/home' });
          assert.equal(out.code, 'RECIPE_SCHEMA_INVALID', slug + ' ' + JSON.stringify(args));
          assert.equal(calls, 0);
        } finally {
          globalThis.fetch = saved;
        }
      }
      const bound = interpretRecipe(entry.recipe, requests[0][0], { trustedProvenance: 'bundled', tabOrigin: origin });
      assert.equal(bound.success, true);
      for (const tabUrl of ['https://us3.datadoghq.com/apm/home', 'https://app.datadoghq.eu/apm/home',
        'https://app.datadoghq.com.example.test/apm/home', 'http://app.datadoghq.com/apm/home']) {
        const saved = { chrome: globalThis.chrome, fetch: globalThis.fetch };
        let calls = 0;
        globalThis.fetch = async () => { calls++; throw new Error('another site must not be read'); };
        globalThis.chrome = { tabs: { get: async id => ({ id, url: tabUrl }) }, scripting: { executeScript: async () => {
          calls++;
          return [{ result: null }];
        } } };
        try {
          assert.equal((await executeBoundSpec(bound.spec, 7)).code, 'RECIPE_ORIGIN_MISMATCH', tabUrl);
          assert.equal(calls, 0);
        } finally {
          globalThis.chrome = saved.chrome;
          globalThis.fetch = saved.fetch;
        }
      }
    }
    for (const [slug, args] of [['datadog.get_service_dependencies', { service_name: '..' }],
      ['datadog.list_metric_tags', { metric_name: '..' }]]) {
      const recipe = catalog.resolve(slug, origin).recipe;
      const dotted = interpretRecipe(recipe, args, { trustedProvenance: 'bundled', tabOrigin: origin });
      assert.equal(dotted.code, 'RECIPE_ORIGIN_MISMATCH', slug);
    }
    migration.cohorts.find(cohort => cohort.id === 'datadog-reads').enabled = false;
    for (const slug of Object.keys(cases)) assert.equal(catalog.resolve(slug, origin).tier, 'T1a', slug);
  } finally {
    if (previous === undefined) delete globalThis.FsbRecipeIndex;
    else globalThis.FsbRecipeIndex = previous;
  }
});

const pricelineOrigin = 'https://www.priceline.com';

async function pricelineRecipeRun(recipe, args, { tabUrl = pricelineOrigin + '/', body = '{}', status = 200, headers = {} } = {}) {
  const tab = new URL(tabUrl);
  const requests = [];
  const original = { fetch: globalThis.fetch, chrome: globalThis.chrome, location: globalThis.location };
  globalThis.location = { origin: tab.origin, href: tab.href };
  globalThis.fetch = async (url, init) => {
    requests.push({ url, init });
    const response = new Response(body, { status, headers: { 'Content-Type': 'application/json', ...headers } });
    Object.defineProperty(response, 'url', { value: new URL(url).href });
    return response;
  };
  globalThis.chrome = {
    tabs: { get: async id => ({ id, url: tab.href }) },
    scripting: { executeScript: async ({ func, args: scriptArgs }) => [{ result: await func(...scriptArgs) }] }
  };
  try {
    const bound = interpretRecipe(recipe, args, { trustedProvenance: 'bundled', tabOrigin: tab.origin });
    return { bound, requests, result: bound.success ? await executeBoundSpec(bound.spec, 7) : bound };
  } finally {
    for (const [name, value] of Object.entries(original)) {
      if (value === undefined) delete globalThis[name];
      else globalThis[name] = value;
    }
  }
}

async function pricelineLegacyRequest(handler, args) {
  const specs = [];
  await handler.handle(args, {
    origin: pricelineOrigin, tabId: 7,
    executeBoundSpec: async spec => {
      specs.push(spec);
      return { success: true, status: 200, data: { searchItems: [] } };
    }
  });
  assert.equal(specs.length, 1);
  return specs[0];
}

test('packaged Priceline autosuggest reads keep handler requests and projections through the router', async () => {
  const { cohortCases } = await cohortGuide;
  const { sampleReadArguments } = await compiler;
  const catalog = require('../extension/utils/capability-catalog.js');
  const { FsbConsentGate, invoke } = require('../extension/utils/capability-router.js');
  const bundle = require('../extension/catalog/recipe-index.generated.js');
  const previous = globalThis.FsbRecipeIndex;
  try {
    const migration = structuredClone(bundle.migration);
    globalThis.FsbRecipeIndex = { ...bundle, migration };
    catalog.seedHeadHandlers();
    const cases = cohortCases().filter(({ slug }) => slug.startsWith('priceline.'));
    assert.deepEqual(cases.map(({ slug }) => slug),
      ['priceline.search_airports', 'priceline.search_locations', 'priceline.search_points_of_interest']);
    for (const { slug, handler, options, payloads } of cases) {
      const entry = catalog.resolve(slug, pricelineOrigin);
      assert.equal(entry.tier, 'T1b', slug);
      assert.equal(entry.legacyHandler.handler, handler);
      for (const args of sampleReadArguments(handler.params, options)) {
        for (const payload of payloads) {
          const { request, migrated, legacy } = await replayPair(entry.recipe, handler, args, payload, pricelineOrigin, { invoke });
          assert.equal(migrated.tier, 'T1b', slug);
          assert.equal(request.method, 'GET');
          assert.equal(request.mode, 'same-origin');
          assert.equal(request.credentials, 'include');
          assert.equal(request.redirect, 'manual');
          assert.deepEqual(request.headers, { accept: 'application/json' });
          assert.equal(migrated.text, undefined);
          assert.equal(JSON.stringify(migrated).includes('fixture-unreturned'), false);
          assert.deepEqual(Object.keys(migrated.data), Object.keys(legacy.data));
        }
      }
      const consent = await FsbConsentGate.evaluate({ slug, origin: pricelineOrigin, entry });
      assert.equal(consent.sideEffectClass, 'read');
      assert.equal(consent.method, 'GET');
    }
    const [first, , third] = cases;
    const located = await replayPair(catalog.resolve(first.slug, pricelineOrigin).recipe, first.handler, { keyword: 'Fixture' },
      first.payloads[0], pricelineOrigin, { invoke });
    assert.deepEqual(located.migrated.data.airports.slice(0, 2), [
      { id: 'JFK', type: 'AIRPORT', display_name: 'Fixture City - Fixture Intl (JFK)', city_name: 'Fixture City',
        state_code: 'NY', country_code: 'US', latitude: 40.64, longitude: -73.78, timezone: 'America/New_York' },
      { id: 'NYC', type: 'GDS_CITY', display_name: '', city_name: '', state_code: '', country_code: '',
        latitude: 0, longitude: 0, timezone: '' }
    ]);
    const places = await replayPair(catalog.resolve(third.slug, pricelineOrigin).recipe, third.handler, {},
      third.payloads[0], pricelineOrigin, { invoke });
    assert.deepEqual(places.migrated.data.points_of_interest.slice(0, 2), [
      { id: '4321', name: 'Fixture City', type: 'CITY', city_name: 'Fixture City', state_code: 'NY', country_code: 'US',
        country_name: '', latitude: 40.71, longitude: -74.01, display_line_1: 'Fixture City, NY', display_line_2: '' },
      { id: 'fixture-poi', name: 'Fixture Landmark', type: '', city_name: '', state_code: '', country_code: '',
        country_name: '', latitude: 1, longitude: 0, display_line_1: '', display_line_2: '1e+21' }
    ]);
    const empty = await replayPair(catalog.resolve(third.slug, pricelineOrigin).recipe, third.handler, {},
      { searchItems: [] }, pricelineOrigin, { invoke });
    assert.deepEqual(empty.migrated.data, { points_of_interest: [] });
    migration.cohorts.find(cohort => cohort.id === 'priceline-reads').enabled = false;
    for (const { slug } of cases) assert.equal(catalog.resolve(slug, pricelineOrigin).tier, 'T1a', slug);
  } finally {
    if (previous === undefined) delete globalThis.FsbRecipeIndex;
    else globalThis.FsbRecipeIndex = previous;
  }
});

test('Priceline airport keywords stay inside one flight autocomplete path segment', async () => {
  await compiler;
  const recipe = require('../catalog/recipes/cohorts/priceline.search_airports.json');
  const handler = require('../catalog/handlers/priceline.js')[recipe.id];
  const payload = { searchItems: [{ id: 'SDF', subType: 'AIRPORT' }] };
  const keywords = ['new york', 'JFK', ' ', 'a/b', 'a/../../pws', '100%', '%2e%2e', 'what?x=1', 'c#d', 'a&b=c', 'São Paulo',
    '東京', 'x\\y', '...', '.a'];
  for (const keyword of keywords) {
    const { request } = await replayPair(recipe, handler, { keyword }, payload);
    const segments = new URL(request.url).pathname.split('/');
    assert.equal(request.url, pricelineOrigin + '/svcs/ac/index/flights/' + encodeURIComponent(keyword) + '/0/9/0/0', keyword);
    assert.equal(new URL(request.url).search, '', keyword);
    assert.deepEqual(segments.slice(0, 5), ['', 'svcs', 'ac', 'index', 'flights'], keyword);
    assert.deepEqual(segments.slice(6), ['0', '9', '0', '0'], keyword);
    assert.equal(decodeURIComponent(segments[5]), keyword);
  }
  // A dot segment would move the handler's request to another route, so the
  // recipe refuses it before any request is made.
  for (const [keyword, escapedPath] of [['.', '/svcs/ac/index/flights/0/9/0/0'], ['..', '/svcs/ac/index/0/9/0/0']]) {
    assert.equal(new URL((await pricelineLegacyRequest(handler, { keyword })).url).pathname, escapedPath);
    const { bound, requests } = await pricelineRecipeRun(recipe, { keyword });
    assert.equal(bound.code, 'RECIPE_ORIGIN_MISMATCH', keyword);
    assert.equal(bound.reason, 'request-target', keyword);
    assert.equal(requests.length, 0);
  }
  for (const keyword of ['', 7, null]) {
    const { bound, requests } = await pricelineRecipeRun(recipe, { keyword });
    assert.equal(bound.code, 'RECIPE_SCHEMA_INVALID', String(keyword));
    assert.equal(requests.length, 0);
  }
  assert.deepEqual(recipe.params, { ...handler.params, properties: { ...handler.params.properties } });
});

test('Priceline points of interest keep the handler limit default and send each city key it sends', async () => {
  await compiler;
  const recipe = require('../catalog/recipes/cohorts/priceline.search_points_of_interest.json');
  const handler = require('../catalog/handlers/priceline.js')[recipe.id];
  const payload = { searchItems: [{ id: 'fixture-poi', itemName: 'Fixture Landmark', type: 'POI' }] };
  const cases = [
    [{}, '?numGenAiPOIs=10'],
    [{ limit: 1 }, '?numGenAiPOIs=1'],
    [{ limit: 20 }, '?numGenAiPOIs=20'],
    [{ city_id: '3000016152' }, '?numGenAiPOIs=10&cityId=3000016152'],
    [{ city_name: 'New York' }, '?numGenAiPOIs=10&cityName=New%20York'],
    [{ city_id: '3000016152', city_name: 'New York', limit: 3 }, '?numGenAiPOIs=3&cityId=3000016152&cityName=New%20York'],
    [{ city_id: '', city_name: 'Fixture & Co/é' }, '?numGenAiPOIs=10&cityName=Fixture%20%26%20Co%2F%C3%A9'],
    [{ city_id: 'fixture-city', city_name: '' }, '?numGenAiPOIs=10&cityId=fixture-city'],
    [{ city_id: '', city_name: '' }, '?numGenAiPOIs=10'],
    [{ city_id: ' ' }, '?numGenAiPOIs=10&cityId=%20']
  ];
  for (const [args, search] of cases) {
    const { request, legacy } = await replayPair(recipe, handler, args, payload);
    assert.equal(request.url, pricelineOrigin + '/pws/v0/index/relax/search/topPOIByCityIdOrCityName' + search, JSON.stringify(args));
    assert.equal((await pricelineLegacyRequest(handler, args)).url, request.url);
    assert.equal(legacy.data.points_of_interest[0].name, 'Fixture Landmark');
  }
  for (const args of [{ limit: 0 }, { limit: 21 }, { limit: 2.5 }, { limit: '10' }, { limit: null }, { city_id: 7 }, { city: 'x' }]) {
    const { bound, requests } = await pricelineRecipeRun(recipe, args);
    assert.equal(bound.code, 'RECIPE_SCHEMA_INVALID', JSON.stringify(args));
    assert.equal(requests.length, 0);
  }
  const locations = require('../catalog/recipes/cohorts/priceline.search_locations.json');
  const locationHandler = require('../catalog/handlers/priceline.js')[locations.id];
  for (const keyword of ['New York', 'a&b=c/d?#', '100%', 'Zürich']) {
    const { request } = await replayPair(locations, locationHandler, { keyword }, payload);
    assert.equal(request.url, pricelineOrigin + '/pws/v0/index/relax/search/autoSuggest?keyword=' + encodeURIComponent(keyword));
  }
});

test('Priceline reads fail closed on vendor errors, denied scope, redirects and other origins', async () => {
  await compiler;
  const handlers = require('../catalog/handlers/priceline.js');
  const row = { id: 'fixture-poi', itemName: 'Fixture Landmark' };
  for (const slug of ['priceline.search_airports', 'priceline.search_locations', 'priceline.search_points_of_interest']) {
    const recipe = require('../catalog/recipes/cohorts/' + slug + '.json');
    const handler = handlers[slug];
    const args = slug === 'priceline.search_points_of_interest' ? { city_name: 'Fixture' } : { keyword: 'Fixture' };
    const invalid = [
      { searchItems: [row], resultCode: 500 },
      { searchItems: [row], message: 'Fixture failure' },
      { searchItems: [row], error: 'Fixture failure' },
      { searchItems: [row], errors: [] },
      { resultCode: 200 },
      { searchItems: { 0: row } },
      { searchItems: null },
      [row],
      'fixture',
      null
    ];
    for (const payload of invalid) {
      const { legacy, migrated } = await replayPair(recipe, handler, args, payload);
      assert.equal(legacy.success, false, slug + ' ' + JSON.stringify(payload));
      assert.equal(migrated.success, false, slug + ' ' + JSON.stringify(payload));
      assert.equal(migrated.data, undefined);
      assert.equal(migrated.text, undefined);
    }
    const valid = { searchItems: [row] };
    for (const http of [{ status: 401 }, { status: 403 }, { status: 404 }, { status: 500 },
      { status: 302, headers: { Location: 'https://elsewhere.example/login' } },
      { body: '<html>Sign in</html>', headers: { 'Content-Type': 'text/html' } }]) {
      const { legacy, migrated } = await replayPair(recipe, handler, args, valid, pricelineOrigin, http);
      const verdict = classifyRecipeBroken(migrated, recipe);
      assert.equal(legacy.success, false, slug + ' ' + JSON.stringify(http));
      if (http.status === 302) {
        assert.equal(verdict.code, 'RECIPE_LOGGED_OUT', slug);
      } else if (http.status) {
        assert.match(verdict.code, /^RECIPE_/, slug + ' ' + http.status);
        assert.equal(verdict.status, http.status);
      } else {
        assert.equal(verdict.code, 'RECIPE_RESPONSE_SHAPE_INVALID', slug);
      }
      assert.equal(migrated.data, undefined);
      assert.equal(migrated.text, undefined);
      assert.equal(JSON.stringify(migrated).includes('elsewhere.example'), false);
    }
    for (const tabUrl of ['https://priceline.com/', 'https://www.priceline.com.example.test/', 'http://www.priceline.com/',
      'https://fixture.priceline.com/']) {
      const { result, requests } = await pricelineRecipeRun(recipe, args, { tabUrl, body: JSON.stringify(valid) });
      assert.equal(result.code, 'RECIPE_ORIGIN_MISMATCH', slug + ' ' + tabUrl);
      assert.equal(requests.length, 0);
    }
    const { bound } = await pricelineRecipeRun(recipe, args);
    for (const override of [{ url: bound.spec.url.replace('www.priceline.com', 'fixture.priceline.com') },
      { origin: 'https://fixture.priceline.com' }]) {
      const original = { fetch: globalThis.fetch, location: globalThis.location };
      globalThis.location = { origin: pricelineOrigin, href: pricelineOrigin + '/' };
      let calls = 0;
      globalThis.fetch = async () => { calls++; throw new Error('unexpected request'); };
      try {
        assert.equal((await capabilityFetchInPage({ ...bound.spec, ...override })).failureKind, 'origin');
        assert.equal(calls, 0);
      } finally {
        for (const [name, value] of Object.entries(original)) {
          if (value === undefined) delete globalThis[name];
          else globalThis[name] = value;
        }
      }
    }
  }
});

test('Priceline rows holding arrays or objects in projected fields fail closed instead of changing values', async () => {
  await compiler;
  const handlers = require('../catalog/handlers/priceline.js');
  const rows = [{ id: ['JFK'] }, { lat: [40.6] }, { displayLine1: { text: 'Fixture' } }, { name: [] }, { subType: ['AIRPORT'] }];
  for (const slug of ['priceline.search_airports', 'priceline.search_locations', 'priceline.search_points_of_interest']) {
    const recipe = require('../catalog/recipes/cohorts/' + slug + '.json');
    const args = slug === 'priceline.search_points_of_interest' ? {} : { keyword: 'Fixture' };
    for (const row of rows) {
      const key = Object.keys(row)[0];
      const read = slug === 'priceline.search_airports'
        ? ['id', 'subType', 'lat'].includes(key) : ['id', 'name', 'lat', 'displayLine1'].includes(key);
      const payload = { searchItems: [{ id: 'fixture-row' }, row] };
      const legacy = await handlers[slug].handle(args, {
        origin: pricelineOrigin, tabId: 7, executeBoundSpec: async () => ({ success: true, status: 200, data: payload })
      });
      assert.equal(legacy.success, true);
      const { result } = await pricelineRecipeRun(recipe, args, { body: JSON.stringify(payload) });
      assert.equal(result.success, !read, slug + ' ' + key);
      if (read) {
        assert.equal(result.responseShapeMismatch, true);
        assert.equal(result.data, undefined);
      } else {
        assert.deepEqual(result.data, legacy.data);
      }
    }
  }
});

test('packaged Carta reads keep the dashboard request, handler projection and rollback through the router', async () => {
  const { cohortCases } = await cohortGuide;
  const { compileReadCandidate, sampleReadArguments } = await compiler;
  const catalog = require('../extension/utils/capability-catalog.js');
  const { FsbConsentGate, invoke } = require('../extension/utils/capability-router.js');
  const bundle = require('../extension/catalog/recipe-index.generated.js');
  const origin = 'https://app.carta.com';
  const previous = globalThis.FsbRecipeIndex;
  try {
    const migration = structuredClone(bundle.migration);
    globalThis.FsbRecipeIndex = { ...bundle, migration };
    catalog.seedHeadHandlers();
    const cases = cohortCases().filter(item => item.app === 'carta');
    assert.deepEqual(cases.map(item => item.slug), ['carta.check_favourite', 'carta.get_company_profile',
      'carta.get_inbox_count', 'carta.get_tasks', 'carta.list_accounts']);
    for (const { slug, handler, options, payloads } of cases) {
      const entry = catalog.resolve(slug, origin);
      assert.equal(entry.tier, 'T1b', slug);
      assert.equal(entry.legacyHandler.handler.sideEffectClass, 'read');
      assert.deepEqual((await compileReadCandidate(slug, handler, options)).recipe, entry.recipe, slug);
      assert.equal(entry.recipe.pagination, undefined, slug);
      const samples = sampleReadArguments(handler.params, options);
      for (const args of samples) {
        for (const payload of payloads) {
          const { migrated, request } = await replayPair(entry.recipe, entry.legacyHandler.handler, args, payload, origin, { invoke });
          assert.equal(migrated.tier, 'T1b', slug);
          assert.equal(request.method, 'GET');
          assert.equal(request.credentials, 'include');
          assert.equal(request.redirect, 'manual');
          assert.equal(request.mode, 'same-origin');
          assert.equal(request.body, undefined);
          assert.deepEqual(request.headers, { accept: 'application/json', 'x-requested-with': 'XMLHttpRequest' });
          assert.equal(new URL(request.url).search, '');
          assert.doesNotMatch(JSON.stringify(migrated.data), /fixture-unreturned|fixture-favourite|userId|tax_id/);
          if (slug === 'carta.get_tasks') assert.deepEqual(migrated.data.result.tasks, payload.tasks);
        }
      }
      for (const error of [{ detail: 'Fixture not found.' }, { error: 'Fixture error' }, { errors: ['Fixture error'] },
        { message: 'Fixture error' }]) {
        const failed = await replayPair(entry.recipe, entry.legacyHandler.handler, samples[0], { ...payloads[0], ...error }, origin);
        assert.equal(failed.legacy.success, false, slug);
        assert.equal(failed.migrated.responseShapeMismatch, true, slug);
        assert.equal(failed.migrated.data, undefined, slug);
      }
      const consent = await FsbConsentGate.evaluate({ slug, origin, entry });
      assert.equal(consent.sideEffectClass, 'read');
      assert.equal(consent.method, 'GET');
    }

    const profile = catalog.resolve('carta.get_company_profile', origin);
    const largest = { corporation_id: Number.MAX_SAFE_INTEGER };
    const valid = await replayPair(profile.recipe, profile.legacyHandler.handler, largest, {
      legal_name: 'Fixture Labs, Inc.', date_of_incorporation: null, ceo: 'Fixture Person', ein: 'fixture-unreturned'
    }, origin, { invoke });
    assert.equal(new URL(valid.request.url).pathname, '/api/portfolio/v1/issuers/9007199254740991/profile/');
    assert.deepEqual(valid.migrated.data, { profile: {
      legal_name: 'Fixture Labs, Inc.', date_of_incorporation: null, address: '', ceo: 'Fixture Person', website: '', description: ''
    } });
    const options = { trustedProvenance: 'bundled', tabOrigin: origin };
    for (const args of [{}, { corporation_id: 0 }, { corporation_id: 1.5 }, { corporation_id: '42/../7' },
      { corporation_id: Number.MAX_SAFE_INTEGER + 2 }, { corporation_id: 42, portfolio_id: 7 }]) {
      assert.equal(interpretRecipe(profile.recipe, args, options).success, false, JSON.stringify(args));
    }
    for (const [status, code, headers] of [[401, 'RECIPE_LOGGED_OUT', {}], [403, 'RECIPE_FORBIDDEN', {}],
      [302, 'RECIPE_LOGGED_OUT', { Location: 'https://login.example.test/' }]]) {
      const denied = await replayPair(profile.recipe, profile.legacyHandler.handler, { corporation_id: 42 }, {
        legal_name: 'Fixture Labs, Inc.'
      }, origin, { invoke, status, headers });
      assert.equal(denied.legacy.success, false, String(status));
      assert.equal(denied.migrated.success, false, String(status));
      assert.equal(denied.migrated.code, code, String(status));
      assert.equal(denied.migrated.data, undefined, String(status));
    }

    const accounts = catalog.resolve('carta.list_accounts', origin);
    const bound = interpretRecipe(accounts.recipe, {}, options);
    const original = { chrome: globalThis.chrome, fetch: globalThis.fetch };
    let requests = 0;
    let tabUrl;
    globalThis.fetch = async () => { requests++; throw new Error('Unexpected request'); };
    globalThis.chrome = {
      tabs: { get: async id => ({ id, url: tabUrl }) },
      scripting: { executeScript: async () => assert.fail('Unexpected page injection') }
    };
    try {
      // The recipe origin is fixed; the selected tab must be on that exact origin.
      for (const tabOrigin of ['https://carta.com', 'http://app.carta.com', 'https://fixture.app.carta.com',
        'https://app.carta.com.example.test', 'https://example.test']) {
        tabUrl = tabOrigin + '/investors/individual/1/portfolio/';
        assert.equal((await executeBoundSpec(bound.spec, 7)).code, 'RECIPE_ORIGIN_MISMATCH', tabOrigin);
        for (const claimed of [tabOrigin, origin]) {
          const reply = await invoke('carta.get_company_profile', { corporation_id: 42 }, { origin: claimed, tabId: 7, url: tabUrl });
          assert.equal(reply.code, 'RECIPE_ORIGIN_MISMATCH', tabOrigin);
        }
      }
      assert.equal(requests, 0);
    } finally {
      for (const [name, value] of Object.entries(original)) {
        if (value === undefined) delete globalThis[name];
        else globalThis[name] = value;
      }
    }

    migration.cohorts.find(cohort => cohort.id === 'carta-reads').enabled = false;
    const rolledBack = catalog.resolve('carta.list_accounts', origin);
    assert.equal(rolledBack.tier, 'T1a');
    assert.equal(rolledBack.handler, accounts.legacyHandler.handler);
    assert.equal(catalog.resolve('carta.list_companies', origin).tier, 'T1a');
  } finally {
    if (previous === undefined) delete globalThis.FsbRecipeIndex;
    else globalThis.FsbRecipeIndex = previous;
  }
});

const gitlabOrigin = 'https://gitlab.com';
const gitlabProjects = gitlabOrigin + '/api/v4/projects';
const gitlabIssue = { id: 101, iid: 42, title: 'Fixture issue', description: null, labels: [] };
const gitlabDiff = {
  id: 501, iid: 7, overflow: false,
  changes: [{ old_path: 'docs/a.md', new_path: 'docs/b.md', diff: '@@ -1 +1 @@\n-a\n+b', renamed_file: true }, { new_path: 'docs/c.md' }]
};
const gitlabMergeRequests = [{ id: 501, iid: 7, title: 'Fixture merge request', assignee: null }, { id: 502, iid: 8 }];
const gitlabProjectList = [{ id: 11, path_with_namespace: 'group/sub/project', description: null }];

async function withGitlabTab(response, run, tabOrigin = gitlabOrigin) {
  const tabUrl = tabOrigin + '/group/sub/project';
  const requests = [];
  const saved = { fetch: globalThis.fetch, chrome: globalThis.chrome, location: globalThis.location };
  globalThis.location = { origin: tabOrigin, href: tabUrl };
  globalThis.fetch = async (url, init) => {
    requests.push({ url, method: init.method, headers: init.headers, credentials: init.credentials, redirect: init.redirect });
    const reply = new Response(response.body ?? JSON.stringify(response.payload), {
      status: response.status, headers: { 'Content-Type': 'application/json', ...response.headers }
    });
    Object.defineProperty(reply, 'url', { value: new URL(url).href });
    return reply;
  };
  globalThis.chrome = {
    tabs: { get: async id => ({ id, url: tabUrl }) },
    scripting: { executeScript: async ({ func, args }) => [{ result: await func(...args) }] }
  };
  try {
    return { out: await run({ origin: tabOrigin, tabId: 7, url: tabUrl }), requests };
  } finally {
    for (const [name, value] of Object.entries(saved)) {
      if (value === undefined) delete globalThis[name];
      else globalThis[name] = value;
    }
  }
}

test('packaged GitLab reads keep encoded project paths, string IDs, filters and page numbers', async () => {
  await compiler;
  const catalog = require('../extension/utils/capability-catalog.js');
  const { FsbConsentGate, invoke } = require('../extension/utils/capability-router.js');
  require('../catalog/handlers/gitlab.js');
  const bundle = require('../extension/catalog/recipe-index.generated.js');
  const previous = globalThis.FsbRecipeIndex;
  const mergeRequestFilters = {
    project: 'group/project', state: 'merged', labels: 'bug,ui', author_username: 'fixture-user', assignee_id: 'None',
    source_branch: 'feature/a&b', target_branch: 'main', search: 'a & b', order_by: 'updated_at', sort: 'asc',
    per_page: 20, page: 2
  };
  const cases = [
    ['gitlab.get_issue', { project: 'group/sub/project', issue_iid: 42 },
      '/group%2Fsub%2Fproject/issues/42', [gitlabIssue, { iid: 42 }]],
    ['gitlab.get_issue', { project: '12345', issue_iid: '42' }, '/12345/issues/42', [gitlabIssue]],
    ['gitlab.get_issue', { project: 'fixture &é% group/project', issue_iid: 'a/b c' },
      '/fixture%20%26%C3%A9%25%20group%2Fproject/issues/a%2Fb%20c', [gitlabIssue]],
    ['gitlab.get_merge_request_diff', { project: 'group/sub/project', merge_request_iid: 7 },
      '/group%2Fsub%2Fproject/merge_requests/7/changes', [gitlabDiff, { changes: [] }]],
    ['gitlab.get_merge_request_diff', { project: '12345', merge_request_iid: 9007199254740991 },
      '/12345/merge_requests/9007199254740991/changes', [gitlabDiff]],
    ['gitlab.list_merge_requests', { project: 'group/sub/project' },
      '/group%2Fsub%2Fproject/merge_requests', [gitlabMergeRequests, []]],
    ['gitlab.list_merge_requests', mergeRequestFilters, '/group%2Fproject/merge_requests?state=merged&labels=bug%2Cui'
      + '&author_username=fixture-user&assignee_id=None&source_branch=feature%2Fa%26b&target_branch=main'
      + '&search=a%20%26%20b&order_by=updated_at&sort=asc&per_page=20&page=2', [gitlabMergeRequests, []]],
    ['gitlab.list_merge_requests', { project: '12345', assignee_id: 99, page: 3 },
      '/12345/merge_requests?assignee_id=99&page=3', [[]]],
    ['gitlab.list_projects', {}, '', [gitlabProjectList, []]],
    ['gitlab.list_projects', { membership: true, owned: true, search: 'fixture &é%', visibility: 'private',
      order_by: 'last_activity_at', sort: 'desc', per_page: 50, page: 2 }, '?membership=true&owned=true'
      + '&search=fixture%20%26%C3%A9%25&visibility=private&order_by=last_activity_at&sort=desc&per_page=50&page=2',
    [gitlabProjectList, []]],
    ['gitlab.list_projects', { membership: false, owned: false, page: 2 }, '?membership=false&owned=false&page=2', [[]]],
    ['gitlab.list_projects', { owned: true, per_page: 100 }, '?owned=true&per_page=100', [gitlabProjectList]]
  ];
  try {
    globalThis.FsbRecipeIndex = { ...bundle, migration: structuredClone(bundle.migration) };
    catalog.seedHeadHandlers();
    for (const [slug, args, suffix, payloads] of cases) {
      const entry = catalog.resolve(slug, gitlabOrigin);
      assert.equal(entry.tier, 'T1b', slug);
      assert.equal(entry.legacyHandler.handler.sideEffectClass, 'read');
      for (const payload of payloads) {
        // The page-number headers are not part of either result; callers pass the next page.
        const { request, legacy, migrated } = await replayPair(entry.recipe, entry.legacyHandler.handler, args, payload,
          gitlabOrigin, { invoke, headers: { 'X-Next-Page': '3', Link: '<' + gitlabProjects + '?page=3>; rel="next"' } });
        assert.equal(request.url, gitlabProjects + suffix, slug);
        assert.equal(request.method, 'GET');
        assert.equal(request.credentials, 'include');
        assert.equal(request.redirect, 'manual');
        assert.equal(request.headers.accept, 'application/json');
        assert.equal(migrated.tier, 'T1b', slug);
        assert.equal(migrated.headers, undefined);
        assert.deepEqual(migrated.data, payload);
        assert.deepEqual(migrated.data, legacy.data);
      }
    }
    const consent = await FsbConsentGate.evaluate({ slug: 'gitlab.list_projects', origin: gitlabOrigin,
      entry: catalog.resolve('gitlab.list_projects', gitlabOrigin) });
    assert.equal(consent.sideEffectClass, 'read');
    assert.equal(consent.method, 'GET');
  } finally {
    if (previous === undefined) delete globalThis.FsbRecipeIndex;
    else globalThis.FsbRecipeIndex = previous;
  }
});

test('GitLab recipes match the handler for blank filters and reorder only the query keys of unordered input', async () => {
  await compiler;
  const catalog = require('../extension/utils/capability-catalog.js');
  const { invoke } = require('../extension/utils/capability-router.js');
  const handlers = require('../catalog/handlers/gitlab.js');
  const bundle = require('../extension/catalog/recipe-index.generated.js');
  const previous = globalThis.FsbRecipeIndex;
  const blank = [
    ['gitlab.list_merge_requests', { project: 'group/project', labels: '', search: '' }, gitlabMergeRequests],
    ['gitlab.list_projects', { membership: true, search: '' }, gitlabProjectList]
  ];
  try {
    globalThis.FsbRecipeIndex = bundle;
    catalog.seedHeadHandlers();
    for (const [slug, args, payload] of blank) {
      const recipe = require('../catalog/recipes/cohorts/' + slug + '.json');
      const { request, migrated } = await replayPair(recipe, handlers[slug], args, payload);
      assert.match(request.url, /search=$/);
      assert.deepEqual(migrated.data, payload);
      // The router keeps the legacy request for blank input the recipe does not normalize.
      const routed = await withGitlabTab({ payload }, ctx => invoke(slug, args, ctx));
      assert.equal(routed.out.tier, 'T1a');
      assert.deepEqual(routed.out.data, payload);
      assert.equal(routed.requests[0].url, request.url);
    }
  } finally {
    if (previous === undefined) delete globalThis.FsbRecipeIndex;
    else globalThis.FsbRecipeIndex = previous;
  }
  const recipe = require('../catalog/recipes/cohorts/gitlab.list_merge_requests.json');
  const args = { page: 2, project: 'group/project', state: 'opened' };
  const bound = interpretRecipe(recipe, args, { trustedProvenance: 'bundled', tabOrigin: gitlabOrigin });
  let legacyUrl;
  await handlers[recipe.id].handle(args, { executeBoundSpec: async spec => {
    legacyUrl = spec.url;
    return { success: true, data: [] };
  } });
  const pairs = url => [...new URL(url).searchParams].map(pair => pair.join('=')).sort();
  assert.equal(new URL(bound.spec.url).pathname, new URL(legacyUrl).pathname);
  assert.deepEqual(pairs(bound.spec.url), pairs(legacyUrl));
  assert.equal(new URL(bound.spec.url).search, '?state=opened&page=2');
});

test('GitLab recipes and the legacy rollback fail closed on error envelopes, denied scope and other origins', async () => {
  await compiler;
  const catalog = require('../extension/utils/capability-catalog.js');
  const { invoke } = require('../extension/utils/capability-router.js');
  const handlers = require('../catalog/handlers/gitlab.js');
  const bundle = require('../extension/catalog/recipe-index.generated.js');
  const previous = globalThis.FsbRecipeIndex;
  const reads = [
    ['gitlab.get_issue', { project: 'group/sub/project', issue_iid: 42 }, gitlabIssue],
    ['gitlab.get_merge_request_diff', { project: 'group/sub/project', merge_request_iid: 7 }, gitlabDiff],
    ['gitlab.list_merge_requests', { project: 'group/sub/project', page: 2 }, gitlabMergeRequests],
    ['gitlab.list_projects', { membership: true, page: 2 }, gitlabProjectList]
  ];
  try {
    const migration = structuredClone(bundle.migration);
    globalThis.FsbRecipeIndex = { ...bundle, migration };
    catalog.seedHeadHandlers();
    for (const [slug, args, valid] of reads) {
      const recipe = require('../catalog/recipes/cohorts/' + slug + '.json');
      const envelopes = Array.isArray(valid)
        ? [{ message: '401 Unauthorized' }, { error: 'invalid_token' }, { ...valid }]
        : [{ ...valid, message: '404 Not found' }, { ...valid, error: 'invalid_token' }, valid.changes ? { iid: 7 } : { title: 'no id' },
          [valid]];
      for (const payload of envelopes) {
        const { legacy, migrated } = await replayPair(recipe, handlers[slug], args, payload);
        assert.equal(legacy.success, false, slug + ' ' + JSON.stringify(payload));
        assert.equal(classifyRecipeBroken(migrated, recipe).code, 'RECIPE_RESPONSE_SHAPE_INVALID', slug);
      }
      const html = await replayPair(recipe, handlers[slug], args, null, gitlabOrigin, { body: '<!DOCTYPE html><html>Sign in</html>' });
      assert.equal(html.legacy.success, false, slug);
      assert.equal(classifyRecipeBroken(html.migrated, recipe).code, 'RECIPE_RESPONSE_SHAPE_INVALID', slug);

      const denied = [
        [{ status: 401, payload: { message: '401 Unauthorized' } }, 'RECIPE_LOGGED_OUT'],
        [{ status: 403, payload: { message: '403 Forbidden' } }, 'RECIPE_FORBIDDEN'],
        [{ status: 302, body: '', headers: { Location: 'https://elsewhere.example/users/sign_in' } }, 'RECIPE_LOGGED_OUT']
      ];
      for (const [response, code] of denied) {
        migration.cohorts.find(cohort => cohort.id === 'gitlab-reads').enabled = true;
        assert.equal(catalog.resolve(slug, gitlabOrigin).tier, 'T1b');
        const current = await withGitlabTab(response, ctx => invoke(slug, args, ctx));
        migration.cohorts.find(cohort => cohort.id === 'gitlab-reads').enabled = false;
        assert.equal(catalog.resolve(slug, gitlabOrigin).tier, 'T1a');
        const rollback = await withGitlabTab(response, ctx => invoke(slug, args, ctx));
        assert.equal(current.out.code, code, slug);
        assert.equal(rollback.out.code, code, slug);
        assert.equal(current.out.data, undefined);
        assert.equal(current.requests.length, 1);
        assert.equal(rollback.requests.length, 1);
        assert.equal(current.requests[0].url, rollback.requests[0].url);
        assert.equal(current.requests[0].redirect, 'manual');
        assert.doesNotMatch(JSON.stringify(current.out), /elsewhere\.example/);
      }
      migration.cohorts.find(cohort => cohort.id === 'gitlab-reads').enabled = false;
      assert.equal(catalog.resolve(slug, gitlabOrigin).tier, 'T1a');
      const rolledBack = await withGitlabTab({ payload: valid }, ctx => invoke(slug, args, ctx));
      assert.equal(rolledBack.out.tier, 'T1a');
      assert.deepEqual(rolledBack.out.data, valid);
      migration.cohorts.find(cohort => cohort.id === 'gitlab-reads').enabled = true;

      const bound = interpretRecipe(recipe, args, { trustedProvenance: 'bundled', tabOrigin: gitlabOrigin });
      const other = await withGitlabTab({ payload: valid }, ctx => executeBoundSpec(bound.spec, ctx.tabId),
        'https://gitlab.example.test');
      assert.equal(other.out.code, 'RECIPE_ORIGIN_MISMATCH');
      assert.equal(other.requests.length, 0);
    }
    const recipe = require('../catalog/recipes/cohorts/gitlab.get_issue.json');
    for (const args of [{ project: '..', issue_iid: 1 }, { project: 'group', issue_iid: '..' }, { project: 'group', issue_iid: true },
      { project: 'group', issue_iid: 1, extra: 'x' }, { project: '', issue_iid: 1 }]) {
      assert.equal(interpretRecipe(recipe, args, { trustedProvenance: 'bundled', tabOrigin: gitlabOrigin }).success, false,
        JSON.stringify(args));
    }
  } finally {
    if (previous === undefined) delete globalThis.FsbRecipeIndex;
    else globalThis.FsbRecipeIndex = previous;
  }
});

test('GitLab reads that switch routes or return plain text stay on the legacy handler', async () => {
  const { compileReadCandidate } = await compiler;
  const catalog = require('../extension/utils/capability-catalog.js');
  const handlers = require('../catalog/handlers/gitlab.js');
  const bundle = require('../extension/catalog/recipe-index.generated.js');
  const previous = globalThis.FsbRecipeIndex;
  try {
    globalThis.FsbRecipeIndex = bundle;
    catalog.seedHeadHandlers();
    const reasons = { 'gitlab.get_user_profile': 'transformed-path', 'gitlab.get_job_log': 'requires-non-json-response-adapter' };
    for (const [slug, reason] of Object.entries(reasons)) {
      assert.equal((await compileReadCandidate(slug, handlers[slug])).reason, reason);
      assert.equal(bundle.recipes.some(recipe => recipe.id === slug), false);
      assert.equal(catalog.resolve(slug, gitlabOrigin).tier, 'T1a');
    }
    const urls = [];
    for (const args of [{ username: 'fixture-user' }, {}, { username: '' }]) {
      await handlers['gitlab.get_user_profile'].handle(args, { executeBoundSpec: async spec => {
        urls.push(spec.url);
        return { success: true, data: {} };
      } });
    }
    assert.deepEqual(urls, [gitlabOrigin + '/api/v4/users?username=fixture-user', gitlabOrigin + '/api/v4/user',
      gitlabOrigin + '/api/v4/user']);
  } finally {
    if (previous === undefined) delete globalThis.FsbRecipeIndex;
    else globalThis.FsbRecipeIndex = previous;
  }
});

test('Steam store reads keep fixed first-party GETs and the handler projections through the packaged router', async () => {
  const { compileReadCandidate, sampleReadArguments } = await compiler;
  const { steamCohortCases } = await cohortGuide;
  const catalog = require('../extension/utils/capability-catalog.js');
  const { FsbConsentGate, invoke } = require('../extension/utils/capability-router.js');
  const bundle = require('../extension/catalog/recipe-index.generated.js');
  const previous = globalThis.FsbRecipeIndex;
  const origin = 'https://store.steampowered.com';
  const accept = 'application/json, text/plain, */*';
  const trusted = { trustedProvenance: 'bundled', tabOrigin: origin };
  try {
    const migration = structuredClone(bundle.migration);
    globalThis.FsbRecipeIndex = { ...bundle, migration };
    catalog.seedHeadHandlers();
    for (const { slug, handler, options, payloads } of steamCohortCases()) {
      const entry = catalog.resolve(slug, origin);
      assert.equal(entry.tier, 'T1b', slug);
      assert.equal(entry.legacyHandler.handler.sideEffectClass, 'read', slug);
      assert.deepEqual((await compileReadCandidate(slug, handler, options)).recipe, entry.recipe, slug);
      const consent = await FsbConsentGate.evaluate({ slug, origin, entry });
      assert.equal(consent.sideEffectClass, 'read', slug);
      assert.equal(consent.method, 'GET', slug);
      const samples = sampleReadArguments(handler.params, options);
      for (const args of samples) {
        for (const fixture of payloads) {
          const payload = typeof fixture === 'function' ? fixture(args) : fixture;
          const { legacy, migrated, request } = await replayPair(entry.recipe, entry.legacyHandler.handler, args, payload,
            origin, { invoke });
          assert.equal(legacy.success, true, slug);
          assert.equal(migrated.tier, 'T1b', slug);
          assert.equal(request.method, 'GET', slug);
          assert.equal(request.body, undefined, slug);
          assert.equal(request.credentials, 'include', slug);
          assert.equal(request.redirect, 'manual', slug);
          assert.deepEqual(request.headers, { accept }, slug);
          assert.equal(migrated.text, undefined, slug);
          assert.equal(migrated.headers, undefined, slug);
          assert.equal(JSON.stringify(migrated).includes('unreturned'), false, slug);
        }
        // Signed-out redirects, denied scope and non-JSON bodies fail closed on both routes.
        for (const http of [
          { status: 401 }, { status: 403 }, { status: 302, headers: { Location: origin + '/login/' } },
          { body: 'null' }, { body: '<html>Sign in</html>', headers: { 'Content-Type': 'text/html' } }
        ]) {
          const failed = await replayPair(entry.recipe, entry.legacyHandler.handler, args, null, origin, { invoke, ...http });
          assert.equal(failed.legacy.success, false, slug);
          assert.equal(failed.migrated.success, false, slug);
          assert.equal(failed.migrated.data, undefined, slug);
        }
      }
      const args = samples[0];
      assert.equal(interpretRecipe(entry.recipe, args, trusted).success, true, slug);
      for (const tabOrigin of ['https://steamcommunity.com', 'https://store.steampowered.com.example.test']) {
        assert.equal(interpretRecipe(entry.recipe, args, { ...trusted, tabOrigin }).success, false, slug);
      }
      for (const altered of [
        { ...entry.recipe, endpoint: '/api/unreviewed/' },
        { ...entry.recipe, id: 'steam.get_app_reviews' },
        { ...entry.recipe, id: 'redfin.get_favorites' },
        { ...entry.recipe, responseDecoder: 'starbucks-json' },
        { ...entry.recipe, authStrategy: 'none' },
        { ...entry.recipe, request: { ...entry.recipe.request, header: { Accept: 'application/json' } } }
      ]) {
        assert.equal(interpretRecipe(altered, args, trusted).success, false, slug);
      }
    }

    // App-keyed envelopes return the requested entry only.
    for (const slug of ['steam.get_app_details', 'steam.get_app_user_details']) {
      const entry = catalog.resolve(slug, origin);
      for (const payload of [
        { 620: { success: false } }, { 620: { success: true } }, { 621: { success: true, data: { name: 'Other app' } } }, {}, []
      ]) {
        const out = await replayPair(entry.recipe, entry.legacyHandler.handler, { appid: 620 }, payload, origin, { invoke });
        assert.equal(out.legacy.success, false, slug);
        assert.equal(out.migrated.success, false, slug);
        assert.equal(out.migrated.data, undefined, slug);
      }
      const both = await replayPair(entry.recipe, entry.legacyHandler.handler, { appid: 620 }, {
        621: { success: true, data: { name: 'Other app', is_owned: true } },
        620: { success: true, data: { name: 'Fixture Game', steam_appid: 620 } }
      }, origin, { invoke });
      assert.equal(JSON.stringify(both.migrated.data).includes('Other app'), false, slug);
    }

    // The search count limits returned items without changing the request.
    const search = catalog.resolve('steam.search_store', origin);
    const items = Array.from({ length: 30 }, (_, i) => ({ id: 1000 + i, name: 'Fixture ' + i, type: 'app' }));
    for (const [count, expected] of [[undefined, 10], [1, 1], [25, 25]]) {
      const args = { term: 'fixture & co/op é+', ...(count === undefined ? {} : { count }) };
      const { request, migrated } = await replayPair(search.recipe, search.legacyHandler.handler, args,
        { total: 30, items }, origin, { invoke });
      const url = new URL(request.url);
      assert.equal(url.pathname, '/api/storesearch/');
      assert.deepEqual([...url.searchParams], [['term', args.term], ['l', 'english'], ['cc', 'US']]);
      assert.equal(migrated.data.total, 30);
      assert.deepEqual(migrated.data.items.map(item => item.id), items.slice(0, expected).map(item => item.id));
    }
    const fetchBefore = globalThis.fetch;
    globalThis.fetch = async () => assert.fail('A blank search term must not reach Steam');
    try {
      const blank = await invoke('steam.search_store', { term: '' }, { origin, tabId: 7, url: origin + '/' });
      assert.equal(blank.success, false);
    } finally {
      globalThis.fetch = fetchBefore;
    }

    migration.cohorts.find(cohort => cohort.id === 'steam-store-reads').enabled = false;
    const rolledBack = catalog.resolve('steam.get_featured', origin);
    assert.equal(rolledBack.tier, 'T1a');
    assert.equal(typeof rolledBack.handler.handle, 'function');
    assert.equal(catalog.resolve('steam.get_app_reviews', origin).tier, 'T1a');
  } finally {
    if (previous === undefined) delete globalThis.FsbRecipeIndex;
    else globalThis.FsbRecipeIndex = previous;
  }
});

// Runs the legacy handler and the packaged router against one raw response,
// without asserting parity, so deliberate fail-closed differences can be checked.
async function decodedRawPair(slug, handler, args, origin, invoke, respond) {
  const tabUrl = origin + '/current-tab';
  const requests = [];
  const original = { fetch: globalThis.fetch, chrome: globalThis.chrome, location: globalThis.location };
  globalThis.location = { origin, href: tabUrl };
  globalThis.fetch = async (url, init) => {
    requests.push({ url, method: init.method, credentials: init.credentials, redirect: init.redirect });
    const response = respond();
    Object.defineProperty(response, 'url', { value: new URL(url).href });
    return response;
  };
  globalThis.chrome = {
    tabs: { get: async id => ({ id, url: tabUrl }) },
    scripting: { executeScript: async ({ func, args: scriptArgs }) => [{ result: await func(...scriptArgs) }] }
  };
  try {
    const legacy = await handler.handle(args, { origin, tabId: 7, url: tabUrl, executeBoundSpec });
    const migrated = await invoke(slug, args, { origin, tabId: 7, url: tabUrl });
    assert.equal(requests.length, 2, slug);
    assert.equal(requests[1].url, requests[0].url, slug);
    return { legacy, migrated };
  } finally {
    for (const [name, value] of Object.entries(original)) {
      if (value === undefined) { delete globalThis[name]; }
      else { globalThis[name] = value; }
    }
  }
}

test('Webflow billing and entitlement reads decode with the handler mappers through the packaged router', async () => {
  const { compileReadCandidate, sampleReadArguments } = await compiler;
  const { webflowDashboardCohortCases } = await cohortGuide;
  const catalog = require('../extension/utils/capability-catalog.js');
  const { FsbConsentGate, invoke } = require('../extension/utils/capability-router.js');
  const bundle = require('../extension/catalog/recipe-index.generated.js');
  const previous = globalThis.FsbRecipeIndex;
  const origin = 'https://webflow.com';
  const trusted = { trustedProvenance: 'bundled', tabOrigin: origin };
  const paths = {
    'webflow.get_workspace_billing': slug => '/api/billing/plans/workspace/' + slug,
    'webflow.get_workspace_entitlements': slug => '/api/workspaces/' + slug + '/entitlements'
  };
  const routed = slug => async (...input) => {
    try {
      return await invoke(...input);
    } finally {
      catalog.clearBundledQuarantine(slug);
    }
  };
  const json = body => () => new Response(body, { headers: { 'Content-Type': 'application/json' } });
  try {
    const migration = structuredClone(bundle.migration);
    globalThis.FsbRecipeIndex = { ...bundle, migration };
    catalog.seedHeadHandlers();
    for (const { slug, handler, options, payloads } of webflowDashboardCohortCases()) {
      const entry = catalog.resolve(slug, origin);
      const legacyHandler = entry.legacyHandler.handler;
      assert.equal(entry.tier, 'T1b', slug);
      assert.equal(legacyHandler.responseContract.kind, 'webflow-dashboard', slug);
      assert.equal(legacyHandler.responseContract.endpoint, entry.recipe.endpoint, slug);
      assert.equal(legacyHandler.sideEffectClass, 'read', slug);
      assert.deepEqual((await compileReadCandidate(slug, handler, options)).recipe, entry.recipe, slug);
      assert.deepEqual(entry.recipe.request, { query: {}, header: { Accept: 'application/json' } }, slug);
      const consent = await FsbConsentGate.evaluate({ slug, origin, entry });
      assert.equal(consent.sideEffectClass, 'read', slug);
      assert.equal(consent.method, 'GET', slug);
      const samples = sampleReadArguments(handler.params, options);
      for (const args of samples) {
        for (const payload of payloads) {
          const { legacy, migrated, request } = await replayPair(entry.recipe, legacyHandler, args, payload, origin, { invoke });
          assert.equal(legacy.success, true, slug);
          assert.equal(migrated.tier, 'T1b', slug);
          assert.equal(request.url, origin + paths[slug](encodeURIComponent(args.workspace_slug)), slug);
          assert.equal(request.method, 'GET', slug);
          assert.equal(request.body, undefined, slug);
          assert.equal(request.credentials, 'include', slug);
          assert.equal(request.redirect, 'manual', slug);
          assert.deepEqual(request.headers, { accept: 'application/json' }, slug);
          assert.equal(migrated.text, undefined, slug);
          assert.equal(migrated.headers, undefined, slug);
          assert.equal(JSON.stringify(migrated).includes('unreturned'), false, slug);
        }
        // Vendor error envelopes beside valid data, signed-out redirects and denied scope fail closed on both routes.
        const valid = payloads[0];
        for (const [payload, http] of [
          [{ ...valid, success: false }], [{ ...valid, error: 'Fixture error' }], [{ ...valid, message: 'Fixture message' }],
          [{ ...valid, errors: ['Fixture error'] }], [[valid]], ['fixture'], [7],
          [valid, { status: 401 }], [valid, { status: 403 }], [valid, { status: 302, headers: { Location: origin + '/login' } }],
          [valid, { status: 302, headers: { Location: 'https://elsewhere.example.test/' } }]
        ]) {
          const failed = await replayPair(entry.recipe, legacyHandler, args, payload, origin, { invoke: routed(slug), ...http });
          assert.equal(failed.legacy.success, false, slug + ' ' + JSON.stringify([payload, http]));
          assert.equal(failed.migrated.success, false, slug + ' ' + JSON.stringify([payload, http]));
          assert.equal(failed.migrated.data, undefined, slug);
          assert.equal(failed.migrated.text, undefined, slug);
        }
      }
      // The deliberate difference: a 2xx {err, msg} body is data to the handler but fails the decoded read.
      const args = { workspace_slug: 'fixture-workspace' };
      for (const body of [{ err: 'NotFound', msg: 'Fixture workspace not found' }, { msg: 'Fixture message' },
        { ...payloads[0], err: 'Fixture error' }]) {
        const { legacy, migrated } = await decodedRawPair(slug, legacyHandler, args, origin, routed(slug), json(JSON.stringify(body)));
        assert.equal(legacy.success, true, slug + ' keeps its legacy behaviour for ' + JSON.stringify(body));
        assert.equal(migrated.success, false, slug + ' ' + JSON.stringify(body));
        assert.equal(migrated.reason, 'webflow-api-error-envelope', slug);
        assert.equal(migrated.data, undefined, slug);
      }
      assert.equal(interpretRecipe(entry.recipe, args, trusted).success, true, slug);
      for (const tabOrigin of ['https://preview.webflow.com', 'https://webflow.com.example.test', 'http://webflow.com']) {
        assert.equal(interpretRecipe(entry.recipe, args, { ...trusted, tabOrigin }).success, false, slug + ' ' + tabOrigin);
      }
      for (const workspace of ['..', '.']) {
        assert.equal(interpretRecipe(entry.recipe, { workspace_slug: workspace }, trusted).code, 'RECIPE_ORIGIN_MISMATCH', slug);
      }
      for (const altered of [
        { ...entry.recipe, endpoint: '/api/workspaces/{{workspace_slug}}' },
        { ...entry.recipe, id: 'webflow.get_workspace' },
        { ...entry.recipe, id: 'datadog.search_services' },
        { ...entry.recipe, responseDecoder: 'datadog-web' },
        { ...entry.recipe, responseDecoder: 'steam-store' },
        { ...entry.recipe, authStrategy: 'none' },
        { ...entry.recipe, request: { ...entry.recipe.request, header: { Accept: 'text/html' } } }
      ]) {
        assert.equal(interpretRecipe(altered, args, trusted).success, false, slug);
      }
      // A blank workspace keeps the legacy route, which the router selects for blank strings.
      const blank = await decodedRawPair(slug, legacyHandler, { workspace_slug: '' }, origin, invoke, json('{}'));
      assert.equal(blank.migrated.tier, 'T1a', slug);
    }

    // Entitlement rows keep the feature key fallback for a missing feature, a null row and empty IDs.
    const entitlements = catalog.resolve('webflow.get_workspace_entitlements', origin);
    const rows = await replayPair(entitlements.recipe, entitlements.legacyHandler.handler, { workspace_slug: 'fixture' }, {
      fixtureMissing: { hasAccess: true, entitlementLimit: 3 },
      fixtureNull: null,
      fixtureEmpty: { feature: { id: '', displayName: '' }, currentUsage: '2' },
      fixtureBlank: {},
      fixtureNamed: { feature: { id: 'fixture-id', displayName: 'Fixture name' }, hasAccess: 'true' }
    }, origin, { invoke });
    assert.deepEqual(rows.migrated.data, { entitlements: [
      { feature_id: 'fixtureMissing', display_name: 'fixtureMissing', has_access: true, limit: 3, current_usage: 0 },
      { feature_id: 'fixtureNull', display_name: 'fixtureNull', has_access: false, limit: 0, current_usage: 0 },
      { feature_id: 'fixtureEmpty', display_name: 'fixtureEmpty', has_access: false, limit: 0, current_usage: 2 },
      { feature_id: 'fixtureBlank', display_name: 'fixtureBlank', has_access: false, limit: 0, current_usage: 0 },
      { feature_id: 'fixture-id', display_name: 'Fixture name', has_access: false, limit: 0, current_usage: 0 }
    ] });
    const none = await replayPair(entitlements.recipe, entitlements.legacyHandler.handler, { workspace_slug: 'fixture' }, {},
      origin, { invoke });
    assert.deepEqual(none.migrated.data, { entitlements: [] });
    for (const [body, http] of [['null'], [''], ['<html>Sign in</html>', { headers: { 'Content-Type': 'text/html' } }]]) {
      const failed = await replayPair(entitlements.recipe, entitlements.legacyHandler.handler, { workspace_slug: 'fixture' }, null,
        origin, { invoke: routed(entitlements.recipe.id), body, ...http });
      assert.equal(failed.legacy.success, false);
      assert.equal(failed.migrated.success, false);
    }

    // Billing maps an empty or null JSON body to the free plan and exposes only the five plan fields.
    const billing = catalog.resolve('webflow.get_workspace_billing', origin);
    const freePlan = { plan: { name: 'free', slug: 'free', price: 0, billing_period: '', is_free: true } };
    for (const body of ['', ' \n', 'null', ' null\n', '{}']) {
      const { legacy, migrated } = await replayPair(billing.recipe, billing.legacyHandler.handler, { workspace_slug: 'fixture' },
        null, origin, { invoke, body });
      assert.deepEqual(legacy.data, freePlan, JSON.stringify(body));
      assert.deepEqual(migrated.data, freePlan, JSON.stringify(body));
      assert.equal(migrated.text, undefined);
    }
    const noContent = await decodedRawPair('webflow.get_workspace_billing', billing.legacyHandler.handler,
      { workspace_slug: 'fixture' }, origin, invoke, () => new Response(null, { status: 204 }));
    assert.deepEqual(noContent.legacy.data, freePlan);
    assert.deepEqual(noContent.migrated.data, freePlan);
    assert.equal(noContent.migrated.status, 204);
    const paid = await replayPair(billing.recipe, billing.legacyHandler.handler, { workspace_slug: 'fixture' }, {
      name: 'Fixture CMS', slug: 'fixture-cms', price: 2300, billingPeriod: 'yearly', isFree: false,
      paymentMethod: { brand: 'fixture-card', last4: '0000' }, billingAddress: { line1: 'fixture street' }, taxId: 'fixture-tax'
    }, origin, { invoke });
    assert.deepEqual(paid.migrated.data, {
      plan: { name: 'Fixture CMS', slug: 'fixture-cms', price: 2300, billing_period: 'yearly', is_free: false }
    });
    assert.deepEqual(Object.keys(paid.migrated.data.plan), ['name', 'slug', 'price', 'billing_period', 'is_free']);
    // The deliberate difference: a 2xx page that is not JSON reads as a free plan to the handler but fails the decoded read.
    for (const body of ['<html>Sign in</html>', 'fixture text', '{"truncated"', ' ']) {
      const { legacy, migrated } = await decodedRawPair('webflow.get_workspace_billing', billing.legacyHandler.handler,
        { workspace_slug: 'fixture' }, origin, routed('webflow.get_workspace_billing'),
        () => new Response(body, { headers: { 'Content-Type': 'text/html' } }));
      assert.deepEqual(legacy.data, freePlan, 'the legacy handler keeps its free-plan result for ' + JSON.stringify(body));
      assert.equal(migrated.success, false, JSON.stringify(body));
      assert.equal(migrated.reason, 'webflow-non-json-response');
      assert.equal(migrated.data, undefined);
      assert.equal(migrated.text, undefined);
    }

    migration.cohorts.find(cohort => cohort.id === 'webflow-reads').enabled = false;
    for (const slug of Object.keys(paths)) {
      const rolledBack = catalog.resolve(slug, origin);
      assert.equal(rolledBack.tier, 'T1a', slug);
      assert.equal(typeof rolledBack.handler.handle, 'function', slug);
    }
  } finally {
    if (previous === undefined) delete globalThis.FsbRecipeIndex;
    else globalThis.FsbRecipeIndex = previous;
  }
});

test('Datadog service search sends the fixed handler page and filters with the handler code', async () => {
  const { compileReadCandidate, sampleReadArguments } = await compiler;
  const { datadogWebCohortCases } = await cohortGuide;
  const catalog = require('../extension/utils/capability-catalog.js');
  const { FsbConsentGate, invoke } = require('../extension/utils/capability-router.js');
  const bundle = require('../extension/catalog/recipe-index.generated.js');
  const contracts = require('../catalog/recipe-vendor-contracts.json');
  const previous = globalThis.FsbRecipeIndex;
  const origin = 'https://app.datadoghq.com';
  const slug = 'datadog.search_services';
  const fixedUrl = origin + '/api/v2/services/definitions?page%5Bsize%5D=100';
  const trusted = { trustedProvenance: 'bundled', tabOrigin: origin };
  const routed = async (...input) => {
    try {
      return await invoke(...input);
    } finally {
      catalog.clearBundledQuarantine(slug);
    }
  };
  const definition = (id, name, legacy) => ({ id, type: 'service-definition',
    attributes: { schema: legacy ? { 'schema-version': 'v1', info: { 'dd-service': name } } : { 'schema-version': 'v2.2', 'dd-service': name } } });
  const definitions = [
    definition('s1', 'web-store'), definition('s2', 'billing'), definition('s3', 'Payments-WEB'),
    definition('s4', 'legacy-webhooks', true), { id: 's5', attributes: { schema: { 'schema-version': 'v2.2' } } },
    definition('s6', 'webapp'), null, { id: 's8', attributes: null }, definition('s9', 'wEb-Mixed')
  ];
  try {
    const migration = structuredClone(bundle.migration);
    globalThis.FsbRecipeIndex = { ...bundle, migration };
    catalog.seedHeadHandlers();
    const [{ handler, options, payloads }] = datadogWebCohortCases();
    const entry = catalog.resolve(slug, origin);
    const legacyHandler = entry.legacyHandler.handler;
    assert.equal(entry.tier, 'T1b');
    assert.equal(legacyHandler.responseContract.kind, 'datadog-web');
    assert.equal(legacyHandler.responseContract.endpoint, entry.recipe.endpoint);
    assert.deepEqual((await compileReadCandidate(slug, handler, options)).recipe, entry.recipe);
    // query and page_size shape only the result; they are never sent upstream.
    assert.deepEqual(entry.recipe.request, { query: { 'page[size]': '100' }, header: { Accept: 'application/json' } });
    assert.deepEqual(handler.responseContract.responseParams, ['query', 'page_size']);
    assert.deepEqual(contracts.contracts[slug].fixedQuery, { 'page[size]': '100' });
    assert.equal(contracts.contracts[slug].queryKeys.some(key => /query|filter/.test(key) || key === 'page_size'), false);
    const consent = await FsbConsentGate.evaluate({ slug, origin, entry });
    assert.equal(consent.sideEffectClass, 'read');
    assert.equal(consent.method, 'GET');

    for (const args of sampleReadArguments(handler.params, options)) {
      for (const fixture of payloads) {
        const payload = typeof fixture === 'function' ? fixture(args) : fixture;
        const { legacy, migrated, request } = await replayPair(entry.recipe, legacyHandler, args, payload, origin, { invoke });
        assert.equal(legacy.success, true);
        assert.equal(migrated.tier, 'T1b');
        assert.equal(request.url, fixedUrl, JSON.stringify(args));
        assert.equal(request.method, 'GET');
        assert.equal(request.credentials, 'include');
        assert.equal(request.redirect, 'manual');
        assert.deepEqual(request.headers, { accept: 'application/json' });
        assert.equal(migrated.text, undefined);
        assert.equal(migrated.headers, undefined);
        if (typeof fixture === 'function') {
          // Matches in any case, in order, cut to page_size (default 25).
          assert.deepEqual(migrated.data.data.map(row => row.id),
            ['fixture-1', 'fixture-3', 'fixture-4', 'fixture-8', 'fixture-9', 'fixture-10', 'fixture-11', 'fixture-12', 'fixture-13']
              .slice(0, args.page_size || 25), JSON.stringify(args));
          assert.deepEqual(migrated.data.meta, { fixture: true });
        }
      }
    }
    const replay = (args, payload, http = {}) => replayPair(entry.recipe, legacyHandler, args, payload, origin, { invoke, ...http });
    const ids = out => out.migrated.data.data.map(row => row.id);
    assert.deepEqual(ids(await replay({ query: 'Web' }, { data: definitions })), ['s1', 's3', 's4', 's6', 's9']);
    assert.deepEqual(ids(await replay({ query: 'WEB' }, { data: definitions })), ['s1', 's3', 's4', 's6', 's9']);
    assert.deepEqual(ids(await replay({ query: 'web-m' }, { data: definitions })), ['s9']);
    assert.deepEqual(ids(await replay({ query: 'fixture-absent' }, { data: definitions })), []);
    assert.deepEqual(ids(await replay({ query: 'web', page_size: 2 }, { data: definitions })), ['s1', 's3']);
    assert.deepEqual(ids(await replay({ query: 'web', page_size: 100 }, { data: definitions })), ['s1', 's3', 's4', 's6', 's9']);
    const many = Array.from({ length: 30 }, (_, i) => definition('m' + i, 'fixture-web-' + i));
    assert.equal(ids(await replay({ query: 'web' }, { data: many })).length, 25);
    assert.equal(ids(await replay({ query: 'web', page_size: 30 }, { data: many })).length, 30);
    assert.deepEqual((await replay({ query: 'web' }, { data: [] })).migrated.data, { data: [] });
    assert.deepEqual((await replay({ query: 'web' }, {})).migrated.data, {});
    assert.deepEqual((await replay({ query: 'web' }, { data: { id: 'fixture' }, links: {} })).migrated.data,
      { data: { id: 'fixture' }, links: {} });

    // Without a query the schema stops both routes; the decoder itself still applies the handler filter.
    const decoded = [];
    const direct = await legacyHandler.handle({}, { tabId: 7, executeBoundSpec: async () => ({
      success: true, status: 200, finalUrl: fixedUrl, data: { data: definitions } }) });
    decoded.push(handler.responseContract.decode({ success: true, status: 200, finalUrl: fixedUrl, data: { data: definitions } }, {}));
    decoded.push(handler.responseContract.decode({ success: true, status: 200, finalUrl: fixedUrl, data: { data: definitions } }));
    for (const out of decoded) {
      assert.deepEqual(out, { success: true, status: 200, finalUrl: fixedUrl, data: direct.data });
    }
    assert.deepEqual(direct.data.data.map(row => row.id), ['s1', 's2', 's3', 's4', 's6', 's9']);
    for (const args of [{}, { query: '' }, { page_size: 2 }]) {
      let calls = 0;
      const saved = globalThis.fetch;
      globalThis.fetch = async () => { calls++; throw new Error('invalid input must not reach Datadog'); };
      try {
        const out = await invoke(slug, args, { origin, tabId: 7, url: origin + '/apm/home' });
        assert.equal(out.success, false, JSON.stringify(args));
        assert.equal(calls, 0);
      } finally {
        globalThis.fetch = saved;
      }
    }

    // Error envelopes, non-object bodies, denied scope and redirects fail closed on both routes.
    for (const [payload, http] of [
      [{ data: definitions, errors: ['Fixture forbidden'] }], [{ data: definitions, error: 'Fixture error' }], [{ errors: [] }],
      [{ data: 'fixture' }], [[]], [definitions], ['fixture'], [null], [null, { body: '' }],
      [null, { body: '<html>Sign in</html>', headers: { 'Content-Type': 'text/html' } }],
      [{ data: definitions }, { status: 401 }], [{ data: definitions }, { status: 403 }],
      [{ data: definitions }, { status: 429, headers: { 'Retry-After': '2' } }],
      [{ data: definitions }, { status: 302, headers: { Location: 'https://elsewhere.example.test/' } }]
    ]) {
      const failed = await replayPair(entry.recipe, legacyHandler, { query: 'web' }, payload, origin, { invoke: routed, ...http });
      assert.equal(failed.legacy.success, false, JSON.stringify([payload, http]));
      assert.equal(failed.migrated.success, false, JSON.stringify([payload, http]));
      assert.equal(failed.migrated.data, undefined);
      assert.equal(failed.migrated.text, undefined);
    }

    const args = { query: 'web' };
    assert.equal(interpretRecipe(entry.recipe, args, trusted).success, true);
    for (const tabOrigin of ['https://us3.datadoghq.com', 'https://app.datadoghq.eu', 'https://app.datadoghq.com.example.test',
      'http://app.datadoghq.com']) {
      assert.equal(interpretRecipe(entry.recipe, args, { ...trusted, tabOrigin }).success, false, tabOrigin);
    }
    for (const altered of [
      { ...entry.recipe, endpoint: '/api/v2/services' },
      { ...entry.recipe, id: 'datadog.list_services' },
      { ...entry.recipe, id: 'webflow.get_workspace_billing' },
      { ...entry.recipe, responseDecoder: 'webflow-dashboard' },
      { ...entry.recipe, responseDecoder: 'redfin-stingray' },
      { ...entry.recipe, authStrategy: 'none' },
      { ...entry.recipe, request: { ...entry.recipe.request, header: { Accept: 'application/json, text/plain, */*' } } }
    ]) {
      assert.equal(interpretRecipe(altered, args, trusted).success, false);
    }

    migration.cohorts.find(cohort => cohort.id === 'datadog-reads').enabled = false;
    const rolledBack = catalog.resolve(slug, origin);
    assert.equal(rolledBack.tier, 'T1a');
    assert.equal(typeof rolledBack.handler.handle, 'function');
  } finally {
    if (previous === undefined) delete globalThis.FsbRecipeIndex;
    else globalThis.FsbRecipeIndex = previous;
  }
});
