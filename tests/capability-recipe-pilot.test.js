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
      assert.deepEqual(worlds, http.rollback ? ['MAIN', 'MAIN'] : ['MAIN', 'ISOLATED']);
    }
    // The v3 transport additionally pins the origin. The data sent to the
    // vendor and the existing cookie policy must otherwise match exactly.
    assert.equal(requests.length, 2);
    const [previous, current] = requests;
    const targetOrigin = recipe.request.publicAppView ? 'https://public.api.bsky.app'
      : linear ? linearApi : recipe.request.lucidHost ? 'https://' + recipe.request.lucidHost : recipe.request.storageRead === 'hack2hire' ? 'https://api.hack2hire.com' : origin;
    const mode = http.rollback ? previous.mode : targetOrigin === origin ? 'same-origin' : 'cors';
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
  for (const slug of ['chatgpt.get_current_user', 'claude.list_projects', 'figma.list_recent_files']) {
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

test('Retool app documentation and components preserve their bundled read contracts', async () => {
  await compiler;
  const catalog = require('../extension/utils/capability-catalog.js');
  const { invoke } = require('../extension/utils/capability-router.js');
  const handlers = require('../catalog/handlers/retool.js');
  const bundle = require('../extension/catalog/recipe-index.generated.js');
  const previous = globalThis.FsbRecipeIndex;
  const tenant = 'https://fixture-team.retool.com';
  const args = { page_uuid: 'page-1' };
  const component = ['~#iR', ['^ ', 'v', ['^ ',
    'type', 'widget', 'subtype', 'TextWidget', 'container', 'body',
    'position2', ['~#iR', ['^ ', 'v', ['^ ', 'row', 2, 'width', 12]]],
    'template', ['~#iM', ['text', 'Fixture text', 'unrecognized', 'excluded', '__proto__', { unexpected: true }]]
  ]]];
  const app = { page: { data: {
    appState: JSON.stringify(['~#iR', ['^ ', 'v', ['^ ', 'plugins', ['~#iOM', ['text1', component, 'broken', null]]]]]),
    unrelated: 'Excluded app state field'
  } } };
  try {
    const migration = structuredClone(bundle.migration);
    globalThis.FsbRecipeIndex = { ...bundle, migration };
    catalog.seedHeadHandlers();
    const docs = catalog.resolve('retool.get_app_docs', tenant);
    const components = catalog.resolve('retool.list_components', tenant);
    for (const entry of [docs, components]) {
      assert.equal(entry.tier, 'T1b', entry.recipe.id);
      assert.equal(entry.legacyHandler.handler.sideEffectClass, 'read');
      const denied = await replayPair(entry.recipe, handlers[entry.recipe.id], args, { error: 'Fixture app denied' }, tenant, { status: 403 });
      assert.equal(denied.migrated.success, false);
      assert.equal(denied.migrated.status, 403);
      assert.equal(denied.migrated.data, undefined);
    }
    for (const body of ['Fixture documentation', '']) {
      const plain = await replayPair(docs.recipe, handlers[docs.recipe.id], args, null, tenant, {
        invoke, body, headers: { 'Content-Type': 'text/plain' }
      });
      assert.equal(plain.migrated.tier, 'T1b');
      assert.equal(plain.migrated.text, plain.legacy.text);
      assert.equal(plain.migrated.text, body);
      assert.equal(plain.request.url, tenant + '/api/pages/uuids/page-1/documentation');
    }
    const list = await replayPair(components.recipe, handlers[components.recipe.id], args, app, tenant, { invoke });
    assert.equal(list.migrated.tier, 'T1b');
    assert.deepEqual(list.migrated.data, { components: [{
      id: 'text1', type: 'widget', subtype: 'TextWidget', container: 'body',
      position: { row: 2, col: 0, width: 12, height: 0 }, properties: { text: 'Fixture text' }
    }] });
    const malformed = await replayPair(components.recipe, handlers[components.recipe.id], args,
      { page: { data: { appState: 'not JSON' } } }, tenant);
    assert.deepEqual(malformed.migrated.data, { components: [] });

    migration.cohorts.find(cohort => cohort.id === 'retool-reads').enabled = false;
    for (const entry of [docs, components]) {
      assert.equal(catalog.resolve(entry.recipe.id, tenant).tier, 'T1a');
    }
    assert.equal(catalog.resolve('retool.get_resource', tenant).tier, 'T1a');
  } finally {
    if (previous === undefined) delete globalThis.FsbRecipeIndex;
    else globalThis.FsbRecipeIndex = previous;
  }
});

test('Retool page reads deny a mismatched tab, a login response and CSRF echo', async () => {
  await compiler;
  require('../catalog/handlers/retool.js');
  const recipe = require('../catalog/recipes/cohorts/retool.get_app_docs.json');
  const tenant = 'https://fixture-team.retool.com';
  const options = { trustedProvenance: 'bundled', tabOrigin: tenant };
  const args = { page_uuid: 'page-1' };
  for (const page_uuid of ['', '../settings', '%2e%2e', 'page-1/documentation', '..']) {
    assert.equal(interpretRecipe(recipe, { page_uuid }, options).success, false, page_uuid);
  }
  for (const override of [{ endpoint: '/api/resources' }, { method: 'POST' }, {
    request: { ...recipe.request, query: { extra: 'fixture' } }
  }]) {
    assert.equal(interpretRecipe({ ...recipe, ...override }, args, options).success, false);
  }
  const bound = interpretRecipe(recipe, args, options);
  assert.equal(bound.success, true);
  const original = { fetch: globalThis.fetch, chrome: globalThis.chrome, location: globalThis.location, document: globalThis.document };
  const fixtureCsrf = 'fixture-csrf';
  let origin = 'https://other-fixture-team.retool.com';
  let injections = 0;
  let requests = 0;
  globalThis.location = { origin: tenant };
  globalThis.document = { cookie: '' };
  globalThis.chrome = {
    tabs: { get: async id => ({ id, url: origin + '/apps/page-1' }) },
    scripting: { executeScript: async ({ func, args: scriptArgs }) => {
      injections++;
      return [{ result: await func(...scriptArgs) }];
    } }
  };
  let fixture = { body: 'Fixture documentation', status: 200, contentType: 'text/plain' };
  globalThis.fetch = async (url, request) => {
    requests++;
    assert.equal(url, bound.spec.url);
    assert.equal(request.redirect, 'manual');
    assert.equal(request.headers['X-Xsrf-Token'], fixtureCsrf);
    const response = new Response(fixture.body, { status: fixture.status, headers: { 'Content-Type': fixture.contentType } });
    Object.defineProperty(response, 'url', { value: url });
    return response;
  };
  try {
    assert.equal((await executeBoundSpec(bound.spec, 7)).code, 'RECIPE_ORIGIN_MISMATCH');
    assert.equal(injections, 0);
    origin = tenant;
    for (const override of [
      { url: tenant + '/api/resources' },
      { url: tenant + '/api/pages/uuids/page-1?next=/api/resources' },
      { followRedirects: true }
    ]) {
      assert.equal((await executeBoundSpec({ ...bound.spec, ...override }, 7)).failureKind, 'origin');
    }
    globalThis.location = { origin: 'https://other-fixture-team.retool.com' };
    assert.equal((await executeBoundSpec(bound.spec, 7)).failureKind, 'origin');
    globalThis.location = { origin: tenant };
    assert.equal((await executeBoundSpec(bound.spec, 7)).failureKind, 'auth');
    assert.equal(requests, 0);
    globalThis.document.cookie = 'xsrfToken=' + fixtureCsrf;
    for (const input of [
      { body: '<html>Sign in</html>', status: 200, contentType: 'text/html; charset=utf-8' },
      { body: '', status: 302, contentType: 'text/plain' },
      { body: '{"documentation":"\\u0066ixture-csrf"}', status: 200, contentType: 'application/json' },
      { body: 'x'.repeat(256 * 1024 + 1), status: 200, contentType: 'text/plain' }
    ]) {
      fixture = input;
      const result = await executeBoundSpec(bound.spec, 7);
      assert.equal(result.success, false);
      assert.equal(result.text, undefined);
      assert.equal(result.data, undefined);
      assert.equal(JSON.stringify(result).includes(fixtureCsrf), false);
    }
  } finally {
    for (const [name, value] of Object.entries(original)) {
      if (value === undefined) delete globalThis[name];
      else globalThis[name] = value;
    }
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

test('CircleCI pipeline recipes preserve project scope, mine and the next page', async () => {
  await compiler;
  require('../catalog/handlers/circleci.js');
  const catalog = require('../extension/utils/capability-catalog.js');
  const { invoke } = require('../extension/utils/capability-router.js');
  catalog.seedHeadHandlers();
  const origin = 'https://app.circleci.com';
  const slug = 'circleci.list_pipelines';
  const saved = {
    FsbRecipeIndex: globalThis.FsbRecipeIndex, FsbConsentGate: globalThis.FsbConsentGate, chrome: globalThis.chrome
  };
  const branch = 'release/next & é';
  const cursor = 'plus+slash/equals=';
  const data = {
    items: [{ id: 'first', vcs: { branch } }, { id: 'other', vcs: { branch: 'main' } }, null],
    next_page_token: cursor,
    fixture_metadata: 'preserved'
  };
  try {
    const index = require('../extension/catalog/recipe-index.generated.js');
    globalThis.FsbRecipeIndex = index;
    const { recipe, legacyHandler } = catalog.resolve(slug, origin);
    assert.equal(legacyHandler.tier, 'T1a');
    const replay = (args, payload, http = {}) => replayPair(recipe, legacyHandler.handler, args, payload, origin, { invoke, ...http });
    for (const [project_slug, mine] of [
      ['gh/fixture/repository', undefined],
      ['bb/fixture/repository', false],
      ['circleci/FixtureOrganizationId/FixtureProjectId', true]
    ]) {
      const firstArgs = mine === undefined ? { project_slug } : { project_slug, mine, branch };
      const first = await replay(firstArgs, data);
      const firstRequest = new URL(first.request.url);
      const expectedPath = '/api/v2/project/' + project_slug + '/pipeline' + (mine ? '/mine' : '');
      assert.equal(first.migrated.tier, 'T1b');
      assert.equal(first.request.method, 'GET');
      assert.equal(first.request.redirect, 'manual');
      assert.equal(firstRequest.pathname, expectedPath);
      assert.deepEqual([...firstRequest.searchParams], mine === false ? [['branch', branch]] : []);
      assert.equal(first.migrated.data.next_page_token, cursor);
      assert.equal(first.migrated.data.fixture_metadata, data.fixture_metadata);
      assert.deepEqual(first.migrated.data.items, mine ? data.items.slice(0, 1) : data.items);

      const second = await replay({ ...firstArgs, page_token: first.migrated.data.next_page_token }, {
        items: [{ id: 'second', vcs: { branch } }], next_page_token: null
      });
      const secondRequest = new URL(second.request.url);
      assert.equal(second.migrated.tier, 'T1b');
      assert.equal(secondRequest.pathname, expectedPath);
      assert.deepEqual([...secondRequest.searchParams],
        mine === false ? [['branch', branch], ['page-token', cursor]] : [['page-token', cursor]]);
      assert.equal(second.migrated.data.next_page_token, null);
      assert.deepEqual(second.migrated.data.items.map(item => item.id), ['second']);
    }

    const mineArgs = { project_slug: 'gh/fixture/repository', mine: true };
    const unfiltered = await replay(mineArgs, data);
    assert.deepEqual(unfiltered.migrated.data, data);
    const emptyBranch = await replay({ ...mineArgs, branch: '' }, data, { invoke: undefined });
    assert.deepEqual(emptyBranch.migrated.data, data);
    const forbidden = await replay(mineArgs, { message: 'Fixture permission denied' }, { status: 403 });
    assert.equal(forbidden.migrated.code, 'RECIPE_FORBIDDEN');
    assert.equal(forbidden.migrated.data, undefined);

    const options = { trustedProvenance: 'bundled', tabOrigin: origin };
    assert.equal(interpretRecipe(recipe, mineArgs, { ...options, tabOrigin: 'https://other.example' }).success, false);
    assert.equal(interpretRecipe(recipe, { ...mineArgs, project_slug: 'gh/../me' }, options).success, false);
    const other = { ...recipe, endpoint: '/api/v2/project/{{project_slug}}/envvar' };
    assert.equal(interpretRecipe(other, mineArgs, options).success, false);

    globalThis.chrome = {
      tabs: { get: async tabId => ({ id: tabId, url: 'https://other.example/project' }) },
      scripting: { executeScript: async () => assert.fail('disallowed read reached the selected tab') }
    };
    const { spec } = interpretRecipe(recipe, mineArgs, options);
    assert.equal((await executeBoundSpec(spec, 7)).code, 'RECIPE_ORIGIN_MISMATCH');
    globalThis.FsbConsentGate = { evaluate: async consent => {
      assert.equal(consent.origin, origin);
      assert.equal(consent.slug, slug);
      assert.equal(consent.method, 'GET');
      return { decision: 'off' };
    } };
    assert.equal((await invoke(slug, mineArgs, { origin, tabId: 7 })).code, 'RECIPE_CONSENT_REQUIRED');
    globalThis.FsbConsentGate = saved.FsbConsentGate;

    globalThis.FsbRecipeIndex = { ...index, migration: { ...index.migration, cohorts: index.migration.cohorts.map(cohort =>
      cohort.id === 'circleci-reads' ? { ...cohort, enabled: false } : cohort
    ) } };
    const rollback = await replayPair(recipe, legacyHandler.handler, { ...mineArgs, branch }, data, origin, {
      invoke, rollback: true
    });
    assert.equal(rollback.migrated.tier, 'T1a');
    assert.deepEqual(rollback.migrated.data.items, data.items.slice(0, 1));
  } finally {
    for (const [name, value] of Object.entries(saved)) {
      if (value === undefined) delete globalThis[name];
      else globalThis[name] = value;
    }
  }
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
  for (const { slug, handler, sampleArgs } of pageReadCohortCases()) {
    assert.ok(operations.has(slug));
    const recipe = require('../catalog/recipes/cohorts/' + slug + '.json');
    const result = await compilePageReadCandidate(slug, handler, sampleArgs);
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

test('Analytics page recipes replay fixed reads on the selected property and keep page authorization local', async () => {
  await compiler;
  const catalog = require('../extension/utils/capability-catalog.js');
  const { invoke } = require('../extension/utils/capability-router.js');
  const origin = 'https://analytics.google.com';
  const dataApi = 'https://analyticsdata.googleapis.com/v1beta/properties/';
  const accountsApi = 'https://analyticssuitefrontend-pa.clients6.google.com/v1/search/gaEntityHeadersPaged';
  const tabId = 12;
  const selection = new URL(origin + '/analytics/web/#/a100p123/reports');
  const fixtureKey = 'synthetic-analytics-api-key';
  const cursor = 'page+2/=';
  const account = { id: '100', name: 'Fixture account' };
  const dim = { apiName: 'country', uiName: 'Country', description: 'Country', category: 'Session' };
  const metric = { apiName: 'activeUsers', uiName: 'Users', description: 'Active users', category: 'User', type: 'TYPE_INTEGER' };
  const report = {
    dimensionHeaders: [{ name: 'country' }], metricHeaders: [{ name: 'activeUsers' }],
    rows: [{ dimensionValues: [{ value: 'US' }], metricValues: [{ value: '3' }] }], rowCount: 1
  };
  const expectedReport = {
    dimension_headers: [{ name: 'country' }], metric_headers: [{ name: 'activeUsers' }],
    rows: [{ dimensions: ['US'], metrics: ['3'] }], row_count: 1
  };
  const calls = [];
  let injectCount = 0;
  let fixtureOverride;
  let consentMode = 'auto';
  let browserTabUrl = selection.href;
  const globals = ['FsbRecipeIndex', 'FsbConsentPolicyStore', 'chrome', 'location', 'preload', 'gapi', 'fetch'];
  const saved = Object.fromEntries(globals.map(key => [key, globalThis[key]]));
  require('../extension/catalog/handlers/ganalytics.js');
  catalog.seedHeadHandlers();
  globalThis.FsbRecipeIndex = require('../extension/catalog/recipe-index.generated.js');
  globalThis.FsbConsentPolicyStore = {
    readPolicies: async () => ({}),
    getConsentForOrigin: () => ({ mode: consentMode, mutating: false })
  };
  globalThis.location = selection;
  globalThis.preload = {
    obfuscatedUserId: 'analytics-fixture-user',
    globals: { gmsSuiteApiKey: fixtureKey },
    accountTree: { accounts: [{ ...account, privateField: 'excluded' }] }
  };
  const fixtureData = (path, body) => {
    if (path === accountsApi) {
      return body.pageOptions.pageToken.token === cursor ? {
        header: [{ type: 'GA_PROPERTY', id: '200', name: 'Fixture property', parentId: account.id,
          propertyMeta: { propertyId: '123', serviceLevel: 'STANDARD' } }]
      } : {
        header: [{ type: 'GA_ACCOUNT', ...account, entityId: 'acct', accountMeta: { accountStatus: 'ACTIVE' } }],
        nextPageToken: cursor
      };
    }
    if (path === dataApi + '123/metadata' || path === dataApi + '0/metadata') {
      return { dimensions: [dim], metrics: [metric], privateField: 'excluded' };
    }
    if (path === dataApi + '123:checkCompatibility') return {
      dimensionCompatibilities: [{ dimensionMetadata: dim, compatibility: 'COMPATIBLE' }],
      metricCompatibilities: [{ metricMetadata: metric, compatibility: 'INCOMPATIBLE' }]
    };
    if (path === dataApi + '123:batchRunReports') return { reports: body.requests.map(() => report) };
    return assert.fail('Unexpected Analytics path ' + path);
  };
  globalThis.gapi = { client: { async request({ path, method, params, body, headers }) {
    assert.deepEqual(params, { key: fixtureKey });
    assert.deepEqual(headers, method === 'POST' ? { 'Content-Type': 'application/json' } : {});
    const payload = body ? JSON.parse(body) : undefined;
    calls.push({ path, method, body: payload });
    return fixtureOverride ? fixtureOverride() : { status: 200, result: fixtureData(path, payload) };
  } } };
  globalThis.fetch = async () => assert.fail('Unexpected direct Analytics fetch');
  globalThis.chrome = {
    tabs: { get: async id => {
      assert.equal(id, tabId);
      return { id, url: browserTabUrl };
    } },
    scripting: { executeScript: async ({ world, target, func, args }) => {
      injectCount++;
      assert.equal(world, 'MAIN');
      assert.deepEqual(target, { tabId });
      assert.doesNotMatch(JSON.stringify(args), new RegExp(fixtureKey));
      const result = await func(...args);
      assert.doesNotMatch(JSON.stringify(result), new RegExp(fixtureKey));
      return [{ result }];
    } }
  };

  const slug = action => 'ganalytics.' + action;
  const run = (action, args = {}) => invoke(slug(action), args, { origin, tabId, url: browserTabUrl });
  const replay = async (action, args, expected, requests = []) => {
    const entry = catalog.resolve(slug(action), origin);
    assert.equal(entry.tier, 'T1b', action);
    assert.equal(entry.legacyHandler?.tier, 'T1a', action);
    const { executeBoundPageRead } = require('../extension/utils/capability-fetch.js');
    const legacy = await entry.legacyHandler.handler.handle(args, { origin, tabId, url: browserTabUrl, executeBoundPageRead });
    const migrated = await run(action, args);
    assert.deepEqual(legacy, { success: true, status: 200, data: expected }, action);
    assert.deepEqual(migrated, { ...legacy, tier: 'T1b' }, action);
    assert.deepEqual(calls.splice(0), [...requests, ...requests], action);
  };
  try {
    await replay('get_active_property', {}, { property_id: '123', url_hash: selection.hash });
    await replay('get_current_user', {}, { user_id: 'analytics-fixture-user', account_count: 1, accounts: [account] });

    globalThis.location = new URL(origin + '/analytics/web/#/admin');
    await replay('get_active_property', {}, { property_id: '', url_hash: '#/admin' });
    globalThis.location = selection;

    await replay('get_metadata', { property_id: '123', category: 'Session' }, {
      dimensions: [{ api_name: dim.apiName, ui_name: dim.uiName, description: dim.description, category: dim.category }],
      metrics: [], dimension_count: 1, metric_count: 0
    }, [{ path: dataApi + '123/metadata', method: 'GET', body: undefined }]);
    await replay('get_metadata', { property_id: '0' }, {
      dimensions: [{ api_name: dim.apiName, ui_name: dim.uiName, description: dim.description, category: dim.category }],
      metrics: [{ api_name: metric.apiName, ui_name: metric.uiName, description: metric.description,
        category: metric.category, type: metric.type }], dimension_count: 1, metric_count: 1
    }, [{ path: dataApi + '0/metadata', method: 'GET', body: undefined }]);
    const compatibility = {
      compatible_dimensions: [{ api_name: dim.apiName, compatible: true }],
      compatible_metrics: [{ api_name: metric.apiName, compatible: false }]
    };
    await replay('check_compatibility', { property_id: '123' }, compatibility, [
      { path: dataApi + '123:checkCompatibility', method: 'POST', body: {} }
    ]);
    await replay('check_compatibility', { property_id: '123', dimensions: ['country'], metrics: ['activeUsers'] },
      compatibility, [{ path: dataApi + '123:checkCompatibility', method: 'POST',
        body: { dimensions: [{ name: 'country' }], metrics: [{ name: 'activeUsers' }] } }]);

    const batchArgs = { property_id: '123', reports: [
      { start_date: 'yesterday', end_date: 'today', metrics: ['activeUsers'], dimensions: ['country'] },
      { start_date: '7daysAgo', end_date: 'yesterday', metrics: ['sessions'], limit: 25 }
    ] };
    await replay('run_batch_report', batchArgs, { reports: [expectedReport, expectedReport] }, [
      { path: dataApi + '123:batchRunReports', method: 'POST', body: {
        requests: [
          { dateRanges: [{ startDate: 'yesterday', endDate: 'today' }], metrics: [{ name: 'activeUsers' }],
            limit: '100', dimensions: [{ name: 'country' }] },
          { dateRanges: [{ startDate: '7daysAgo', endDate: 'yesterday' }], metrics: [{ name: 'sessions' }], limit: '25' }
        ]
      } }
    ]);

    await replay('list_accounts', {}, { accounts: [{ ...account, entity_id: 'acct', status: 'ACTIVE',
      properties: [{ id: '200', name: 'Fixture property', property_id: '123', account_id: '100', service_level: 'STANDARD' }]
    }] }, ['', cursor].map(token => ({
      path: accountsApi, method: 'POST', body: { personalOnly: false, pageOptions: { pageToken: { token } } }
    })));

    consentMode = 'off';
    const deniedCount = injectCount;
    assert.equal((await run('run_batch_report', batchArgs)).code, 'RECIPE_CONSENT_REQUIRED');
    assert.equal(injectCount, deniedCount);
    consentMode = 'auto';
    browserTabUrl = 'https://example.test/';
    assert.equal((await run('get_current_user')).code, 'RECIPE_ORIGIN_MISMATCH');
    assert.equal(injectCount, deniedCount);
    browserTabUrl = selection.href;
    globalThis.location = new URL('https://example.test/');
    assert.equal((await run('get_current_user')).code, 'RECIPE_ORIGIN_MISMATCH');
    globalThis.location = selection;
    assert.equal((await run('run_batch_report', { ...batchArgs, property_id: '321' })).code, 'RECIPE_ORIGIN_MISMATCH');
    assert.equal((await run('get_metadata', { property_id: '123/../../other' })).code, 'RECIPE_ORIGIN_MISMATCH');
    assert.equal((await run('run_batch_report', {
      ...batchArgs, reports: [{ ...batchArgs.reports[0], property: 'properties/321' }]
    })).code, 'RECIPE_SCHEMA_INVALID');
    globalThis.location = new URL(origin + '/analytics/web/#/admin?%61ccess_token=synthetic-fragment');
    const badFragment = await run('get_active_property');
    assert.equal(badFragment.code, 'RECIPE_DOM_FALLBACK_PENDING');
    assert.doesNotMatch(JSON.stringify(badFragment), /synthetic-fragment/);
    globalThis.location = selection;
    assert.deepEqual(calls, []);

    fixtureOverride = () => Promise.reject({ status: 403, result: { error: { message: fixtureKey } } });
    assert.equal((await run('check_compatibility', { property_id: '123' })).reason, 'ganalytics-gapi-auth-failed');
    fixtureOverride = () => ({ status: 200, result: { metrics: [{ apiName: fixtureKey }] } });
    assert.equal((await run('get_metadata', { property_id: '123' })).reason, 'ganalytics-response-rejected');
    fixtureOverride = () => {
      globalThis.location = new URL(origin + '/analytics/web/#/a101p124/reports');
      return { status: 200, result: { nextPageToken: cursor } };
    };
    assert.equal((await run('list_accounts')).reason, 'ganalytics-page-scope-changed');
    assert.equal(calls.splice(0).length, 3);
    globalThis.location = selection;
    fixtureOverride = undefined;
    const index = globalThis.FsbRecipeIndex;
    globalThis.FsbRecipeIndex = { ...index, migration: {
      ...index.migration, cohorts: index.migration.cohorts.map(cohort =>
        cohort.id === 'ganalytics-page-reads' ? { ...cohort, enabled: false } : cohort)
    } };
    const rollback = await run('check_compatibility', { property_id: '123' });
    assert.equal(rollback.tier, 'T1a');
    assert.deepEqual(rollback.data, compatibility);
    assert.deepEqual(calls, [{ path: dataApi + '123:checkCompatibility', method: 'POST', body: {} }]);
  } finally {
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) delete globalThis[key];
      else globalThis[key] = value;
    }
  }
});

test('Temporal page reads preserve the selected namespace, projection, and schedule cursor', async () => {
  await compiler;
  const { executeBoundPageRead } = require('../extension/utils/capability-fetch.js');
  const catalog = require('../extension/utils/capability-catalog.js');
  const { FsbConsentGate, invoke } = require('../extension/utils/capability-router.js');
  const keys = ['FsbRecipeIndex', 'FsbConsentPolicyStore', 'chrome', 'location', 'localStorage', 'fetch'];
  const saved = Object.fromEntries(keys.map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
  const bundle = require('../extension/catalog/recipe-index.generated.js');
  const migration = structuredClone(bundle.migration);
  const origin = 'https://cloud.temporal.io';
  const namespace = 'fixture-west.acct1';
  const namespaceOrigin = 'https://' + namespace + '.web.tmprl.cloud';
  const api = namespaceOrigin + '/api/v1/namespaces/' + namespace;
  const context = { origin, tabId: 7, url: origin + '/namespaces/' + namespace + '/workflows', executeBoundPageRead };
  const carrier = ['temporal', 'synthetic', 'auth', 'sentinel'].join('-');
  const authKey = '@@auth0spajs@@::nTmmPY5xUpQnSr7gRZh7s33hNamtCeDg::https://saas-api.tmprl.cloud::openid';
  const cursor = 'fixture+page/=';
  const requests = [];
  let authReads = 0;
  let storageKey = authKey;
  let http = 200;
  let payload;
  let finalUrl;
  let tabUrl = context.url;
  try {
    globalThis.FsbRecipeIndex = { ...bundle, migration };
    require('../extension/catalog/handlers/temporal.js');
    catalog.seedHeadHandlers();
    globalThis.location = new URL(tabUrl);
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true, value: {
        length: 1, key: () => storageKey,
        getItem: () => {
          authReads++;
          return JSON.stringify({ body: { access_token: carrier }, expiresAt: Date.now() / 1000 + 3600 });
        }
      }
    });
    globalThis.chrome = {
      tabs: { get: async id => {
        assert.equal(id, context.tabId);
        return { id, url: tabUrl };
      } },
      scripting: { executeScript: async ({ world, target, func, args }) => {
        assert.equal(world, 'ISOLATED');
        assert.deepEqual(target, { tabId: context.tabId });
        assert.equal(JSON.stringify(args).includes(carrier), false);
        const result = await func(...args);
        assert.equal(JSON.stringify(result).includes(carrier), false);
        return [{ result }];
      } }
    };
    globalThis.fetch = async (url, init) => {
      assert.equal(init.headers.Authorization === 'Bearer ' + carrier, true);
      assert.ok(init.signal instanceof AbortSignal);
      requests.push({ url, method: init.method, credentials: init.credentials, redirect: init.redirect, mode: init.mode });
      const response = new Response(JSON.stringify(payload), { status: http, headers: { 'content-type': 'application/json' } });
      Object.defineProperty(response, 'url', { value: finalUrl ?? url });
      return response;
    };

    async function replay(action, args, vendorPayload, expectedData, path) {
      payload = vendorPayload;
      const slug = 'temporal.' + action;
      const entry = catalog.resolve(slug, origin);
      const consent = await FsbConsentGate.evaluate({ origin, slug, entry });
      assert.equal(consent.method, 'GET');
      assert.equal(consent.sideEffectClass, 'read');
      assert.equal(entry.tier, 'T1b');
      assert.equal(entry.legacyHandler.tier, 'T1a');
      const legacy = await entry.legacyHandler.handler.handle(args, context);
      const result = await invoke(slug, args, context);
      assert.deepEqual(legacy, { success: true, status: 200, data: expectedData });
      assert.deepEqual(result, { ...legacy, tier: 'T1b' });
      const expectedRequest = { url: api + path, method: 'GET', credentials: 'include', redirect: 'manual', mode: 'cors' };
      assert.deepEqual(requests.splice(0), [expectedRequest, expectedRequest]);
      return result.data;
    }

    const expectedSchedule = id => ({
      schedule_id: id, workflow_type: 'FixtureWorkflow', task_queue: '', spec_summary: 'every 600s',
      overlap_policy: '', state: 'active', recent_actions_count: 0, next_action_times: []
    });
    const schedule = id => ({ scheduleId: id, info: { workflowType: { name: 'FixtureWorkflow' }, spec: { interval: [{ interval: '600s' }] } } });
    const first = await replay('list_schedules', {}, { schedules: [schedule('first')], nextPageToken: cursor },
      { schedules: [expectedSchedule('first')], next_page_token: cursor }, '/schedules?maximumPageSize=100');
    await replay('list_schedules', { namespace, page_size: 1, next_page_token: first.next_page_token }, { schedules: [schedule('second')] },
      { schedules: [expectedSchedule('second')], next_page_token: '' }, '/schedules?maximumPageSize=1&nextPageToken=fixture%2Bpage%2F%3D');
    await replay('get_schedule', { schedule_id: 'fixture schedule' }, {
      schedule: { action: { startWorkflow: { workflowId: 'fixture-workflow', workflowType: { name: 'FixtureWorkflow' } } },
        spec: { cronExpressions: ['0 12 * * *'] }, state: { paused: true } }
    }, {
      schedule_id: 'fixture schedule', workflow_type: 'FixtureWorkflow', workflow_id: 'fixture-workflow', task_queue: '',
      spec_summary: '0 12 * * *', overlap_policy: '', catchup_window: '', paused: true, notes: '',
      action_count: '0', recent_actions: [], next_action_times: []
    }, '/schedules/fixture%20schedule');
    await replay('get_task_queue', { task_queue: 'fixture queue' }, {
      pollers: [{ identity: 'fixture-worker' }], effectiveRateLimit: { requestsPerSecond: 12, rateLimitSource: 'FIXTURE' }
    }, {
      pollers: [{ identity: 'fixture-worker', last_access_time: '', rate_per_second: 0, worker_version_capabilities_build_id: '' }],
      rate_limit_per_second: 12, rate_limit_source: 'FIXTURE'
    }, '/task-queues/fixture%20queue');
    const workflowArgs = { workflow_id: 'fixture-flow', run_id: 'fixture+run' };
    await replay('get_workflow', workflowArgs, {
      workflowExecutionInfo: { execution: { workflowId: workflowArgs.workflow_id, runId: workflowArgs.run_id },
        memo: { fields: { note: { data: 'aGVsbG8=' } } } }
    }, {
      workflow_id: workflowArgs.workflow_id, run_id: workflowArgs.run_id, type: '', status: '', task_queue: '',
      start_time: '', execution_time: '', close_time: '', history_length: '0', memo: { note: 'hello' },
      parent_workflow_id: '', parent_run_id: '', root_workflow_id: '', root_run_id: '', history_size_bytes: '0',
      state_transition_count: '0', first_run_id: '', execution_timeout: '0s', run_timeout: '0s', task_timeout: '10s',
      search_attributes: {}
    }, '/workflows/fixture-flow?execution.runId=fixture%2Brun');

    const slug = 'temporal.list_schedules';
    const recipe = catalog.resolve(slug, origin).recipe;
    for (const action of ['count_workflows', 'get_settings', 'get_workflow_history', 'list_workflows']) {
      assert.equal(catalog.resolve('temporal.' + action, origin).tier, 'T1a');
      assert.equal(interpretRecipe({ ...recipe, id: 'temporal.' + action, pageRead: { namespace: 'temporal', action } },
        {}, { trustedProvenance: 'bundled', tabOrigin: origin }).code, 'RECIPE_SCHEMA_INVALID');
    }
    assert.equal(interpretRecipe(recipe, {}).code, 'RECIPE_SIGNATURE_INVALID');
    const priorReads = authReads;
    assert.equal((await invoke(slug, { namespace: 'other.acct2' }, context)).code, 'RECIPE_ORIGIN_MISMATCH');
    for (const schedule_id of ['.', '..', 'wrong/segment', 'wrong\\segment', 'wrong%2Fsegment', 'wrong:verb', 'wrong;param']) {
      assert.equal((await invoke('temporal.get_schedule', { schedule_id }, context)).code, 'RECIPE_SCHEMA_INVALID');
    }
    assert.equal((await invoke(slug, { page_size: 201 }, context)).code, 'RECIPE_SCHEMA_INVALID');
    globalThis.location = new URL(origin + '/namespaces/other.acct2/workflows');
    assert.equal((await invoke(slug, {}, context)).code, 'RECIPE_ORIGIN_MISMATCH');
    globalThis.location = new URL(origin + '/workflows?next=/namespaces/' + namespace);
    assert.equal((await invoke(slug, {}, context)).reason, 'temporal-namespace-unavailable');
    globalThis.location = new URL(context.url);
    tabUrl = 'https://unrelated.example/';
    assert.equal((await invoke(slug, {}, context)).code, 'RECIPE_ORIGIN_MISMATCH');
    tabUrl = context.url;
    globalThis.FsbConsentPolicyStore = { readPolicies: async () => ({}), getConsentForOrigin: () => ({ mode: 'off' }) };
    assert.equal((await invoke(slug, {}, context)).code, 'RECIPE_CONSENT_REQUIRED');
    delete globalThis.FsbConsentPolicyStore;
    storageKey = authKey.replace('saas-api.tmprl.cloud', 'saas-api.tmprl.cloud.invalid');
    assert.equal((await invoke(slug, {}, context)).reason, 'temporal-auth-unavailable');
    storageKey = authKey;
    assert.equal(authReads, priorReads);
    assert.deepEqual(requests, []);

    http = 403;
    payload = { ignored: true };
    assert.equal((await invoke(slug, {}, context)).reason, 'temporal-auth-failed');
    http = 302;
    assert.equal((await invoke(slug, {}, context)).reason, 'temporal-auth-failed');
    http = 200;
    finalUrl = 'https://unrelated.example/redirected?echo=' + carrier;
    assert.equal((await invoke(slug, {}, context)).reason, 'temporal-auth-failed');
    finalUrl = undefined;
    payload = { error: 'invalid shape', schedules: [] };
    assert.equal((await invoke(slug, {}, context)).reason, 'temporal-response-shape');
    payload = { schedules: [], ignored: '-'.repeat(4 * 1024 * 1024) };
    assert.equal((await invoke(slug, {}, context)).code, 'RECIPE_RESPONSE_TOO_LARGE');
    payload = { schedules: [], nextPageToken: carrier };
    assert.equal((await invoke(slug, {}, context)).reason, 'temporal-auth-echo');
    payload = { workflowExecutionInfo: { memo: { fields: { echo: { data: btoa(carrier) } } } } };
    assert.equal((await invoke('temporal.get_workflow', workflowArgs, context)).reason, 'temporal-auth-echo');
    assert.equal(requests.splice(0).length, 7);

    tabUrl = namespaceOrigin + '/workflows';
    globalThis.location = new URL(tabUrl);
    payload = { schedules: [] };
    const namespaceContext = { ...context, origin: namespaceOrigin, url: tabUrl };
    const result = await invoke(slug, {}, namespaceContext);
    assert.deepEqual(result.data, { schedules: [], next_page_token: '' });
    assert.equal(result.tier, 'T1b');
    assert.deepEqual(requests.splice(0), [{
      url: api + '/schedules?maximumPageSize=100', method: 'GET', credentials: 'include', redirect: 'manual', mode: 'same-origin'
    }]);
    migration.cohorts.find(cohort => cohort.id === 'temporal-page-reads').enabled = false;
    const rollback = await invoke(slug, {}, namespaceContext);
    assert.deepEqual(rollback, { ...result, tier: 'T1a' });
  } finally {
    for (const [key, descriptor] of Object.entries(saved)) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else delete globalThis[key];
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

test('packaged Bitbucket code search keeps its pinned browser request, cursor pair and rollback', async () => {
  const { compileBitbucketCodeSearchCandidate } = await compiler;
  const slug = 'bitbucket.search_code';
  const origin = 'https://bitbucket.org';
  require('../extension/catalog/handlers/bitbucket.js');
  const workspace = '{00000000-0000-0000-0000-000000000001}';
  const url = origin + '/!api/2.0/workspaces/' + encodeURIComponent(workspace) + '/codesearch';
  const tabId = 71;
  const context = { origin, tabId };
  const csrfFixture = 'synthetic-bitbucket-csrf';
  const args = { workspace, search_query: '  fixture & café  ' };
  const catalog = require('../extension/utils/capability-catalog.js');
  const { FsbConsentGate, invoke } = require('../extension/utils/capability-router.js');
  const bundle = require('../extension/catalog/recipe-index.generated.js');
  const names = ['fetch', 'chrome', 'location', 'document', 'FsbRecipeIndex', 'FsbConsentPolicyStore'];
  const saved = Object.fromEntries(names.map(name => [name, globalThis[name]]));
  const requests = [];
  const worlds = [];
  const migration = structuredClone(bundle.migration);
  const firstPage = {
    id: 'fixture-first', pagination: { next_cursor: 'page+2/=', has_more: true },
    repositories: [{ url: '/fixture/repo', host: 'bitbucket.org', ns: 'fixture', name: 'repo', ignored: true }],
    metadata: { total_count: 2 }, matched_files: [{
      path: 'README.md', name: 'README.md', repositoryId: 'fixture-repo',
      matched_chunks: [{ source_code: 'fixture line', line_range: { start: 1, end: 1 },
        matched_line_numbers: [1], matched_ranges: [[1, 0, 7]] }]
    }],
    unprojected: 'fixture-only'
  };
  const secondPage = { id: 'fixture-second', pagination: { has_more: false },
    matched_files: [{ path: 'notes.md', matched_chunks: [] }] };
  let consentMode = 'auto';
  let tabOrigin = origin;
  let responseStatus = 200;
  let responseUrl = url;
  let payload = firstPage;

  try {
    globalThis.FsbRecipeIndex = { ...bundle, migration };
    globalThis.FsbConsentPolicyStore = {
      readPolicies: async () => ({}), getConsentForOrigin: () => ({ mode: consentMode })
    };
    globalThis.document = { cookie: 'csrftoken=' + csrfFixture };
    globalThis.location = { origin };
    globalThis.chrome = {
      tabs: { get: async id => {
        assert.equal(id, tabId);
        return { id, url: tabOrigin + '/fixture' };
      } },
      scripting: { executeScript: async ({ world, target, func, args: scriptArgs }) => {
        assert.equal(target.tabId, tabId);
        worlds.push(world);
        return [{ result: await func(...scriptArgs) }];
      } }
    };
    globalThis.fetch = async (requestUrl, init) => {
      assert.equal(requestUrl, url);
      const { method, headers, credentials, mode, redirect, body } = init;
      requests.push({ method, headers, credentials, mode, redirect, body: JSON.parse(body) });
      const response = new Response(JSON.stringify(payload), { status: responseStatus });
      Object.defineProperty(response, 'url', { value: responseUrl });
      return response;
    };

    catalog.seedHeadHandlers();
    const entry = catalog.resolve(slug, origin);
    const { recipe, legacyHandler } = entry;
    assert.equal(entry.tier, 'T1b');
    assert.equal(entry.postRead, true);
    assert.deepEqual((await compileBitbucketCodeSearchCandidate(slug, legacyHandler.handler)).recipe, recipe);
    const consent = await FsbConsentGate.evaluate({ slug, origin, entry });
    assert.equal(consent.sideEffectClass, 'read');
    assert.equal(consent.method, 'POST');

    const page1 = await invoke(slug, { ...args, request_id: '', next_cursor: '' }, context);
    assert.equal(page1.tier, 'T1b');
    assert.equal(page1.data.total_count, 2);
    assert.equal(page1.data.has_more, true);
    assert.equal(page1.data.matched_files[0].language, null);
    assert.deepEqual(page1.data.matched_files[0].matched_chunks[0], firstPage.matched_files[0].matched_chunks[0]);
    assert.equal(page1.data.repositories[0].ignored, undefined);
    assert.equal(page1.data.unprojected, undefined);
    assert.equal(page1.text, null);
    assert.deepEqual(requests[0], {
      method: 'POST', headers: { Accept: 'application/json', 'Content-Type': 'application/json', 'X-CSRFToken': csrfFixture },
      credentials: 'include', mode: 'same-origin', redirect: 'manual',
      body: { query: { search_term: 'fixture & café' } }
    });

    payload = secondPage;
    const page2Args = { ...args, pagelen: 1, request_id: page1.data.request_id, next_cursor: page1.data.next_cursor };
    const page2 = await invoke(slug, page2Args, context);
    assert.equal(page2.tier, 'T1b');
    assert.equal(page2.data.has_more, false);
    assert.equal(page2.data.next_cursor, '');
    assert.equal(page2.data.total_count, null);
    assert.equal(page2.data.matched_files[0].path, 'notes.md');
    assert.deepEqual(requests[1].body, {
      query: requests[0].body.query, config: { max_results: 1 },
      request_id: 'fixture-first', pagination: { next_cursor: 'page+2/=' }
    });

    responseStatus = 403;
    payload = { ...secondPage, type: 'error', error: { message: 'Fixture denied' } };
    assert.equal((await invoke(slug, page2Args, context)).code, 'RECIPE_FORBIDDEN');
    responseStatus = 200;
    assert.equal((await invoke(slug, page2Args, context)).code, 'RECIPE_DOM_FALLBACK_PENDING');
    payload = { ...secondPage, ignored: csrfFixture };
    const echoed = await invoke(slug, page2Args, context);
    assert.equal(echoed.success, false);
    assert.equal(JSON.stringify(echoed).includes(csrfFixture), false);

    payload = secondPage;
    responseStatus = 302;
    assert.equal((await invoke(slug, page2Args, context)).code, 'RECIPE_LOGGED_OUT');
    responseStatus = 200;
    responseUrl = 'https://other.example/fixture';
    assert.equal((await invoke(slug, page2Args, context)).code, 'RECIPE_LOGGED_OUT');
    responseUrl = url;

    const requestCount = requests.length;
    tabOrigin = 'https://other.example';
    assert.equal((await invoke(slug, args, context)).code, 'RECIPE_ORIGIN_MISMATCH');
    tabOrigin = origin;
    assert.equal((await invoke(slug, { ...args, next_cursor: 'missing-id' }, context)).success, false);
    assert.equal((await invoke(slug, { ...args, workspace: 'demo%2f..' }, context)).success, false);
    consentMode = 'off';
    assert.equal((await invoke(slug, args, context)).code, 'RECIPE_CONSENT_REQUIRED');
    consentMode = 'auto';
    assert.equal(requests.length, requestCount);

    const altered = { ...recipe, request: { ...recipe.request, body: { query: { filters: { namespace: 'other' } } } } };
    assert.equal(catalog.isReviewedPostRead(altered), false);
    assert.equal(interpretRecipe(altered, args, { trustedProvenance: 'bundled', tabOrigin: origin }).success, false);

    migration.cohorts.find(cohort => cohort.id === entry.migrationCohort).enabled = false;
    assert.equal(catalog.resolve('bitbucket.list_workspaces', origin).tier, 'T1b');
    const rollback = await invoke(slug, page2Args, context);
    assert.equal(rollback.tier, 'T1a');
    assert.deepEqual(rollback.data, page2.data);
    const { mode, ...migratedRequest } = requests[1];
    assert.equal(mode, 'same-origin');
    assert.deepEqual(requests.at(-1), { ...migratedRequest, mode: undefined });
    assert.deepEqual(worlds, [...Array(requestCount).fill('ISOLATED'), 'MAIN']);
  } finally {
    for (const [name, value] of Object.entries(saved)) {
      if (value === undefined) delete globalThis[name];
      else globalThis[name] = value;
    }
  }
});

test('Docker Hub uses two bounded GETs and projects results on the selected tab', async () => {
  const { compileReadCandidate } = await compiler;
  const { randomUUID } = require('node:crypto');
  const { executeBoundPageRead } = require('../extension/utils/capability-fetch.js');
  const catalog = require('../extension/utils/capability-catalog.js');
  const { FsbConsentGate, invoke } = require('../extension/utils/capability-router.js');
  const bundle = require('../extension/catalog/recipe-index.generated.js');
  const origin = 'https://hub.docker.com';
  const tabId = 9;
  const ctx = { origin, tabId, url: origin + '/repositories' };
  const sessionProof = randomUUID();
  const saved = Object.fromEntries([
    'FsbRecipeIndex', 'FsbConsentPolicyStore', 'chrome', 'location', 'fetch'
  ].map(key => [key, globalThis[key]]));
  const requests = [];
  let injected = 0;
  let profile = { profile: { username: 'fixture-user', ignored: 'private-profile-field' } };
  let payload;
  let status = 200;
  let failureOnProfile = false;
  let responseUrl;
  let tabUrl = ctx.url;
  globalThis.location = { origin, href: ctx.url };
  globalThis.FsbRecipeIndex = { ...bundle, migration: structuredClone(bundle.migration) };
  require('../extension/catalog/handlers/dockerhub.js');
  catalog.seedHeadHandlers();
  globalThis.chrome = {
    tabs: { get: async id => {
      assert.equal(id, tabId);
      return { id, url: tabUrl };
    } },
    scripting: { executeScript: async ({ args, world, target, func }) => {
      assert.equal(world, 'ISOLATED');
      assert.deepEqual(target, { tabId });
      assert.ok(!JSON.stringify(args).includes(sessionProof));
      injected++;
      const result = await func(...args);
      const serialized = JSON.stringify(result);
      assert.ok(!serialized.includes(sessionProof));
      assert.ok(!serialized.includes('private-profile-field'));
      return [{ result }];
    } }
  };
  globalThis.fetch = async (url, init) => {
    assert.equal(init.method, 'GET');
    assert.equal(init.credentials, 'include');
    assert.equal(init.mode, 'same-origin');
    assert.equal(init.redirect, 'manual');
    assert.ok(init.signal instanceof AbortSignal);
    assert.equal(init.body, undefined);
    assert.equal(init.headers.Accept, 'application/json');
    const parsed = new URL(url);
    assert.equal(parsed.origin, origin);
    const bootstrap = parsed.pathname === '/auth/profile';
    assert.ok(bootstrap ? init.headers.Authorization === undefined : init.headers.Authorization === 'Bearer ' + sessionProof);
    requests.push(parsed.pathname + parsed.search);
    const outcome = (bootstrap === failureOnProfile) ? status : 200;
    const data = bootstrap ? { token: sessionProof, ...profile } : payload;
    const response = new Response(JSON.stringify(data), { status: outcome, headers: { 'Content-Type': 'application/json' } });
    Object.defineProperty(response, 'url', { value: (!bootstrap && responseUrl) || url });
    return response;
  };

  try {
    const commonUser = { id: '42', full_name: 'Fixture user', location: '', company: '', date_joined: '',
      type: '', gravatar_url: '' };
    const repository = { name: 'image', namespace: 'fixture-user', description: '', is_private: false,
      star_count: 0, pull_count: 42, last_updated: '', repository_type: 'image', status_description: '',
      content_types: ['image'] };
    const tag = { name: 'latest', digest: 'sha256:abc', full_size: 0, last_updated: '', tag_status: '',
      content_type: '', media_type: '', images: [{ architecture: 'arm64', os: 'linux', size: 4, status: '' }] };
    const organization = { id: '12', orgname: 'fixture-org', full_name: '', location: '', company: '', date_joined: '' };
    const search = { repo_name: 'fixture-user/image', short_description: '', star_count: 1, pull_count: 0,
      is_official: true, is_automated: false };
    const content = { name: 'image', slug: 'fixture-user/image', type: 'image', source: 'official',
      short_description: '', star_count: 3, categories: ['fixture-category'], updated_at: '' };
    const resource = { namespace: 'fixture-user', repository: 'image' };
    const repoPath = '/v2/namespaces/fixture-user/repositories';
    const tagPath = repoPath + '/image/tags';
    const searchPath = '/v2/search/repositories';
    const catalogPath = '/api/search/v3/catalog/search';
    const searchArgs = { query: 'image & OS / test' };
    const queryPart = '?query=image%20%26%20OS%20%2F%20test';
    const cases = [
      ['get_current_user', {}, '/v2/users/fixture-user', { id: 42, username: 'fixture-user', full_name: commonUser.full_name },
        { user: { ...commonUser, username: 'fixture-user' } }],
      ['get_user_profile', { username: 'fixture-other' }, '/v2/users/fixture-other',
        { uuid: '42', username: 'fixture-other', full_name: commonUser.full_name }, { user: { ...commonUser, username: 'fixture-other' } }],
      ['get_repository', resource, repoPath + '/image', { name: 'image', namespace: 'fixture-user', pull_count: '42',
        content_types: ['image'], categories: [{ slug: 'fixture-category' }], permissions: { read: true } },
      { repository: { ...repository, full_description: '', date_registered: '', hub_user: '', is_automated: false,
        categories: ['fixture-category'], permissions: { admin: false, read: true, write: false } } }],
      ['get_tag', { ...resource, tag: 'latest' }, tagPath + '/latest', { ...tag,
        images: [...tag.images, { architecture: 'unknown' }] }, { tag }],
      ['list_organizations', {}, '/v2/user/orgs?page_size=25', { count: '1', results: [{ id: 12, orgname: 'fixture-org' }] },
        { count: 1, organizations: [organization] }],
      ['list_repositories', {}, repoPath + '?page_size=25', { count: 1, results: [repository] },
        { count: 1, repositories: [repository] }],
      ['list_tags', resource, tagPath + '?page_size=25', { count: 1, results: [tag] }, { count: 1, tags: [tag] }],
      ['search_repositories', searchArgs, searchPath + queryPart + '&page_size=25', { count: 1, results: [search] },
        { count: 1, results: [search] }],
      ['search_catalog', searchArgs, catalogPath + queryPart + '&from=0&size=25',
        { total: 1, results: [{ ...content, categories: [{ name: 'fixture-category' }] }] }, { total: 1, results: [content] }],
      ['list_organizations', { page: 2, page_size: 2 }, '/v2/user/orgs?page=2&page_size=2', { count: 1, results: [] },
        { count: 1, organizations: [] }],
      ['list_repositories', { namespace: 'fixture-team', page: 2, page_size: 2, ordering: '-name' },
        '/v2/namespaces/fixture-team/repositories?page=2&page_size=2&ordering=-name', { count: 1, results: [] },
        { count: 1, repositories: [] }],
      ['list_tags', { ...resource, page: 2, page_size: 2 }, tagPath + '?page=2&page_size=2', { count: 1, results: [] },
        { count: 1, tags: [] }],
      ['search_repositories', { ...searchArgs, page: 2, page_size: 2 }, searchPath + queryPart + '&page=2&page_size=2',
        { count: 1, results: [] }, { count: 1, results: [] }],
      ['search_catalog', { ...searchArgs, from: 25, size: 2, type: 'image', source: 'official' },
        catalogPath + queryPart + '&from=25&size=2&type=image&source=official', { total: 1, results: [] },
        { total: 1, results: [] }]
    ];
    for (const [action, args, path, fixture, expected] of cases) {
      payload = { ...fixture, unreturned: sessionProof };
      const slug = 'dockerhub.' + action;
      const entry = catalog.resolve(slug, origin);
      assert.equal(entry.tier, 'T1b', slug);
      assert.equal(entry.legacyHandler.tier, 'T1a', slug);
      const result = await invoke(slug, args, ctx);
      assert.deepEqual(result, { success: true, tier: 'T1b', data: expected }, slug);
      assert.deepEqual(requests.splice(0), ['/auth/profile', path], slug);
    }

    const slug = 'dockerhub.get_current_user';
    const entry = catalog.resolve(slug, origin);
    const consent = await FsbConsentGate.evaluate({ slug, origin, entry });
    assert.equal(consent.method, 'GET');
    assert.equal(consent.sideEffectClass, 'read');
    assert.equal((await compileReadCandidate(slug, entry.legacyHandler.handler)).reason, 'unsupported-request');

    const request = { origin, namespace: 'dockerhub', action: 'get_current_user', args: {} };
    const interpretation = { trustedProvenance: 'bundled', tabOrigin: origin };
    const unreviewed = { ...entry.recipe, id: 'dockerhub.create_repository',
      pageRead: { ...entry.recipe.pageRead, action: 'create_repository' } };
    assert.equal(interpretRecipe(unreviewed, {}, interpretation).success, false);
    assert.equal(interpretRecipe({ ...entry.recipe, endpoint: '/v2/users/' }, {}, interpretation).success, false);

    tabUrl = 'https://unrelated.example.test/';
    const beforeMismatch = injected;
    assert.equal((await executeBoundPageRead(request, tabId)).code, 'RECIPE_ORIGIN_MISMATCH');
    assert.equal(injected, beforeMismatch);
    tabUrl = ctx.url;
    globalThis.location = { origin: 'https://unrelated.example.test' };
    assert.equal((await executeBoundPageRead(request, tabId)).code, 'RECIPE_ORIGIN_MISMATCH');
    globalThis.location = { origin, href: ctx.url };
    for (const action of ['create_repository', 'delete_repository', '__proto__']) {
      assert.equal((await executeBoundPageRead({ ...request, action }, tabId)).reason, 'dockerhub-unreviewed-read');
    }
    for (const namespace of ['..', 'fixture/other', 'fixture%2Fother']) {
      const malformed = await invoke('dockerhub.get_repository', { ...resource, namespace }, ctx);
      assert.equal(malformed.reason, 'dockerhub-invalid-resource');
    }
    globalThis.FsbConsentPolicyStore = {
      readPolicies: async () => ({}),
      getConsentForOrigin: () => ({ mode: 'off' })
    };
    assert.equal((await invoke(slug, {}, ctx)).code, 'RECIPE_CONSENT_REQUIRED');
    delete globalThis.FsbConsentPolicyStore;
    assert.deepEqual(requests, []);

    profile = { profile: { username: 'fixture-user' }, token: null };
    assert.equal((await invoke(slug, {}, ctx)).reason, 'dockerhub-profile-auth-incomplete');
    assert.deepEqual(requests.splice(0), ['/auth/profile']);
    profile = { profile: { username: sessionProof } };
    assert.equal((await invoke(slug, {}, ctx)).reason, 'dockerhub-api-session-material');
    assert.deepEqual(requests.splice(0), ['/auth/profile']);
    profile = { profile: { username: 'fixture-user' } };
    status = 302;
    failureOnProfile = true;
    assert.equal((await invoke(slug, {}, ctx)).reason, 'dockerhub-profile-http-error');
    assert.deepEqual(requests.splice(0), ['/auth/profile']);
    profile = { username: 'fixture-user' };
    status = 403;
    failureOnProfile = false;
    const denied = await invoke(slug, {}, ctx);
    assert.equal(denied.reason, 'dockerhub-api-http-error');
    assert.equal(denied.data, undefined);
    assert.deepEqual(requests.splice(0), ['/auth/profile', '/v2/users/fixture-user']);
    status = 200;
    responseUrl = origin + '/auth/profile';
    assert.equal((await invoke(slug, {}, ctx)).reason, 'dockerhub-api-http-error');
    responseUrl = undefined;
    payload = { message: 'Fixture error envelope' };
    assert.equal((await invoke(slug, {}, ctx)).reason, 'dockerhub-api-shape-mismatch');
    payload = { username: sessionProof };
    assert.equal((await invoke(slug, {}, ctx)).reason, 'dockerhub-api-session-material');
    payload = { description: 'A'.repeat(4 * 1024 * 1024) };
    assert.equal((await invoke(slug, {}, ctx)).reason, 'dockerhub-api-response-limit');

    requests.length = 0;
    payload = { id: '42', username: 'fixture-user', full_name: commonUser.full_name };
    globalThis.FsbRecipeIndex.migration.cohorts.find(cohort => cohort.id === 'dockerhub-page-reads').enabled = false;
    const rollback = await invoke(slug, {}, ctx);
    assert.deepEqual(rollback, { success: true, tier: 'T1a', data: { user: { ...commonUser, username: 'fixture-user' } } });
    assert.deepEqual(requests, ['/auth/profile', '/v2/users/fixture-user']);
  } finally {
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) delete globalThis[key];
      else globalThis[key] = value;
    }
  }
});
