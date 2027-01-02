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
const calendlyCsrf = 'fixture-calendly-csrf-in-page';
const calendlyBootstrap = '<meta content="' + calendlyCsrf + '" name="csrf-token">';
const dashboardFixtures = {
  calendly: { path: '/app/scheduled_events', bootstrapPath: '/', html: calendlyBootstrap },
  stripe: {
    path: '/acct_FixtureMerchant/test/payments',
    document: { session_api_key: 'fixture-stripe-session', csrf_token: 'fixture-stripe-csrf',
      merchant: { id: 'acct_FixtureMerchant' }, STRIPE_VERSION: '2025-06-30.basil' }
  },
  cloudflare: {
    path: '/0123456789abcdef0123456789abcdef/example.test',
    document: { bootstrap: { atok: 'fixture-cloudflare-atok' } }
  },
  ynab: {
    path: '/01234567-89ab-cdef-0123-456789abcdef/budget',
    html: '<meta content="fixture-ynab-session" name="session-token"><script>YNAB_APP_VERSION = "1.2.3"</script>'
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
  if (dashboard.html) return dashboard.html;
  const attributes = dashboard.scriptId ? ' id="' + dashboard.scriptId + '"' : '';
  return dashboard.html ?? '<script' + attributes + '>' + JSON.stringify(dashboard.document) + '</script>';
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
  const bootstrapPath = http.bootstrapPath || dashboard?.bootstrapPath;
  const bootstrapUrl = bootstrapPath ? origin + bootstrapPath : tabUrl;
  const accountLookup = recipe.sessionContext === 'posthog-account-organization';
  const requests = [];
  const worlds = [];
  const linear = !!recipe.request.linearGraphql;
  const newRelic = recipe.id.startsWith('newrelic.') && !!recipe.responseShape;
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
    url = new URL(url).href;
    const { method, headers, credentials, body, redirect, mode } = init;
    const normalized = Object.fromEntries(Object.entries(headers).map(([name, value]) => [name.toLowerCase(), value]));
    if (normalized['x-airbnb-api-key']) normalized['x-airbnb-api-key'] = '[present]';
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
    Object.defineProperty(response, 'url', { value: http.finalUrl ?? new URL(url).href });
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
      const result = await func(...scriptArgs);
      if (world === 'ISOLATED' && recipe.dashboardRead === 'calendly') {
        assert.doesNotMatch(JSON.stringify(scriptArgs), new RegExp(calendlyCsrf));
        assert.doesNotMatch(JSON.stringify(result), new RegExp(calendlyCsrf + '|<meta'));
      }
      return [{ result }];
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
    } else if (http.legacyRoute) {
      assert.deepEqual(worlds, ['MAIN', 'MAIN']);
      assert.deepEqual(requests[1], requests[0]);
      return { legacy, migrated, request: requests[1] };
    } else {
      const retoolResources = recipe.responseDecoder === 'retool-page' && recipe.endpoint === '/api/resources';
      assert.deepEqual(worlds, [
        retoolResources || requests[0]?.redirect === 'follow' ? 'ISOLATED' : 'MAIN',
        !retoolResources && requests[1]?.redirect !== 'follow' && (http.rollback || http.legacyActive) ? 'MAIN' : 'ISOLATED'
      ], [recipe.id, legacy.code, legacy.reason, migrated.code, migrated.reason].filter(Boolean).join(' '));
    }
    // The v3 transport additionally pins the origin. The data sent to the
    // vendor and the existing cookie policy must otherwise match exactly.
    assert.equal(requests.length, 2, recipe.id + ' sends both requests');
    const [previous, current] = requests;
    const targetOrigin = recipe.request.publicAppView ? 'https://public.api.bsky.app'
      : linear ? linearApi : recipe.request.lucidHost ? 'https://' + recipe.request.lucidHost : recipe.request.storageRead === 'hack2hire' ? 'https://api.hack2hire.com' : origin;
    const mode = (http.rollback || http.legacyActive) ? previous.mode : targetOrigin === origin ? 'same-origin' : 'cors';
    assert.equal(current.mode, mode);
    assert.equal(current.credentials, recipe.authStrategy === 'none' ? 'omit' : 'include');
    assert.equal(new URL(current.url).origin, targetOrigin);
    const coinbase = recipe.responseDecoder === 'coinbase-graphql';
    if (coinbase || newRelic || recipe.request.graphql?.singleElementBatch || recipe.sessionContext === 'amplitude-organization') {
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
    if (recipe.responseDecoder === 'airtable-json') {
      const currentRequestId = new URL(current.url).searchParams.get('requestId');
      const requestId = /^req[a-z0-9]{0,8}$/;
      assert.match(oldUrl.searchParams.get('requestId'), requestId);
      assert.match(currentRequestId, requestId);
      oldUrl.search = oldUrl.search.replace(/requestId=req[a-z0-9]*$/, 'requestId=' + currentRequestId);
    }
    if (recipe.request.publicAppView) assert.equal(oldUrl.origin, 'https://api.bsky.app');
    if (recipe.sessionContext === 'posthog-project') oldUrl.pathname = oldUrl.pathname.replace(/^\/api\/environments\//, '/api/projects/');
    if (accountLookup) oldUrl.pathname = '/api/organizations/' + posthogOrganization + '/';
    const expectedUrl = recipe.responseDecoder === 'reddit-json'
      ? previous.url : targetOrigin + oldUrl.pathname + oldUrl.search;
    assert.deepEqual(current, {
      ...previous, url: expectedUrl, mode,
      body: linear || coinbase || (recipe.request.graphql && recipe.responseShape) || recipe.request.orchestra ? current.body : previous.body
    });

    const verdict = classifyRecipeBroken(migrated, recipe);
    if (http.rejectPartialGraphqlData) {
      assert.equal(legacy.success, true);
      assert.equal(migrated.code, 'RECIPE_RESPONSE_SHAPE_INVALID');
      assert.equal(migrated.data, undefined);
      assert.equal(migrated.text, undefined);
      return { legacy, migrated, request: current };
    }
    assert.equal(migrated.success === true && !verdict.code, legacy.success, recipe.id + ' response parity for ' + JSON.stringify(payload)
      + ' (' + (legacy.reason || legacy.code || 'legacy success') + ', ' + (verdict.code || 'recipe success') + ')');
    if (legacy.success) {
      if (Object.hasOwn(legacy, 'finalUrl')) assert.equal(migrated.finalUrl, http.finalUrl ?? expectedUrl);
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

test('packed Airtable reads keep scope headers, projections and legacy rollback', async () => {
  await compiler;
  const catalog = require('../extension/utils/capability-catalog.js');
  const { FsbConsentGate, invoke } = require('../extension/utils/capability-router.js');
  const bundle = require('../extension/catalog/recipe-index.generated.js');
  const handlers = require('../extension/catalog/handlers/airtable.js');
  const previous = globalThis.FsbRecipeIndex;
  const previousChrome = globalThis.chrome;
  const origin = 'https://airtable.com';
  const base_id = 'appFixture';
  const table_id = 'tblFixture';
  const record_id = 'recFixture';
  const field_id = 'fldFixture';
  const cellValues = { [field_id]: 'Fixture' };
  const schema = {
    tableSchemas: [{ id: table_id, name: 'Fixture table', columns: [{
      id: field_id, name: 'Choice', type: 'select', typeOptions: { choices: { selFixture: { name: 'Blue' } } }
    }] }]
  };
  const records = { tableDatas: [
    { tableId: table_id, rows: [{ id: record_id, cellValuesByColumnId: cellValues }, { id: 'recOther' }] },
    { tableId: 'tblOther', rows: [{ id: 'recUnreturned' }] }
  ] };
  const record = { id: record_id, created_time: '', cell_values_by_field_id: cellValues };
  const activity = {
    orderedActivityAndCommentIds: ['actFixture', 'comFixture'],
    rowActivityInfoById: { actFixture: { groupType: 'cellUpdate', originatingUserId: 'usrFixture', diffRowHtml: '<p>Edited</p>' } },
    rowActivityOrCommentUserObjById: { usrFixture: { name: 'Fixture user', email: 'unreturned@example.test' } },
    commentsById: { comFixture: { userId: 'usrFixture', text: 'Comment' } }
  };
  const cases = [
    ['get_base_schema', { base_id }, schema, { tables: [{
      id: table_id, name: 'Fixture table', fields: [{ id: field_id, name: 'Choice', type: 'select', description: '' }], views: []
    }] }],
    ['get_field_choices', { base_id, table_id, field_id }, schema, { choices: [{ id: '', name: 'Blue', color: '' }] }],
    ['get_record', { base_id, table_id, record_id }, records, { record }],
    ['list_records', { base_id, table_id }, records, { records: [record, { id: 'recOther', created_time: '', cell_values_by_field_id: {} }] }],
    ['get_record_activity', { base_id, table_id, record_id }, activity, {
      activities: [{ id: 'actFixture', type: 'cellUpdate', user_id: 'usrFixture', user_name: 'Fixture user', timestamp: '', description: 'Edited' }],
      comments: [{ id: 'comFixture', author_name: 'Fixture user', text: 'Comment', created_time: '' }]
    }]
  ];
  try {
    const migration = structuredClone(bundle.migration);
    globalThis.FsbRecipeIndex = { ...bundle, migration };
    catalog.seedHeadHandlers();
    const http = { invoke, tabPath: '/' + base_id + '/' + table_id };
    for (const [action, args, payload, expected] of cases) {
      const slug = 'airtable.' + action;
      const entry = catalog.resolve(slug, origin);
      assert.equal(entry.tier, 'T1b');
      const consent = await FsbConsentGate.evaluate({ slug, origin, entry });
      assert.equal(consent.sideEffectClass, 'read');
      assert.equal(consent.method, 'GET');
      const { request, migrated } = await replayPair(entry.recipe, entry.legacyHandler.handler, args, { data: payload }, origin, http);
      assert.equal(migrated.tier, 'T1b');
      assert.deepEqual(migrated.data, expected);
      assert.equal(request.method, 'GET');
      assert.equal(request.redirect, 'manual');
      assert.equal(request.credentials, 'include');
      assert.equal(request.body, undefined);
      assert.deepEqual(request.headers, {
        accept: 'application/json', 'x-airtable-inter-service-client': 'webClient',
        'x-requested-with': 'XMLHttpRequest', 'x-airtable-application-id': base_id,
        'x-time-zone': Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
      });
      const url = new URL(request.url);
      const activityRead = action === 'get_record_activity';
      assert.equal(url.pathname, activityRead
        ? '/v0.3/row/' + record_id + '/readRowActivitiesAndComments' : '/v0.3/application/' + base_id + '/read');
      assert.deepEqual([...url.searchParams.keys()], ['stringifiedObjectParams', 'requestId']);
      const tableData = action === 'get_record' || action === 'list_records';
      assert.deepEqual(JSON.parse(url.searchParams.get('stringifiedObjectParams')), activityRead ? { tableId: table_id } : {
        includeDataForTableIds: tableData ? [table_id] : [], shouldIncludeSchemaChecksum: false,
        mayOnlyIncludeRowAndCellDataForIncludedViews: !tableData, allowMsgpackOfResult: false
      });
      assert.equal((await replayPair(entry.recipe, handlers[slug], args, { error: { type: 'INVALID_PERMISSIONS' } },
        origin, { ...http, status: 403 })).migrated.code, 'RECIPE_FORBIDDEN');
      assert.equal((await replayPair(entry.recipe, handlers[slug], args, { data: { error: 'Fixture denied' } },
        origin, http)).migrated.success, false);
    }
    const { recipe, legacyHandler } = catalog.resolve('airtable.list_records', origin);
    const { migrated } = await replayPair(recipe, legacyHandler.handler, { base_id, table_id }, {}, origin, http);
    assert.deepEqual(migrated.data, { records: [] });

    const opts = { trustedProvenance: 'bundled', tabOrigin: origin };
    assert.equal(interpretRecipe(recipe, { base_id, table_id }, { ...opts, tabOrigin: 'https://airtable.com.example.test' }).code,
      'RECIPE_ORIGIN_MISMATCH');
    for (const invalidBase of ['..', 'appOther/appFixture', 'appOther%2FappFixture', 'appFixture\r\nX-Loc: somewhere']) {
      assert.equal(interpretRecipe(recipe, { base_id: invalidBase, table_id }, opts).success, false);
    }
    const activityRecipe = catalog.resolve('airtable.get_record_activity', origin).recipe;
    assert.equal(interpretRecipe(activityRecipe, { base_id, table_id, record_id: '../recFixture' }, opts).success, false);
    const forged = { ...recipe, request: { header: { Accept: 'application/json', 'x-airtable-application-id': 'appOther' } } };
    assert.equal(interpretRecipe(forged, { base_id, table_id }, opts).success, false);
    const bound = interpretRecipe(recipe, { base_id, table_id }, opts);
    globalThis.chrome = {
      tabs: { get: async () => ({ url: 'https://other.example.test/' }) },
      scripting: { executeScript: async () => assert.fail('A changed tab must not receive the request') }
    };
    assert.equal((await executeBoundSpec(bound.spec, 7)).code, 'RECIPE_ORIGIN_MISMATCH');

    migration.cohorts.find(cohort => cohort.id === 'airtable-reads').enabled = false;
    for (const [action] of cases) {
      const slug = 'airtable.' + action;
      const entry = catalog.resolve(slug, origin);
      assert.equal(entry.tier, 'T1a');
      assert.equal(entry.handler, handlers[slug]);
    }
    assert.equal(catalog.resolve('airtable.list_workspaces', origin).tier, 'T1a');
  } finally {
    if (previous === undefined) delete globalThis.FsbRecipeIndex;
    else globalThis.FsbRecipeIndex = previous;
    if (previousChrome === undefined) delete globalThis.chrome;
    else globalThis.chrome = previousChrome;
  }
});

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
  const twoRequests = (origin, firstPath, next) => ({
    tier: 'T1a', origin, sideEffectClass: 'read', params: { type: 'object', properties: {}, additionalProperties: false },
    async handle(_args, ctx) {
      const send = (path, headers) => ctx.executeBoundSpec({ url: origin + path, method: 'GET', headers, body: null, query: {},
        authStrategy: 'same-origin-cookie', origin, extract: '@' }, ctx.tabId);
      return send(...next((await send(firstPath, {})).data));
    }
  });
  for (const [slug, handler] of [
    ['fixture.get_current_user', twoRequests('https://chatgpt.com', '/api/auth/session',
      session => ['/backend-api/me', { Authorization: 'Bearer ' + session.accessToken }])],
    ['fixture.list_projects', twoRequests('https://claude.ai', '/api/organizations',
      organizations => ['/api/organizations/' + organizations[0].uuid + '/projects', {}])]
  ]) {
    const result = await compileReadCandidate(slug, handler);
    assert.equal(result.reason, 'requires-one-request', slug);
  }
});

test('Wikipedia article sections preserve the escaped request and the full response', async () => {
  await compiler;
  const { migrated, request } = await replayPair(wikipedia, wikipediaHandler, wikiArgs, wikiResponse);
  assert.equal(new URL(request.url).searchParams.get('page'), wikiArgs.title);
  assert.deepEqual(migrated.data, wikiResponse);
});

test('Jira priorities preserve the tenant-bound array read and legacy rollback', async () => {
  await compiler;
  const catalog = require('../extension/utils/capability-catalog.js');
  const { invoke } = require('../extension/utils/capability-router.js');
  const saved = {
    FsbRecipeIndex: globalThis.FsbRecipeIndex,
    FsbConsentPolicyStore: globalThis.FsbConsentPolicyStore,
    chrome: globalThis.chrome
  };
  try {
    catalog.seedHeadHandlers();
    const bundle = require('../extension/catalog/recipe-index.generated.js');
    globalThis.FsbRecipeIndex = bundle;
    const slug = 'jira.list_priorities';
    const entry = catalog.resolve(slug, jiraOrigin);
    assert.equal(entry.tier, 'T1b');
    const priorities = [{ id: '1', name: 'High', description: 'Fixture description' }];
    const { migrated, request } = await replayPair(entry.recipe, entry.legacyHandler.handler, {}, priorities, jiraOrigin, { invoke });
    assert.equal(migrated.tier, 'T1b');
    assert.deepEqual(migrated.data, priorities);
    assert.equal(request.url, jiraOrigin + '/rest/api/3/priority');
    assert.equal(request.redirect, 'manual');
    assert.equal(migrated.nextCursor, undefined);

    for (const [status, code] of [[401, 'RECIPE_LOGGED_OUT'], [403, 'RECIPE_FORBIDDEN']]) {
      const { migrated: denied } = await replayPair(entry.recipe, entry.legacyHandler.handler, {},
        { errorMessages: ['Fixture access denied'] }, jiraOrigin, { invoke, status });
      assert.equal(denied.code, code);
      assert.equal(denied.data, undefined);
    }

    const options = { trustedProvenance: 'bundled', tabOrigin: jiraOrigin };
    assert.equal(interpretRecipe(entry.recipe, { start_at: 10 }, options).success, false);
    assert.equal(interpretRecipe(entry.recipe, {}, { ...options, tabOrigin: 'https://fixture.example' }).success, false);
    const bound = interpretRecipe(entry.recipe, {}, options);
    let tabLookups = 0;
    globalThis.chrome = {
      tabs: { get: async () => {
        tabLookups++;
        return { url: 'https://other-team.atlassian.net/current-tab' };
      } },
      scripting: { executeScript: async () => assert.fail('Selected tab is outside the approved scope') }
    };
    assert.equal((await executeBoundSpec(bound.spec, 7)).code, 'RECIPE_ORIGIN_MISMATCH');

    globalThis.FsbConsentPolicyStore = {
      readPolicies: async () => ({}),
      getConsentForOrigin: (_, origin) => {
        assert.equal(origin, jiraOrigin);
        return { mode: 'off' };
      }
    };
    assert.equal((await invoke(slug, {}, { origin: jiraOrigin, tabId: 7 })).code, 'RECIPE_CONSENT_REQUIRED');
    assert.equal(tabLookups, 1);

    const migration = structuredClone(bundle.migration);
    migration.cohorts.find(cohort => cohort.id === 'jira-reads').enabled = false;
    globalThis.FsbRecipeIndex = { ...bundle, migration };
    const rolledBack = catalog.resolve(slug, jiraOrigin);
    assert.equal(rolledBack.tier, 'T1a');
    assert.equal(rolledBack.handler, entry.legacyHandler.handler);
  } finally {
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) delete globalThis[key];
      else globalThis[key] = value;
    }
  }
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

test('Wikipedia REST recipes bind dates and titles, preserve raw JSON, and retain legacy rollback', async () => {
  const origin = 'https://en.wikipedia.org';
  const opts = { trustedProvenance: 'bundled', tabOrigin: origin };
  const handlers = require('../catalog/handlers/wikipedia.js');
  const featured = require('../catalog/recipes/cohorts/wikipedia.get_featured_content.json');
  const summary = require('../catalog/recipes/cohorts/wikipedia.get_page_summary.json');
  const featuredPayload = { tfa: { title: 'Fixture article' }, mostread: { articles: [] }, onthisday: [] };
  const summaryPayload = { title: 'Fixture article', pageid: 42, extract: 'Fixture extract', content_urls: {} };
  const catalog = require('../extension/utils/capability-catalog.js');
  const { FsbConsentGate, invoke } = require('../extension/utils/capability-router.js');
  catalog.seedHeadHandlers();
  const previousIndex = globalThis.FsbRecipeIndex;
  const previousChrome = globalThis.chrome;

  try {
    const index = require('../extension/catalog/recipe-index.generated.js');
    globalThis.FsbRecipeIndex = index;
    const cases = [
      [featured, { date: '2024/02/29' }, featuredPayload, '/api/rest_v1/feed/featured/2024/02/29'],
      [summary, { title: 'José / A_B & 100%' }, summaryPayload, '/api/rest_v1/page/summary/Jos%C3%A9_%2F_A_B_%26_100%25'],
      [summary, { title: 'Albert Einstein' }, summaryPayload, '/api/rest_v1/page/summary/Albert_Einstein'],
      [summary, { title: 'Albert_Einstein' }, summaryPayload, '/api/rest_v1/page/summary/Albert_Einstein']
    ];
    for (const [recipe, args, payload, path] of cases) {
      const entry = catalog.resolve(recipe.id, origin);
      assert.equal(entry.tier, 'T1b');
      assert.equal(entry.legacyHandler.tier, 'T1a');
      const consent = await FsbConsentGate.evaluate({ slug: recipe.id, origin, entry });
      assert.equal(consent.method, 'GET');
      assert.equal(consent.sideEffectClass, 'read');
      const { migrated, request } = await replayPair(entry.recipe, entry.legacyHandler.handler, args, payload, origin, { invoke });
      assert.equal(migrated.tier, 'T1b');
      assert.deepEqual(migrated.data, payload);
      assert.equal(request.url, origin + path);
      assert.equal(interpretRecipe(recipe, args, { ...opts, tabOrigin: 'https://de.wikipedia.org' }).success, false);
      assert.equal(interpretRecipe({ ...recipe, endpoint: '/w/api.php' }, args, opts).success, false);
      assert.equal(interpretRecipe({ ...recipe, request: { ...recipe.request, query: { action: 'query' } } }, args, opts).success, false);
    }

    const datePath = () => '/api/rest_v1/feed/featured/' + new Date().toISOString().slice(0, 10).replace(/-/g, '/');
    for (const args of [{}, { date: '' }]) {
      const before = datePath();
      const { migrated, request } = await replayPair(featured, handlers[featured.id], args, featuredPayload, origin, { invoke });
      assert.equal(migrated.tier, 'T1b');
      assert.ok([before, datePath()].includes(new URL(request.url).pathname));
    }

    for (const [recipe, field, invalid] of [
      [featured, 'date', ['2026-01-02', '2026/1/02', '2026/01/02\n', '../../w/api.php', '%2e%2e/%2f', '2026/01/02/extra']],
      [summary, 'title', ['', '.', '..', '../other', 'a/../b', 'a\\..\\b', '%2f', '%252e', '\ud800']]
    ]) {
      for (const value of invalid) {
        const args = { [field]: value };
        assert.equal(interpretRecipe(recipe, args, opts).code, 'RECIPE_SCHEMA_INVALID');
        const legacy = await handlers[recipe.id].handle(args, {
          tabId: 7,
          executeBoundSpec: () => assert.fail('invalid input must not issue a legacy request')
        });
        assert.equal(legacy.code, 'RECIPE_SCHEMA_INVALID');
      }
    }

    const oversized = interpretRecipe(summary, { title: 'é'.repeat(3000) }, opts);
    assert.equal(oversized.reason, 'request-url-size');

    for (const [recipe, args, payload] of cases.slice(0, 2)) {
      for (const error of [{ error: { code: 'fixture' } }, { errors: [] }, { message: 'Denied' }]) {
        const result = await replayPair(recipe, handlers[recipe.id], args, { ...payload, ...error }, origin);
        assert.equal(result.migrated.success, false);
        assert.equal(result.migrated.data, undefined);
      }
      for (const [status, code] of [[403, 'RECIPE_FORBIDDEN'], [404, 'RECIPE_HTTP_NOT_FOUND']]) {
        const { migrated } = await replayPair(recipe, handlers[recipe.id], args, { error: 'Unavailable' }, origin, { invoke, status });
        assert.equal(migrated.success, false);
        assert.equal(migrated.status, status);
        assert.equal(migrated.code, code);
        assert.equal(migrated.data, undefined);
      }
    }

    globalThis.chrome = {
      tabs: { get: async id => {
        assert.equal(id, 7);
        return { id, url: 'https://de.wikipedia.org/wiki/Fixture' };
      } },
      scripting: { executeScript: () => assert.fail('a mismatched tab must not be injected') }
    };
    for (const [recipe, args] of cases.slice(0, 2)) {
      const rejected = await invoke(recipe.id, args, { origin, tabId: 7 });
      assert.equal(rejected.code, 'RECIPE_ORIGIN_MISMATCH');
    }

    globalThis.FsbRecipeIndex = { ...index, migration: {
      ...index.migration,
      cohorts: index.migration.cohorts.map(cohort =>
        cohort.id === 'wikipedia-reads' ? { ...cohort, enabled: false } : cohort)
    } };
    for (const [recipe, args, payload] of cases.slice(0, 2)) {
      const legacy = catalog.resolve(recipe.id, origin);
      assert.equal(legacy.tier, 'T1a');
      const { migrated } = await replayPair(recipe, legacy.handler, args, payload, origin, { invoke, legacyRoute: true });
      assert.equal(migrated.tier, 'T1a');
      assert.deepEqual(migrated.data, payload);
    }
  } finally {
    if (previousIndex === undefined) delete globalThis.FsbRecipeIndex;
    else globalThis.FsbRecipeIndex = previousIndex;
    if (previousChrome === undefined) delete globalThis.chrome;
    else globalThis.chrome = previousChrome;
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
  } finally {
    if (previous === undefined) delete globalThis.FsbRecipeIndex;
    else globalThis.FsbRecipeIndex = previous;
  }
});

test('Retool resource list and lookup share the tenant metadata projection and rollback', async () => {
  await compiler;
  const catalog = require('../extension/utils/capability-catalog.js');
  const { invoke } = require('../extension/utils/capability-router.js');
  const handlers = require('../extension/catalog/handlers/retool.js');
  const bundle = require('../extension/catalog/recipe-index.generated.js');
  const previous = globalThis.FsbRecipeIndex;
  const migration = structuredClone(bundle.migration);
  const cohort = migration.cohorts.find(row => row.id === 'retool-reads');
  const tenant = 'https://fixture-team.retool.com';
  const metadata = { id: '72', uuid: 'resource-72', displayName: 'Fixture database', name: 'fixture',
    accessLevel: 'use', type: 'postgresql', protected: true, editorType: 'sql',
    production: { createdAt: '2025-04-12T10:26:00Z' } };
  const payload = { resources: [{ id: 11, name: 'First resource' }, {
    ...metadata, production: { ...metadata.production, password: 'fixture-private-resource' },
    options: { password: 'fixture-private-resource' },
    environments: { production: { host: 'fixture-private-host', options: { token: 'fixture-private-token' } } },
    extra: 'fixture-private-field'
  }], secret: 'fixture-private-envelope' };
  const cases = [
    ['retool.get_resource', { resource_id: 72 }, { resource: metadata }],
    ['retool.get_resource', { resource_id: 0 }, { resource: null }],
    ['retool.list_resources', {}, { resources: [payload.resources[0], metadata] }]
  ];
  try {
    globalThis.FsbRecipeIndex = { ...bundle, migration };
    catalog.seedHeadHandlers();
    for (const enabled of [true, false]) {
      cohort.enabled = enabled;
      for (const [slug, args, expected] of cases) {
        const recipe = bundle.recipes.find(row => row.id === slug);
        const out = await replayPair(recipe, handlers[slug], args, payload, tenant, { invoke, rollback: !enabled });
        assert.equal(out.migrated.tier, enabled ? 'T1b' : 'T1a');
        assert.deepEqual(out.migrated.data, expected);
        assert.equal(out.request.url, tenant + '/api/resources');
        assert.equal(out.request.mode, 'same-origin');
        assert.equal(out.request.redirect, 'manual');
        assert.equal(out.request.method, 'GET');
        assert.equal(out.request.headers['x-xsrf-token'], 'fixture-csrf');
        for (const result of [out.legacy, out.migrated]) {
          assert.equal(result.text, undefined);
          assert.doesNotMatch(JSON.stringify(result), /fixture-private|fixture-csrf/);
        }
      }
    }
    cohort.enabled = true;
    const slug = 'retool.list_resources';
    const recipe = bundle.recipes.find(row => row.id === slug);
    const empty = await replayPair(recipe, handlers[slug], {}, { resources: [] }, tenant, { invoke });
    assert.deepEqual(empty.migrated.data, { resources: [] });
    for (const reply of [
      { payload: { ...payload, error: 'denied' }, http: { status: 403 } },
      { payload: { ...payload, success: false } },
      { payload: { resources: [{ id: null }] } },
      { payload: null, http: { body: '<html>Sign in</html>', headers: { 'Content-Type': 'text/html' } } },
      { payload, http: { finalUrl: tenant + '/login' } }
    ]) {
      const denied = await replayPair(recipe, handlers[slug], {}, reply.payload, tenant, { invoke, ...reply.http });
      assert.equal(denied.migrated.success, false);
      assert.equal(denied.migrated.data, undefined);
    }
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
    const resources = require('../catalog/recipes/cohorts/retool.list_resources.json');
    const resourceBound = interpretRecipe(resources, {}, options);
    assert.equal(resourceBound.success, true);
    assert.equal((await executeBoundSpec({ ...resourceBound.spec, url: bound.spec.url }, 7)).failureKind, 'origin');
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

test('CircleCI job recipes use the project slug and job number through the packaged router', async () => {
  const { cohortCases } = await cohortGuide;
  require('../catalog/handlers/circleci.js');
  const catalog = require('../extension/utils/capability-catalog.js');
  const { invoke } = require('../extension/utils/capability-router.js');
  catalog.seedHeadHandlers();
  const origin = 'https://app.circleci.com';
  const paths = {
    'circleci.get_job': '/job/42',
    'circleci.get_job_artifacts': '/42/artifacts',
    'circleci.get_job_tests': '/42/tests'
  };
  const args = { project_slug: 'circleci/fixture-org/fixture-project', job_number: 42 };
  const bundle = require('../extension/catalog/recipe-index.generated.js');
  const previous = globalThis.FsbRecipeIndex;
  const previousChrome = globalThis.chrome;
  try {
    const migration = structuredClone(bundle.migration);
    globalThis.FsbRecipeIndex = { ...bundle, migration };
    for (const { slug, payloads } of cohortCases().filter(({ slug }) => Object.hasOwn(paths, slug))) {
      const { recipe, legacyHandler, tier } = catalog.resolve(slug, origin);
      assert.equal(tier, 'T1b', slug);
      assert.equal(legacyHandler.tier, 'T1a', slug);
      const replay = (payload, http) => replayPair(recipe, legacyHandler.handler, args, payload, origin, { invoke, ...http });
      const url = origin + '/api/v2/project/' + args.project_slug + paths[slug];
      for (const payload of payloads) {
        const { request, migrated } = await replay(payload);
        assert.equal(request.url, url, slug);
        assert.equal(request.method, 'GET', slug);
        assert.deepEqual(migrated.data, payload, slug);
      }
      const malformed = await replay({ number: 42 });
      assert.equal(malformed.migrated.code, 'RECIPE_RESPONSE_SHAPE_INVALID', slug);
      const forbidden = await replay({ message: 'Fixture permission denied' }, { status: 403 });
      assert.equal(forbidden.migrated.code, 'RECIPE_FORBIDDEN', slug);
      assert.equal(forbidden.migrated.data, undefined, slug);
      const options = { trustedProvenance: 'bundled', tabOrigin: origin };
      assert.equal(interpretRecipe(recipe, { ...args, project_slug: 'gh/../me' }, options).success, false);
      const { spec } = interpretRecipe(recipe, args, options);
      globalThis.chrome = {
        tabs: { get: async id => ({ id, url: 'https://circleci.com/' }) },
        scripting: { executeScript: async () => assert.fail('disallowed read reached the selected tab') }
      };
      assert.equal((await executeBoundSpec(spec, 7)).code, 'RECIPE_ORIGIN_MISMATCH');
      globalThis.chrome = previousChrome;
    }
    const slug = 'circleci.get_job';
    const { recipe, legacyHandler } = catalog.resolve(slug, origin);
    migration.cohorts.find(({ id }) => id === 'circleci-reads').enabled = false;
    const job = { number: 42, project: { slug: args.project_slug } };
    const { migrated } = await replayPair(recipe, legacyHandler.handler, args, job, origin, { invoke, rollback: true });
    assert.equal(migrated.tier, 'T1a');
    assert.deepEqual(migrated.data, job);
  } finally {
    if (previous === undefined) delete globalThis.FsbRecipeIndex;
    else globalThis.FsbRecipeIndex = previous;
    if (previousChrome === undefined) delete globalThis.chrome;
    else globalThis.chrome = previousChrome;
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

async function replayMediumViewer(slug, args, scenario = {}) {
  const { invoke } = require('../extension/utils/capability-router.js');
  const saved = { chrome: globalThis.chrome, fetch: globalThis.fetch, location: globalThis.location };
  const origin = 'https://medium.com';
  const tabId = 7;
  const tabUrl = origin + '/me/list';
  const calls = [];
  globalThis.location = new URL(tabUrl);
  globalThis.chrome = {
    tabs: { get: async id => ({ id, url: calls.length && scenario.navigate ? scenario.navigate : tabUrl }) },
    scripting: { executeScript: async ({ target, func, args: scriptArgs }) => {
      assert.equal(target.tabId, tabId);
      return [{ result: await func(...structuredClone(scriptArgs)) }];
    } }
  };
  globalThis.fetch = async (url, init) => {
    const body = JSON.parse(init.body);
    calls.push({ url, init, body });
    const lookup = body[0].operationName === 'ViewerIdQuery';
    const payload = lookup ? scenario.lookup ?? [{ data: { viewer: { id: 'fixture-viewer' } } }] : scenario.reply;
    const response = new Response(JSON.stringify(payload), {
      status: (lookup ? scenario.lookupStatus : scenario.replyStatus) ?? 200,
      headers: { 'Content-Type': 'application/json' }
    });
    Object.defineProperty(response, 'url', { value: url });
    return response;
  };
  try {
    const result = await invoke(slug, args, { origin, tabId, url: tabUrl });
    return { result, calls };
  } finally {
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) delete globalThis[key];
      else globalThis[key] = value;
    }
  }
}

test('Medium viewer recipes preserve data and verify the account on each scoped reply', async () => {
  await compiler;
  const catalog = require('../extension/utils/capability-catalog.js');
  const { FsbConsentGate } = require('../extension/utils/capability-router.js');
  const bundle = require('../extension/catalog/recipe-index.generated.js');
  require('../extension/catalog/handlers/medium.js');
  const previous = globalThis.FsbRecipeIndex;
  const migration = structuredClone(bundle.migration);
  const cohort = migration.cohorts.find(row => row.id === 'medium-reads');
  const origin = 'https://medium.com';
  const viewer = { id: 'fixture-viewer' };
  const post = { id: 'fixture-saved-post', title: 'Saved post' };
  const responseUser = key => ({ id: viewer.id, [key]: {
    users: [{ id: 'fixture-person', name: 'Person' }], pagingInfo: { next: { limit: 20, page: 2 } }
  } });
  const cases = [
    ['medium.get_reading_list', {}, 'ReadingListQuery', { viewerId: viewer.id, limit: 20 },
      { getPredefinedCatalog: { id: 'fixture-catalog', itemsConnection: {
        items: [{ catalogItemId: 'fixture-item', entity: post }], paging: { count: 1 }
      } } }],
    ['medium.list_followers', { limit: 50 }, 'FollowersQuery', { userId: viewer.id, paging: { limit: 50 } },
      { user: responseUser('followersUserConnection') }],
    ['medium.list_following', { limit: 1 }, 'FollowingQuery', { userId: viewer.id, paging: { limit: 1 } },
      { user: responseUser('followingUserConnection') }]
  ];
  try {
    globalThis.FsbRecipeIndex = { ...bundle, migration };
    catalog.seedHeadHandlers();
    for (const enabled of [true, false]) {
      cohort.enabled = enabled;
      for (const [slug, args, operation, variables, data] of cases) {
        const entry = catalog.resolve(slug, origin);
        const tier = enabled ? 'T1b' : 'T1a';
        assert.equal(entry.tier, tier, slug);
        if (enabled) {
          assert.equal(entry.postRead, true);
          const consent = await FsbConsentGate.evaluate({ slug, origin, entry });
          assert.equal(consent.method, 'POST');
          assert.equal(consent.sideEffectClass, 'read');
        }
        const { result, calls } = await replayMediumViewer(slug, args, { reply: [{ data: { ...data, viewer } }] });
        assert.equal(result.tier, tier, JSON.stringify(result));
        assert.deepEqual(result.data, data, slug);
        assert.equal(calls.length, 2);
        assert.deepEqual(calls[0].body, [{
          operationName: 'ViewerIdQuery', query: 'query ViewerIdQuery { viewer { id } }', variables: {}
        }]);
        assert.equal(calls[1].body.length, 1);
        assert.equal(calls[1].body[0].operationName, operation);
        assert.match(calls[1].body[0].query, / viewer \{ id \} \}$/);
        assert.deepEqual(calls[1].body[0].variables, variables);
        for (const { url, init, body } of calls) {
          assert.equal(url, origin + '/_/graphql');
          assert.equal(init.method, 'POST');
          assert.equal(init.credentials, 'include');
          assert.equal(init.redirect, 'manual');
          assert.deepEqual(Object.fromEntries(Object.entries(init.headers).map(([key, value]) => [key.toLowerCase(), value])), {
            accept: 'application/json', 'content-type': 'application/json', 'graphql-operation': body[0].operationName
          });
        }
      }
    }
  } finally {
    if (previous === undefined) delete globalThis.FsbRecipeIndex;
    else globalThis.FsbRecipeIndex = previous;
  }
});

test('Medium viewer recipes reject stale viewers, invalid lookups, and altered scope', async () => {
  await compiler;
  const catalog = require('../extension/utils/capability-catalog.js');
  const bundle = require('../extension/catalog/recipe-index.generated.js');
  require('../extension/catalog/handlers/medium.js');
  const previous = globalThis.FsbRecipeIndex;
  const migration = structuredClone(bundle.migration);
  const cohort = migration.cohorts.find(row => row.id === 'medium-reads');
  const origin = 'https://medium.com';
  const slug = 'medium.get_reading_list';
  const viewer = { id: 'fixture-viewer' };
  const valid = { data: { viewer, getPredefinedCatalog: null } };
  try {
    globalThis.FsbRecipeIndex = { ...bundle, migration };
    catalog.seedHeadHandlers();
    const recipe = catalog.resolve(slug, origin).recipe;
    const options = { trustedProvenance: 'bundled', tabOrigin: origin };
    assert.deepEqual(interpretRecipe(recipe, {}, options), { success: true, sessionLookup: 'medium-viewer' });
    for (const args of [{ viewerId: 'other' }, { limit: 0 }, { limit: 51 }]) {
      assert.equal(interpretRecipe(recipe, args, options).success, false);
    }
    const altered = structuredClone(recipe);
    altered.request.graphql.variables.viewerId = 'other';
    assert.equal(catalog.isReviewedPostRead(altered), false);
    assert.equal(interpretRecipe(altered, {}, options).success, false);
    assert.equal(interpretRecipe(recipe, {}, { ...options, tabOrigin: 'https://example.invalid' }).success, false);

    for (const enabled of [true, false]) {
      cohort.enabled = enabled;
      for (const reply of [
        [{ data: { viewer: { id: 'other-account' }, getPredefinedCatalog: null } }],
        [{ data: { getPredefinedCatalog: null } }],
        [{ ...valid, errors: [{ message: 'fixture partial error' }] }],
        [valid, valid]
      ]) {
        const { result, calls } = await replayMediumViewer(slug, {}, { reply });
        assert.equal(calls.length, 2);
        assert.equal(result.success, false);
        assert.equal(result.data, undefined);
      }
      for (const lookup of [
        [{ data: { viewer: null } }],
        [{ data: { viewer: { id: '../invalid' } } }],
        [{ data: { viewer }, errors: [{ message: 'fixture lookup error' }] }]
      ]) {
        const { result, calls } = await replayMediumViewer(slug, {}, { lookup, reply: valid });
        assert.equal(calls.length, 1);
        assert.equal(result.success, false);
      }
      const differentUser = await replayMediumViewer('medium.list_followers', {}, {
        reply: { data: { viewer, user: { id: 'other-account' } } }
      });
      assert.equal(differentUser.result.reason, 'medium-viewer-changed');
      const denied = await replayMediumViewer(slug, {}, { lookupStatus: 403, reply: valid });
      assert.equal(denied.result.code, 'RECIPE_FORBIDDEN');
      assert.equal(denied.calls.length, 1);
      const navigated = await replayMediumViewer(slug, {}, { reply: valid, navigate: 'https://example.invalid/' });
      assert.equal(navigated.result.code, 'RECIPE_ORIGIN_MISMATCH');
      assert.equal(navigated.calls.length, 1);
      const empty = await replayMediumViewer(slug, {}, { reply: valid });
      assert.deepEqual(empty.result.data, { getPredefinedCatalog: null });
    }
  } finally {
    if (previous === undefined) delete globalThis.FsbRecipeIndex;
    else globalThis.FsbRecipeIndex = previous;
  }
});

test('Airtable workspace recipes use the selected page account and keep workspace and base metadata', async () => {
  await compiler;
  const catalog = require('../extension/utils/capability-catalog.js');
  const { invoke } = require('../extension/utils/capability-router.js');
  const bundle = require('../extension/catalog/recipe-index.generated.js');
  require('../extension/catalog/handlers/airtable.js');
  const previous = globalThis.FsbRecipeIndex;
  const saved = { chrome: globalThis.chrome, fetch: globalThis.fetch, location: globalThis.location, initData: globalThis.initData };
  const migration = structuredClone(bundle.migration);
  const cohort = migration.cohorts.find(row => row.id === 'airtable-reads');
  const origin = 'https://airtable.com';
  const slug = 'airtable.list_workspaces';
  const tabId = 7;
  const tabUrl = origin + '/appFixture/tblFixture#selected';
  const userId = 'usrSelected';
  const fixture = {
    workspaceRecordById: {
      wspFixture: { name: 'Workspace', sharedWithCurrentUser: { directPermissionLevel: 'owner' },
        visibleApplicationOrder: ['appTwo', 'appOne'], other: 'fixture-private-workspace' }
    },
    applicationRecordById: {
      appOne: { id: 'appOne', name: 'Base one', color: 'blue', currentUserEffectivePermissionLevel: 'owner' },
      appTwo: { name: 'Base two', color: 'orange', other: 'fixture-private-base' }
    }
  };
  const expected = {
    workspaces: [{ id: 'wspFixture', name: 'Workspace', permission_level: 'owner', base_ids: ['appTwo', 'appOne'] }],
    bases: [
      { id: 'appOne', name: 'Base one', color: 'blue', permission_level: 'owner' },
      { id: 'appTwo', name: 'Base two', color: 'orange', permission_level: '' }
    ]
  };

  async function run({ selected = userId, reply = { data: fixture }, status = 200, page = tabUrl,
    switchAccount = false, args = {} } = {}) {
    const calls = [];
    const injections = [];
    globalThis.location = new URL(page);
    globalThis.initData = { sessionUserId: selected, get csrfToken() { assert.fail('The read accessed a CSRF token'); } };
    globalThis.chrome = {
      tabs: { get: async id => ({ id, url: tabUrl }) },
      scripting: { executeScript: async ({ target, world, func, args: scriptArgs }) => {
        const pageArgs = structuredClone(scriptArgs);
        injections.push({ target, world, request: pageArgs[0] });
        return [{ result: await func(...pageArgs) }];
      } }
    };
    globalThis.fetch = async (url, init) => {
      calls.push({ url: new URL(url), init });
      if (switchAccount) globalThis.initData = { sessionUserId: 'usrOther' };
      const response = new Response(JSON.stringify(reply), { status, headers: { 'Content-Type': 'application/json' } });
      Object.defineProperty(response, 'url', { value: url });
      return response;
    };
    const result = await invoke(slug, args, { origin, tabId, url: tabUrl });
    return { result, calls, injections };
  }

  try {
    globalThis.FsbRecipeIndex = { ...bundle, migration };
    catalog.seedHeadHandlers();
    for (const enabled of [true, false]) {
      cohort.enabled = enabled;
      const { result, calls, injections } = await run();
      assert.equal(result.tier, enabled ? 'T1b' : 'T1a', JSON.stringify(result));
      assert.deepEqual(result.data, expected);
      assert.doesNotMatch(JSON.stringify(result), /fixture-private-|usrSelected/);
      assert.deepEqual(injections, [{
        target: { tabId }, world: 'MAIN',
        request: { origin, namespace: 'airtable', action: 'list_workspaces', args: {},
          tabUrl: origin + '/appFixture/tblFixture' }
      }]);
      assert.equal(calls.length, 1);
      const { url, init } = calls[0];
      assert.equal(url.origin, origin);
      assert.equal(url.pathname, '/v0.3/user/usrSelected/listApplicationsAndPageBundlesForDisplay');
      assert.deepEqual([...url.searchParams.keys()], ['stringifiedObjectParams', 'requestId']);
      assert.deepEqual(JSON.parse(url.searchParams.get('stringifiedObjectParams')), {});
      assert.match(url.searchParams.get('requestId'), /^req[a-z0-9]{0,8}$/);
      assert.equal(init.method, 'GET');
      assert.equal(init.mode, 'same-origin');
      assert.equal(init.credentials, 'include');
      assert.equal(init.redirect, 'manual');
      assert.equal(init.body, undefined);
      assert.deepEqual(init.headers, {
        Accept: 'application/json', 'x-airtable-inter-service-client': 'webClient',
        'x-requested-with': 'XMLHttpRequest', 'x-time-zone': Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
      });

      for (const input of [{ selected: null }, { selected: 'usrPAGESHARE42' }, { selected: 'usr/../user' },
        { page: origin + '/different-page' }, { args: { userId: 'usrOther' } }]) {
        const rejected = await run(input);
        assert.equal(rejected.result.success, false);
        assert.equal(rejected.calls.length, 0);
      }
      const switched = await run({ switchAccount: true });
      assert.equal(switched.result.reason, 'airtable-workspace-account-changed');
      assert.equal(switched.result.data, undefined);
      const denied = await run({ status: 403, reply: { error: 'fixture' } });
      assert.equal(denied.result.code, 'RECIPE_FORBIDDEN');
      const malformed = await run({ reply: { error: { type: 'fixture' }, data: fixture } });
      assert.equal(malformed.result.success, false);
      assert.equal(malformed.result.data, undefined);
    }
  } finally {
    if (previous === undefined) delete globalThis.FsbRecipeIndex;
    else globalThis.FsbRecipeIndex = previous;
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) delete globalThis[key];
      else globalThis[key] = value;
    }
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
    // Accounts choose their own product and plan IDs.
    for (const [slug, args, path] of [
      ['stripe.get_product', { product_id: 'gold-plan' }, '/v1/products/gold-plan'],
      ['stripe.get_price', { price_id: 'gold-monthly.v2' }, '/v1/prices/gold-monthly.v2'],
      ['stripe.get_product', { product_id: 'gold plan/EU' }, '/v1/products/gold%20plan%2FEU']
    ]) {
      const { recipe, legacyHandler } = catalog.resolve(slug, stripeOrigin);
      const { migrated, request } = await replayPair(recipe, legacyHandler.handler, args,
        { id: Object.values(args)[0], object: slug.slice('stripe.get_'.length) }, stripeOrigin, { invoke });
      assert.equal(migrated.success, true, path);
      assert.equal(migrated.tier, 'T1b');
      assert.equal(new URL(request.url).pathname, path);
    }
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
    { recipe: stripe, url: stripe.origin + '/v1/products/gold-plan/features', calls: 0, failure: 'origin' },
    { recipe: stripe, url: stripe.origin + '/v1/products/gold%2F..%2F..%2Frefunds', calls: 0, failure: 'origin' },
    { recipe: stripe, url: stripe.origin + '/v1/products/gold%252Fplan', calls: 0, failure: 'origin' },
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

test('Calendly recipes preserve the browser GETs, grouped responses, and legacy rollback', async () => {
  const { compileReadCandidate, sampleReadArguments } = await compiler;
  const { calendlyCohortCases } = await cohortGuide;
  const catalog = require('../extension/utils/capability-catalog.js');
  const { invoke } = require('../extension/utils/capability-router.js');
  const previous = globalThis.FsbRecipeIndex;
  const index = require('../extension/catalog/recipe-index.generated.js');
  const origin = 'https://calendly.com';
  try {
    catalog.seedHeadHandlers();
    globalThis.FsbRecipeIndex = index;
    for (const { slug, handler, options, payloads } of calendlyCohortCases()) {
      const entry = catalog.resolve(slug, origin);
      assert.equal(entry.tier, 'T1b', slug);
      assert.equal(entry.legacyHandler.tier, 'T1a', slug);
      assert.deepEqual((await compileReadCandidate(slug, handler, options)).recipe, entry.recipe, slug);
      const samples = sampleReadArguments(handler.params, options);
      if (slug === 'calendly.get_event_type') samples.push({ event_type_id: 0 });
      if (slug === 'calendly.get_user_busy_times') samples.push({ start_time: '', end_time: '2026-06-01T12:00:00-05:00' });
      for (const args of samples) {
        for (const data of payloads) {
          const { migrated, request } = await replayPair(entry.recipe, entry.legacyHandler.handler, args, data, origin, { invoke });
          assert.equal(migrated.tier, 'T1b', slug);
          assert.equal(migrated.text, undefined, slug);
          assert.equal(request.headers['x-csrf-token'], calendlyCsrf);
          assert.equal(request.headers['x-requested-with'], 'XMLHttpRequest');
        }
      }
      const denied = await replayPair(entry.recipe, entry.legacyHandler.handler, samples[0],
        { error: 'fixture permission denied' }, origin, { status: 403 });
      assert.equal(denied.migrated.success, false);
      assert.equal(denied.migrated.status, 403);
      assert.equal(denied.migrated.data, undefined);
      const malformed = await replayPair(entry.recipe, entry.legacyHandler.handler, samples[0],
        { error: 'fixture API error' }, origin);
      assert.equal(malformed.migrated.responseShapeMismatch, true);
      assert.equal(malformed.migrated.data, undefined);
      if (slug.startsWith('calendly.list_') && payloads[0].pagination) {
        const filters = slug === 'calendly.list_scheduled_events' ? { status: 'upcoming' } : {};
        const first = await replayPair(entry.recipe, entry.legacyHandler.handler, filters, payloads[0], origin, { invoke });
        assert.equal(new URL(first.request.url).searchParams.get('page'), null);
        assert.equal(first.migrated.data.pagination.has_next_page, true);
        const page = first.migrated.data.pagination.current_page + 1;
        const second = await replayPair(entry.recipe, entry.legacyHandler.handler, { ...filters, page }, payloads[1], origin, { invoke });
        assert.equal(new URL(second.request.url).searchParams.get('page'), '2');
        assert.equal(second.migrated.data.pagination.current_page, 2);
        assert.equal(second.migrated.data.pagination.has_next_page, false);
      }
    }
    globalThis.FsbRecipeIndex = { ...index, migration: {
      ...index.migration, cohorts: index.migration.cohorts.map(cohort =>
        cohort.id === 'calendly-reads' ? { ...cohort, enabled: false } : cohort)
    } };
    assert.equal(catalog.resolve('calendly.get_current_user', origin).tier, 'T1a');
    assert.equal(catalog.resolve('calendly.list_scheduled_events', origin).tier, 'T1a');
  } finally {
    if (previous === undefined) delete globalThis.FsbRecipeIndex;
    else globalThis.FsbRecipeIndex = previous;
  }
});

test('Calendly binds the selected tab and hides CSRF across errors, redirects, and response echoes', async () => {
  await compiler;
  require('../extension/catalog/handlers/calendly.js');
  const recipe = require('../catalog/recipes/cohorts/calendly.list_event_types.json');
  const origin = recipe.origin;
  const page = origin + '/app/scheduling';
  const opts = { trustedProvenance: 'bundled', tabOrigin: origin };
  const { success, spec } = interpretRecipe(recipe, {}, opts);
  assert.equal(success, true);
  for (const altered of [
    { ...recipe, endpoint: '/api/organization' },
    { ...recipe, request: { ...recipe.request, query: { scope: 'all' } } },
    { ...recipe, request: { ...recipe.request, query: { scope: 'my_calendly', organization_id: 'fixture-other' } } }
  ]) assert.equal(interpretRecipe(altered, {}, opts).success, false);
  assert.equal(interpretRecipe(recipe, {}, { ...opts, tabOrigin: 'https://other.invalid' }).success, false);

  const original = { chrome: globalThis.chrome, location: globalThis.location, fetch: globalThis.fetch };
  const rows = [
    { page: 'https://other.invalid/app/scheduling', calls: 0, failure: 'origin' },
    { selectedPage: origin + '/changed', calls: 0, failure: 'origin' },
    { url: origin + '/api/users/me/event_types?scope=all', calls: 0, failure: 'origin' },
    { url: origin + '/api/users/me/event_types?scope=my_calendly&account=another', calls: 0, failure: 'origin' },
    { url: origin + '/api/users/me/event_types?scope=my_calendly&scope=other', calls: 0, failure: 'origin' },
    { url: origin + '/api/users/me/event_types/7/activate', calls: 0, failure: 'origin' },
    { method: 'POST', calls: 0, failure: 'origin' },
    { html: '<html>Sign in</html>', calls: 1, failure: 'auth' },
    { endUrl: origin + '/login', calls: 1, redirected: true },
    { status: 302, calls: 1, redirected: true },
    { movedOn: 1, calls: 1, failure: 'origin' },
    { movedOn: 2, calls: 2, failure: 'origin' },
    { status: 302, redirectOn: 2, calls: 2, redirected: true },
    { echo: true, calls: 2, failure: 'network' }
  ];
  try {
    for (const row of rows) {
      let calls = 0;
      globalThis.location = { origin: row.page ? new URL(row.page).origin : origin, href: row.page || page };
      globalThis.fetch = async (url, init) => {
        calls++;
        assert.equal(init.method, 'GET');
        assert.equal(init.redirect, 'manual');
        assert.equal(init.mode, 'same-origin');
        assert.equal(init.credentials, 'include');
        assert.equal(init.headers['X-CSRF-Token'], calls === 1 ? undefined : calendlyCsrf);
        if (calls === 1) assert.equal(url, origin + '/');
        if (row.movedOn === calls) globalThis.location.href = origin + '/app/other-page';
        const body = calls === 1 ? row.html ?? calendlyBootstrap
          : JSON.stringify({ results: [], private: row.echo ? calendlyCsrf : 'unreturned' });
        const response = new Response(body, { status: calls === (row.redirectOn || 1) ? row.status || 200 : 200 });
        Object.defineProperty(response, 'url', { value: calls === 1 ? row.endUrl || url : url });
        return response;
      };
      const result = await capabilityFetchInPage({ ...spec, dashboardPageUrl: row.selectedPage || page,
        url: row.url || spec.url, method: row.method || spec.method });
      assert.equal(calls, row.calls);
      assert.equal(result.failureKind, row.failure);
      if (row.redirected) assert.equal(result.redirected, true);
      assert.doesNotMatch(JSON.stringify(result), new RegExp(calendlyCsrf + '|<meta'));
    }

    globalThis.chrome = {
      tabs: { get: async () => ({ id: 7, url: 'https://other.invalid/' }) },
      scripting: { executeScript: async () => assert.fail('the unapproved tab must never execute') }
    };
    const denied = await executeBoundSpec(spec, 7);
    assert.equal(denied.code, 'RECIPE_ORIGIN_MISMATCH');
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

test('Reviewed storefront and Mastodon GETs preserve their request and response contracts', async () => {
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
      assert.ok(entry.legacyHandler.handler.boundRead, slug);
      assert.equal(entry.recipe.method, 'GET');
      assert.equal(authorize({ ...entry.recipe, method: 'POST', authStrategy: 'same-origin-cookie' }), false);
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

test('Mastodon status binds the selected instance, honors consent and preserves rollback', async () => {
  await compiler;
  const catalog = require('../extension/utils/capability-catalog.js');
  const { invoke } = require('../extension/utils/capability-router.js');
  const original = { FsbRecipeIndex: globalThis.FsbRecipeIndex, chrome: globalThis.chrome,
    FsbConsentPolicyStore: globalThis.FsbConsentPolicyStore };
  const origin = 'https://mastodon.social';
  const args = { status_id: ' 9007199254740997 ' };
  const opts = { trustedProvenance: 'bundled', tabOrigin: origin };
  const ctx = { origin, tabId: 7 };
  const rawStatus = { id: '9007199254740997', content: '<p>Hello <b>reader</b>  </p>',
    visibility: 'private', account: { id: '42', username: 'fixture' }, favourites_count: '3',
    extra_vendor_field: 'unreturned' };
  try {
    catalog.seedHeadHandlers();
    globalThis.FsbRecipeIndex = require('../extension/catalog/recipe-index.generated.js');
    const { recipe, legacyHandler } = catalog.resolve('mastodon.get_status', origin);
    assert.equal(catalog.resolve('mastodon.list_timeline', origin).tier, 'T1b');
    const paired = await replayPair(recipe, legacyHandler.handler, args, rawStatus, origin, { invoke });
    assert.deepEqual(paired.migrated.data.status, {
      id: '9007199254740997', uri: '', url: '', created_at: '', content: rawStatus.content,
      text: 'Hello reader', spoiler_text: '', visibility: 'private',
      account: { id: '42', username: 'fixture', acct: 'fixture', display_name: 'fixture', url: '', avatar: '' },
      favourites_count: 3, reblogs_count: null, replies_count: null
    });
    assert.equal(paired.request.url, origin + '/api/v1/statuses/9007199254740997');
    assert.deepEqual(paired.request.headers, { accept: 'application/json' });
    assert.equal(paired.request.redirect, 'manual');

    for (const status of [401, 403, 404]) {
      const denied = await replayPair(recipe, legacyHandler.handler, args, rawStatus, origin, { invoke, status });
      assert.equal(denied.migrated.success, false);
      assert.equal(denied.migrated.data, undefined);
    }
    for (const payload of [{ ...rawStatus, error: 'Denied' }, { id: rawStatus.id }, 'invalid']) {
      const malformed = await replayPair(recipe, legacyHandler.handler, args, payload, origin, { invoke });
      assert.equal(malformed.migrated.success, false);
      assert.equal(malformed.migrated.data, undefined);
    }
    for (const value of [' ', '..', '12/../../other', '%2e%2e', '12?x=1', '12.json']) {
      assert.equal(interpretRecipe(recipe, { status_id: value }, opts).success, false, value);
    }

    globalThis.chrome = { tabs: { get: async () => ({ url: 'https://other.example.invalid/' }) },
      scripting: { executeScript: async () => assert.fail('Origin mismatch must block the request') } };
    const bound = interpretRecipe(recipe, args, opts);
    assert.equal((await executeBoundSpec(bound.spec, ctx.tabId)).code, 'RECIPE_ORIGIN_MISMATCH');

    let mode = 'off';
    globalThis.FsbConsentPolicyStore = { readPolicies: async () => ({}), getConsentForOrigin: () => ({ mode }) };
    assert.equal((await invoke(recipe.id, args, ctx)).code, 'RECIPE_CONSENT_REQUIRED');
    mode = 'auto';
    globalThis.chrome = { tabs: { get: async () => ({ url: origin + '/current-tab' }) },
      scripting: { executeScript: async ({ world, target, args: [spec] }) => {
        assert.equal(world, 'MAIN');
        assert.equal(target.tabId, ctx.tabId);
        assert.equal(spec.url, paired.request.url);
        return [{ result: { status: 200, json: rawStatus, finalUrl: paired.request.url, redirected: false } }];
      } } };
    const index = globalThis.FsbRecipeIndex;
    globalThis.FsbRecipeIndex = { ...index, migration: {
      ...index.migration, cohorts: index.migration.cohorts.map(cohort =>
        cohort.id === 'mastodon-reads' ? { ...cohort, enabled: false } : cohort)
    } };
    const rollback = await invoke(recipe.id, args, ctx);
    assert.equal(rollback.tier, 'T1a');
    assert.deepEqual(rollback.data, paired.migrated.data);
  } finally {
    for (const [key, value] of Object.entries(original)) {
      if (value === undefined) delete globalThis[key];
      else globalThis[key] = value;
    }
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
    assert.deepEqual(catalog.resolve('pinterest.get_current_user', origin).recipe.pageRead, { namespace: 'pinterest', action: 'get_current_user' });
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
    body: '<html>' + ' '.repeat(4 * 1024 * 1024) + '</html>', headers: { 'Content-Type': 'text/html' }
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

test('Fiverr reads retain the selected session, inbox projection and storefront pagination', async () => {
  const { compileStorefrontReadCandidate } = await compiler;
  const catalog = require('../extension/utils/capability-catalog.js');
  const { FsbConsentGate, invoke } = require('../extension/utils/capability-router.js');
  require('../extension/catalog/handlers/fiverr.js');
  const origin = 'https://www.fiverr.com';
  const previous = globalThis.FsbRecipeIndex;
  try {
    catalog.seedHeadHandlers();
    const bundle = require('../extension/catalog/recipe-index.generated.js');
    globalThis.FsbRecipeIndex = bundle;
    const inbox = catalog.resolve('fiverr.list_conversations', origin);
    const search = catalog.resolve('fiverr.search_gigs', origin);
    for (const entry of [inbox, search]) {
      const { recipe, legacyHandler } = entry;
      assert.equal(entry.tier, 'T1b');
      assert.ok(legacyHandler);
      assert.deepEqual((await compileStorefrontReadCandidate(recipe.id, legacyHandler.handler)).recipe, recipe);
      const consent = await FsbConsentGate.evaluate({ slug: recipe.id, origin, entry });
      assert.equal(consent.sideEffectClass, 'read');
      assert.equal(consent.method, 'GET');
      const args = entry === search ? { query: 'fixture' } : {};
      const opts = { trustedProvenance: 'bundled', tabOrigin: origin };
      assert.equal(interpretRecipe(recipe, args, opts).success, true);
      for (const tabOrigin of ['https://fiverr.com', 'https://www.fiverr.com.example.test']) {
        assert.equal(interpretRecipe(recipe, args, { ...opts, tabOrigin }).success, false);
      }
      assert.equal(interpretRecipe(recipe, args, { ...opts, trustedProvenance: 'learned' }).success, false);
      assert.equal(interpretRecipe({ ...recipe, endpoint: '/inbox/conversations/messages' }, args, opts).success, false);
      const denied = await replayPair(recipe, legacyHandler.handler, args, { message: 'denied fixture' }, origin, {
        invoke, status: 403
      });
      assert.equal(denied.migrated.success, false);
      assert.equal(denied.migrated.data, undefined);
      assert.equal(denied.migrated.text, undefined);
    }

    const inboxPayload = [{
      username: 'fixture-contact', conversationId: 'fixture-thread', unreadCount: 2, starred: true,
      internal: 'fixture-unused'
    }];
    const contact = await replayPair(inbox.recipe, inbox.legacyHandler.handler, {}, inboxPayload, origin, { invoke });
    assert.equal(contact.request.url, origin + '/inbox/contacts');
    assert.equal(contact.request.redirect, 'manual');
    assert.deepEqual(contact.request.headers, { accept: 'application/json', 'x-requested-with': 'XMLHttpRequest' });
    assert.deepEqual(contact.migrated.data, { conversations: [{
      username: 'fixture-contact', display_name: 'fixture-contact', user_id: 0, conversation_id: 'fixture-thread',
      unread_count: 2, excerpt: '', recent_message_date: '', online: false, archived: false, starred: true
    }] });
    const empty = await replayPair(inbox.recipe, inbox.legacyHandler.handler, {}, [], origin, { invoke });
    assert.deepEqual(empty.migrated.data, { conversations: [] });
    const badInbox = await replayPair(inbox.recipe, inbox.legacyHandler.handler, {}, { error: 'fixture' }, origin, { invoke });
    assert.equal(badInbox.migrated.code, 'RECIPE_DOM_FALLBACK_PENDING');

    for (const page of [1, 2]) {
      const query = 'logo & print';
      const args = page === 1 ? { query: '  ' + query + '  ' } : { query, page };
      const props = {
        listings: [{ gigs: [{ gigId: page, title: 'Fixture ' + page, gig_url: '/fixture/gig' }] }],
        rawListingData: { num_found: 2, has_more: page === 1 },
        internal: 'fixture-unused'
      };
      const html = '<script id="perseus-initial-props" type="application/json">' + JSON.stringify(props) + '</script>';
      const result = await replayPair(search.recipe, search.legacyHandler.handler, args, null, origin, {
        invoke, body: html, headers: { 'Content-Type': 'text/html' }
      });
      assert.equal(result.request.url, origin + '/search/gigs?query=logo%20%26%20print&page=' + page);
      assert.equal(result.migrated.data.page, page);
      assert.equal(result.migrated.data.has_more, page === 1);
      assert.equal(result.migrated.data.gigs[0].gig_id, page);
      assert.equal(result.migrated.data.gigs[0].currency, 'USD');
      assert.equal(result.migrated.text, undefined);
    }

    const invalidHtml = await replayPair(search.recipe, search.legacyHandler.handler, { query: 'fixture' }, null, origin, {
      invoke, body: '<html>Sign in</html>', headers: { 'Content-Type': 'text/html' }
    });
    assert.equal(invalidHtml.migrated.code, 'RECIPE_DOM_FALLBACK_PENDING');
    assert.equal(interpretRecipe(search.recipe, { query: '  ' }, {
      trustedProvenance: 'bundled', tabOrigin: origin
    }).success, false);

    const migration = structuredClone(bundle.migration);
    migration.cohorts.find(cohort => cohort.id === 'fiverr-reads').enabled = false;
    globalThis.FsbRecipeIndex = { ...bundle, migration };
    for (const { recipe, legacyHandler } of [inbox, search]) {
      const rolledBack = catalog.resolve(recipe.id, origin);
      assert.equal(rolledBack.tier, 'T1a');
      assert.equal(rolledBack.handler, legacyHandler.handler);
    }
  } finally {
    if (previous === undefined) delete globalThis.FsbRecipeIndex;
    else globalThis.FsbRecipeIndex = previous;
  }
});

test('Confluence selects only reviewed read variants on the owned tenant', async () => {
  await compiler;
  const catalog = require('../extension/utils/capability-catalog.js');
  const { FsbConsentGate, invoke } = require('../extension/utils/capability-router.js');
  const handlers = require('../extension/catalog/handlers/confluence.js');
  const bundle = require('../extension/catalog/recipe-index.generated.js');
  const previous = globalThis.FsbRecipeIndex;
  const previousChrome = globalThis.chrome;
  const origin = 'https://docs-team.atlassian.net';
  const page = { id: '314', title: 'Fixture page', spaceId: '42' };
  const profile = { accountId: 'fixture:account', displayName: 'Fixture user' };
  const fixtures = [
    ['get_page', { page_id: '314' }, '/wiki/api/v2/pages/314', page],
    ['get_page', { page_id: '314', include_body: false }, '/wiki/api/v2/pages/314', page],
    ['get_page', { page_id: '314', include_body: true }, '/wiki/api/v2/pages/314?body-format=storage',
      { ...page, body: { storage: { value: '<p>Fixture</p>', representation: 'storage' } } }],
    ['get_page_children', { page_id: '314', cursor: '' }, '/wiki/api/v2/pages/314/children?limit=25',
      { results: [{ ...page, id: '315', childPosition: 1 }] }],
    ['get_user_profile', {}, '/wiki/rest/api/user/current', profile],
    ['get_user_profile', { account_id: '' }, '/wiki/rest/api/user/current', profile],
    ['get_user_profile', { account_id: profile.accountId }, '/wiki/rest/api/user?accountId=fixture%3Aaccount', profile],
    ['list_comment_replies', { comment_id: '52', comment_type: 'footer' },
      '/wiki/api/v2/footer-comments/52/children?limit=25&body-format=storage', { results: [{ id: '53' }] }],
    ['list_comment_replies', { comment_id: '52', comment_type: 'inline', body_format: 'atlas_doc_format', limit: 2 },
      '/wiki/api/v2/inline-comments/52/children?limit=2&body-format=atlas_doc_format', { results: [{ id: '53' }] }],
    ['list_pages', { space_id: '', cursor: '' }, '/wiki/api/v2/pages?limit=25', { results: [page] }],
    ['list_pages', { space_id: '42', sort: '-modified-date' },
      '/wiki/api/v2/spaces/42/pages?limit=25&sort=-modified-date', { results: [page] }]
  ];
  try {
    const migration = structuredClone(bundle.migration);
    globalThis.FsbRecipeIndex = { ...bundle, migration };
    catalog.seedHeadHandlers();
    for (const [action, args, path, data] of fixtures) {
      const slug = 'confluence.' + action;
      const entry = catalog.resolve(slug, origin);
      assert.equal(entry.tier, 'T1b');
      const consent = await FsbConsentGate.evaluate({ slug, origin, entry });
      assert.equal(consent.sideEffectClass, 'read');
      assert.equal(consent.method, 'GET');

      const cursor = 'page+2/=&fixture';
      const http = { invoke, tabPath: '/wiki/spaces/42/pages/314' };
      const next = new URL(path, origin);
      next.searchParams.set('cursor', cursor);
      const paginated = Array.isArray(data.results);
      const firstData = paginated ? { ...data, _links: { next: next.pathname + next.search } } : data;
      const { request, migrated } = await replayPair(entry.recipe, entry.legacyHandler.handler, args, firstData, origin, http);
      assert.equal(request.url, origin + path);
      assert.equal(request.credentials, 'include');
      assert.deepEqual(request.headers, { accept: 'application/json', 'x-requested-with': 'XMLHttpRequest' });
      assert.equal(migrated.tier, 'T1b');
      assert.equal(migrated.headers, undefined);
      if (paginated) {
        const nextCursor = new URL(migrated.data._links.next, origin).searchParams.get('cursor');
        const second = await replayPair(entry.recipe, entry.legacyHandler.handler, { ...args, cursor: nextCursor },
          { results: [], _links: {} }, origin, http);
        assert.equal(new URL(second.request.url).pathname, next.pathname);
        assert.equal(new URL(second.request.url).searchParams.get('cursor'), cursor);
      }

      const denied = await replayPair(entry.recipe, entry.legacyHandler.handler, args, { message: 'Fixture forbidden' },
        origin, { ...http, status: 403 });
      assert.equal(denied.legacy.success, false);
      assert.equal(denied.migrated.code, 'RECIPE_FORBIDDEN');
      assert.equal(denied.migrated.data, undefined);
    }

    const entry = catalog.resolve('confluence.list_pages', origin);
    const opts = { trustedProvenance: 'bundled', tabOrigin: origin };
    assert.equal(interpretRecipe(entry.recipe, {}, { ...opts, tabOrigin: 'https://docs-team.atlassian.net.example.test' }).code,
      'RECIPE_ORIGIN_MISMATCH');
    const changed = { ...entry.recipe, endpoint: '/wiki/rest/api/user' };
    assert.equal(interpretRecipe(changed, {}, opts).success, false);
    const bound = interpretRecipe(entry.recipe, {}, opts);
    globalThis.chrome = {
      tabs: { get: async () => ({ url: 'https://other-team.atlassian.net/wiki/' }) },
      scripting: { executeScript: async () => assert.fail('A different tenant must not receive the request') }
    };
    const denied = await executeBoundSpec(bound.spec, 7);
    assert.equal(denied.code, 'RECIPE_ORIGIN_MISMATCH');

    migration.cohorts.find(cohort => cohort.id === 'confluence-reads').enabled = false;
    for (const [action] of fixtures) {
      const slug = 'confluence.' + action;
      const rolledBack = catalog.resolve(slug, origin);
      assert.equal(rolledBack.tier, 'T1a');
      assert.equal(rolledBack.handler, handlers[slug]);
    }
  } finally {
    if (previous === undefined) delete globalThis.FsbRecipeIndex;
    else globalThis.FsbRecipeIndex = previous;
    if (previousChrome === undefined) delete globalThis.chrome;
    else globalThis.chrome = previousChrome;
  }
});

const bookingDates = { checkin: '2027-08-20', checkout: '2027-08-22' };
const bookingOrigin = 'https://www.booking.com';
const bookingFixtureOptions = { headers: { 'Content-Type': 'text/html' } };

function bookingSearchDocument(name, id) {
  const hotel = {
    displayName: { text: name },
    basicPropertyData: {
      id, pageName: 'fixture-hotel', accommodationTypeId: 204, location: { countryCode: 'US', city: 'Fixture City' },
      reviews: { totalScore: 8.7, reviewsCount: 37, totalScoreTextTag: { translation: 'Excellent' } },
      starRating: { value: 4 }
    },
    priceDisplayInfoIrene: { displayPrice: { amountPerStay: { amount: '$210', currency: 'USD' } } },
    internal_field: 'fixture-unprojected'
  };
  const root = {
    autoCompleteSuggestions: { results: [{ destId: 15, destType: 'CITY', label: 'Fixture City' }] },
    searchQueries: { 'search({})': {
      results: [{ displayName: { text: 'Another Hotel' } }, hotel],
      pagination: { nbResultsTotal: 56, nbResultsPerPage: 25 }, breadcrumbs: [{ name: 'Fixture City' }]
    } }
  };
  return '<html><script type="application/json">{}</script><script type="application/json">'
    + JSON.stringify({ ROOT_QUERY: root }) + '</script></html>';
}

test('Booking migrates four bounded search documents with descriptor, request and result parity', async () => {
  const { compileDocumentReadCandidate } = await compiler;
  const catalog = require('../extension/utils/capability-catalog.js');
  const handlers = require('../catalog/handlers/booking.js');
  const { invoke } = require('../extension/utils/capability-router.js');
  const previous = globalThis.FsbRecipeIndex;
  const index = require('../extension/catalog/recipe-index.generated.js');
  const body = bookingSearchDocument('Fixture Hotel', 26);
  const destination = 'Fixture City & É';
  const searchArgs = { ...bookingDates, destination };
  const propertyArgs = { ...bookingDates, property_name: 'fixture', city: destination };
  const operations = {
    'booking.get_property': [propertyArgs, { ss: 'fixture ' + destination }],
    'booking.get_property_reviews': [propertyArgs, { ss: 'fixture ' + destination }],
    'booking.search_destinations': [{ query: destination }, { ss: destination, group_children: null }],
    'booking.search_properties': [searchArgs, { ss: destination }]
  };
  try {
    catalog.seedHeadHandlers();
    globalThis.FsbRecipeIndex = index;
    const results = {};
    for (const [slug, [args, query]] of Object.entries(operations)) {
      const entry = catalog.resolve(slug, bookingOrigin);
      assert.equal(entry.tier, 'T1b', slug);
      assert.equal(entry.legacyHandler.tier, 'T1a', slug);
      assert.deepEqual((await compileDocumentReadCandidate(slug, handlers[slug])).recipe, entry.recipe, slug);
      const { request, migrated } = await replayPair(entry.recipe, entry.legacyHandler.handler,
        args, null, bookingOrigin, { ...bookingFixtureOptions, body, invoke });
      assert.equal(migrated.tier, 'T1b', slug);
      assert.equal(request.method, 'GET', slug);
      assert.equal(request.redirect, 'manual', slug);
      assert.deepEqual(request.headers, { accept: 'text/html' }, slug);
      const url = new URL(request.url);
      assert.equal(url.pathname, '/searchresults.html', slug);
      assert.equal(url.searchParams.get('group_adults'), '2', slug);
      assert.equal(url.searchParams.get('no_rooms'), '1', slug);
      for (const [key, value] of Object.entries(query)) assert.equal(url.searchParams.get(key), value, slug);
      assert.equal(migrated.text, undefined, slug);
      assert.equal(JSON.stringify(migrated).includes('fixture-unprojected'), false, slug);
      results[slug] = migrated.data;
      const malformed = await replayPair(entry.recipe, entry.legacyHandler.handler, args, null, bookingOrigin, {
        ...bookingFixtureOptions, body: '<html><script type="application/json">{"ROOT_QUERY"</script></html>', invoke
      });
      assert.equal(malformed.migrated.code, 'RECIPE_DOM_FALLBACK_PENDING', slug);
      assert.equal(malformed.migrated.data, undefined, slug);
    }
    assert.equal(results['booking.get_property'].property.id, 26);
    assert.equal(results['booking.get_property'].property.price_text, '$210');
    assert.deepEqual(results['booking.get_property_reviews'], {
      property_name: 'Fixture Hotel', review_score: 8.7, review_score_word: 'Excellent',
      review_count: 37, star_rating: 4, search_url: results['booking.get_property'].search_url
    });
    assert.equal(results['booking.search_destinations'].destinations[0].label, 'Fixture City');
    const first = results['booking.search_properties'];
    assert.equal(first.total_results, 56);
    assert.equal(first.destination_name, 'Fixture City');
    assert.equal(new URL(first.search_url).searchParams.has('offset'), false);
    const search = catalog.resolve('booking.search_properties', bookingOrigin);
    const second = await replayPair(search.recipe, search.legacyHandler.handler, {
      ...searchArgs, offset: first.results_per_page, adults: 3, children: 2, rooms: 2
    }, null, bookingOrigin, { ...bookingFixtureOptions, body: bookingSearchDocument('Page Two Hotel', 52), invoke });
    assert.deepEqual(Object.fromEntries(new URL(second.request.url).searchParams), {
      ss: destination, checkin: bookingDates.checkin, checkout: bookingDates.checkout,
      group_adults: '3', group_children: '2', no_rooms: '2', offset: '25'
    });
    assert.equal(second.migrated.data.properties[1].id, 52);
    assert.equal(second.migrated.data.properties[1].name, 'Page Two Hotel');
    // These two return a checked address, so they use a page read and not the document decoder.
    for (const action of ['navigate_to_search', 'navigate_to_property']) {
      const { tier, recipe } = catalog.resolve('booking.' + action, bookingOrigin);
      assert.equal(tier, 'T1b', action);
      assert.deepEqual(recipe.pageRead, { namespace: 'booking', action });
      assert.equal(recipe.responseDecoder, undefined, action);
    }
  } finally {
    if (previous === undefined) delete globalThis.FsbRecipeIndex;
    else globalThis.FsbRecipeIndex = previous;
  }
});

test('Booking document transport fails closed and supports legacy cohort rollback', async () => {
  await compiler;
  const catalog = require('../extension/utils/capability-catalog.js');
  const { invoke } = require('../extension/utils/capability-router.js');
  const index = require('../extension/catalog/recipe-index.generated.js');
  const slug = 'booking.search_properties';
  const args = { ...bookingDates, destination: 'Fixture City' };
  const tabId = 7;
  const url = bookingOrigin + '/selected';
  const call = { origin: bookingOrigin, tabId, url };
  const original = Object.fromEntries(['chrome', 'FsbRecipeIndex', 'FsbConsentPolicyStore',
    'FsbServiceDenylist', 'location', 'fetch'].map(key => [key, globalThis[key]]));
  let body = bookingSearchDocument('Fixture Hotel', 26);
  let tabUrl = url;
  let observedUrl;
  let redirected = false;
  let status = 200;
  let throws = false;
  let injections = 0;
  let requests = 0;
  try {
    globalThis.FsbRecipeIndex = index;
    catalog.seedHeadHandlers();
    const entry = catalog.resolve(slug, bookingOrigin);
    const binding = { trustedProvenance: 'bundled', tabOrigin: bookingOrigin };
    const bound = interpretRecipe(entry.recipe, args, binding);
    assert.equal(bound.success, true);
    for (const recipe of [
      { ...entry.recipe, endpoint: '/hotel/reserve' },
      { ...entry.recipe, maxBytes: 1024 },
      { ...entry.recipe, extract: '@' },
      { ...entry.recipe, params: { ...entry.recipe.params, required: [] } },
      { ...entry.recipe, request: { ...entry.recipe.request, query: { client: 'other' } } }
    ]) {
      assert.equal(interpretRecipe(recipe, args, binding).success, false);
    }
    assert.equal(interpretRecipe(entry.recipe, { ...args, unknown: true }, binding).success, false);
    assert.equal(interpretRecipe(entry.recipe, args, { ...binding, trustedProvenance: 'learned' }).success, false);
    globalThis.location = { origin: bookingOrigin, href: url };
    globalThis.chrome = {
      tabs: { get: async id => {
        assert.equal(id, tabId);
        return { id, url: tabUrl };
      } },
      scripting: { executeScript: async ({ target, func, args: scriptArgs }) => {
        injections++;
        assert.equal(target.tabId, tabId);
        return [{ result: await func(...scriptArgs) }];
      } }
    };
    globalThis.fetch = async requestUrl => {
      requests++;
      if (throws) throw new Error('fixture internal failure');
      const response = new Response(body, { status, ...bookingFixtureOptions });
      Object.defineProperties(response, {
        url: { value: observedUrl ?? new URL(requestUrl).href },
        redirected: { value: redirected }
      });
      return response;
    };

    globalThis.FsbServiceDenylist = { isDenied: () => ({ denied: false }) };
    globalThis.FsbConsentPolicyStore = { readPolicies: async () => ({}), getConsentForOrigin: () => ({ mode: 'off' }) };
    assert.equal((await invoke(slug, args, call)).code, 'RECIPE_CONSENT_REQUIRED');
    assert.equal(injections, 0);
    delete globalThis.FsbConsentPolicyStore;
    delete globalThis.FsbServiceDenylist;
    tabUrl = 'https://example.test/';
    assert.equal((await executeBoundSpec(bound.spec, tabId)).code, 'RECIPE_ORIGIN_MISMATCH');
    assert.equal(injections, 0);
    tabUrl = url;
    const altered = { ...bound.spec, url: bookingOrigin + '/other' };
    assert.equal((await executeBoundSpec(altered, tabId)).code, 'RECIPE_SCHEMA_INVALID');
    assert.equal(injections, 0);

    for (const unexpected of ['https://example.test/', bookingOrigin + '/login', '']) {
      observedUrl = unexpected;
      assert.equal((await invoke(slug, args, call)).code, 'RECIPE_LOGGED_OUT');
    }
    observedUrl = undefined;
    redirected = true;
    assert.equal((await invoke(slug, args, call)).code, 'RECIPE_LOGGED_OUT');
    redirected = false;
    status = 403;
    assert.equal((await invoke(slug, args, call)).code, 'RECIPE_FORBIDDEN');
    status = 200;
    body = '<!--' + ' '.repeat(257 * 1024) + '-->' + body;
    assert.equal((await invoke(slug, args, call)).data.properties[1].id, 26);
    body = '<html>' + ' '.repeat(4 * 1024 * 1024) + '</html>';
    assert.equal((await invoke(slug, args, call)).code, 'RECIPE_RESPONSE_TOO_LARGE');
    throws = true;
    assert.equal((await executeBoundSpec(bound.spec, tabId)).error, 'request-failed');
    throws = false;

    body = bookingSearchDocument('Fixture Hotel', 26);
    const active = await invoke(slug, args, call);
    const migration = structuredClone(index.migration);
    migration.cohorts.find(cohort => cohort.id === 'booking-document-reads').enabled = false;
    globalThis.FsbRecipeIndex = { ...index, migration };
    const before = requests;
    const rollback = await invoke(slug, args, call);
    assert.equal(rollback.tier, 'T1a');
    assert.deepEqual(rollback.data, active.data);
    assert.equal(requests, before + 1);
  } finally {
    for (const [key, value] of Object.entries(original)) {
      if (value === undefined) delete globalThis[key];
      else globalThis[key] = value;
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

test('packaged Reddit comment reads preserve defaults and flatten the reviewed thread envelope', async () => {
  const { compileRedditReadCandidate } = await compiler;
  const catalog = require('../extension/utils/capability-catalog.js');
  const { invoke, FsbConsentGate } = require('../extension/utils/capability-router.js');
  const { executeBoundSpec } = require('../extension/utils/capability-fetch.js');
  const savedIndex = globalThis.FsbRecipeIndex;
  const savedChrome = globalThis.chrome;
  const origin = 'https://www.reddit.com';
  const ids = { subreddit: '/R/fixture  ', post_id: 't3_post' };
  const reply = { kind: 't1', data: { id: 'reply', body: 'Fixture reply', depth: 1 } };
  const target = { kind: 't1', data: { id: 'comment', body: 'Fixture comment', depth: 0,
    replies: { data: { children: [reply] } } } };
  const payload = [
    { data: { children: [{ kind: 't3', data: { id: 'post', title: 'Fixture', selftext: 'Body' } }] } },
    { data: { children: [target, { kind: 'more', data: { id: 'more' } }], modhash: 'fixture-unreturned' } }
  ];
  try {
    catalog.seedHeadHandlers();
    globalThis.FsbRecipeIndex = require('../extension/catalog/recipe-index.generated.js');
    const post = catalog.resolve('reddit.get_post', origin);
    const thread = catalog.resolve('reddit.get_comment_thread', origin);
    for (const [entry, args, query] of [
      [post, ids, 'limit=50&depth=3'],
      [post, { ...ids, comment_depth: 0, comment_limit: 0, sort: 'top' }, 'limit=0&depth=0&sort=top'],
      [thread, { ...ids, comment_id: 't1_comment' }, 'comment=comment&depth=9&limit=100'],
      [thread, { ...ids, comment_id: 't1_comment', depth: 0, limit: 0 }, 'comment=comment&depth=9&limit=0']
    ]) {
      const { recipe, legacyHandler } = entry;
      const compiled = await compileRedditReadCandidate(recipe.id, legacyHandler.handler);
      assert.deepEqual(compiled.recipe, recipe);
      const read = await replayPair(recipe, legacyHandler.handler, args, payload, origin, { invoke });
      assert.equal(read.request.url, origin + '/r/fixture/comments/post.json?' + query);
      assert.equal(read.migrated.tier, 'T1b');
      assert.ok(!JSON.stringify(read.migrated).includes('fixture-unreturned'));
      assert.equal(read.migrated.data.comments?.[1]?.id ?? read.migrated.data.replies?.[0]?.id, 'reply');
    }
    const consent = await FsbConsentGate.evaluate({ slug: post.recipe.id, origin, entry: post });
    assert.equal(consent.method, 'GET');
    assert.equal(consent.sideEffectClass, 'read');
    const malformed = await replayPair(thread.recipe, thread.legacyHandler.handler,
      { ...ids, comment_id: 'missing' }, payload, origin, { invoke });
    assert.equal(malformed.migrated.code, 'RECIPE_DOM_FALLBACK_PENDING');
    const denied = await replayPair(post.recipe, post.legacyHandler.handler, ids, { error: 'forbidden' },
      origin, { invoke, status: 403 });
    assert.equal(denied.migrated.success, false);
    assert.equal(denied.migrated.data, undefined);
    const opts = { trustedProvenance: 'bundled', tabOrigin: origin };
    assert.equal(interpretRecipe(post.recipe, ids, { ...opts, tabOrigin: 'https://elsewhere.example' }).code,
      'RECIPE_ORIGIN_MISMATCH');
    assert.equal(interpretRecipe(post.recipe, { ...ids, subreddit: '..' }, opts).code, 'RECIPE_SCHEMA_INVALID');
    assert.equal(interpretRecipe({ ...post.recipe, endpoint: '/api/vote' }, ids, opts).code, 'RECIPE_SCHEMA_INVALID');
    globalThis.chrome = {
      tabs: { get: async () => ({ url: 'https://elsewhere.example/' }) },
      scripting: { executeScript: async () => assert.fail('Unexpected request after tab navigation') }
    };
    const bound = interpretRecipe(post.recipe, ids, opts);
    assert.equal((await executeBoundSpec(bound.spec, 1)).code, 'RECIPE_ORIGIN_MISMATCH');
  } finally {
    if (savedIndex === undefined) delete globalThis.FsbRecipeIndex;
    else globalThis.FsbRecipeIndex = savedIndex;
    if (savedChrome === undefined) delete globalThis.chrome;
    else globalThis.chrome = savedChrome;
  }
});

test('packaged Reddit post and user listings preserve request scope and page-two cursors', async () => {
  const { compileRedditReadCandidate } = await compiler;
  const catalog = require('../extension/utils/capability-catalog.js');
  const { invoke } = require('../extension/utils/capability-router.js');
  const savedIndex = globalThis.FsbRecipeIndex;
  const origin = 'https://www.reddit.com';
  const firstPayload = { data: { children: [{ kind: 't3', data: { id: 'first', title: 'Fixture one',
    url: 'https://example.test/', selftext: 'Fixture body', internal: 'fixture-unreturned' } }],
    after: 't3_fixture+2/=', modhash: 'fixture-unreturned' } };
  const secondPayload = { data: { children: [{ kind: 't3', data: { id: 'second', title: 'Fixture two' } }], after: null } };
  const cases = [
    {
      id: 'reddit.list_posts', args: { t: 'hour' }, path: '/hot.json?limit=25',
      scoped: { subreddit: '/R/fixture  ', sort: 'top', t: 'week', include_body: true },
      next: '/r/fixture/top.json?limit=25&t=week&after=t3_fixture%2B2%2F%3D', key: 'posts'
    },
    {
      id: 'reddit.list_user_content', args: { username: '/U/fixture  ', where: 'overview' },
      path: '/user/fixture/overview.json?limit=25',
      scoped: { username: '/U/fixture  ', where: 'submitted', sort: 'new', include_body: true },
      next: '/user/fixture/submitted.json?limit=25&sort=new&after=t3_fixture%2B2%2F%3D', key: 'items'
    },
    {
      id: 'reddit.search_posts', args: { query: "foo's & /bar" }, path: "/search.json?q=foo's%20%26%20%2Fbar&limit=25&restrict_sr=false",
      scoped: { query: "foo's & /bar", subreddit: '/R/fixture  ', sort: 'new', t: 'month', include_body: true },
      next: "/r/fixture/search.json?q=foo's%20%26%20%2Fbar&limit=25&restrict_sr=true&sort=new&t=month&after=t3_fixture%2B2%2F%3D",
      key: 'posts'
    }
  ];
  try {
    catalog.seedHeadHandlers();
    const packaged = require('../extension/catalog/recipe-index.generated.js');
    globalThis.FsbRecipeIndex = packaged;
    const handlers = ['reddit.get_post', 'reddit.get_comment_thread'].map(slug =>
      [slug, catalog.resolve(slug, origin).legacyHandler.handler]);
    for (const row of cases) {
      const { recipe, legacyHandler, tier } = catalog.resolve(row.id, origin);
      assert.equal(tier, 'T1b');
      assert.ok(legacyHandler);
      const handler = legacyHandler.handler;
      handlers.push([row.id, handler]);
      const compiled = await compileRedditReadCandidate(row.id, handler);
      assert.deepEqual(compiled.recipe, recipe);
      const defaults = await replayPair(recipe, handler, row.args, firstPayload, origin, { invoke });
      assert.equal(new URL(defaults.request.url).href, new URL(row.path, origin).href);
      assert.equal(defaults.migrated.data[row.key][0].selftext, null);
      const first = await replayPair(recipe, handler, { ...row.scoped, after: '' }, firstPayload, origin, { invoke });
      assert.equal(new URL(first.request.url).href, new URL(row.next.split('&after=')[0], origin).href);
      assert.equal(first.migrated.data[row.key][0].selftext, 'Fixture body');
      assert.equal(first.migrated.data.after, 't3_fixture+2/=');
      assert.ok(!JSON.stringify(first.migrated).includes('fixture-unreturned'));
      const next = await replayPair(recipe, handler, { ...row.scoped, after: first.migrated.data.after },
        secondPayload, origin, { invoke });
      assert.equal(new URL(next.request.url).href, new URL(row.next, origin).href);
      assert.equal(next.migrated.data[row.key][0].id, 'second');
      assert.equal(next.migrated.data.after, null);
      assert.equal(next.migrated.tier, 'T1b');
      const malformed = await replayPair(recipe, handler, row.args,
        { ...firstPayload, errors: ['fixture error'] }, origin, { invoke });
      assert.equal(malformed.migrated.code, 'RECIPE_DOM_FALLBACK_PENDING');
    }
    globalThis.FsbRecipeIndex = { ...packaged, migration: {
      ...packaged.migration, cohorts: packaged.migration.cohorts.map(cohort =>
        cohort.id === 'reddit-reads' ? { ...cohort, enabled: false } : cohort)
    } };
    for (const [slug, handler] of handlers) {
      const entry = catalog.resolve(slug, origin);
      assert.equal(entry.tier, 'T1a', slug);
      assert.equal(entry.handler, handler, slug);
    }
  } finally {
    if (savedIndex === undefined) delete globalThis.FsbRecipeIndex;
    else globalThis.FsbRecipeIndex = savedIndex;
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

test('Terraform state inventory verifies the workspace and returns only version metadata in both tiers', async () => {
  await compiler;
  const catalog = require('../extension/utils/capability-catalog.js');
  const { invoke } = require('../extension/utils/capability-router.js');
  const bundle = require('../extension/catalog/recipe-index.generated.js');
  require('../extension/catalog/handlers/terraform.js');
  const migration = structuredClone(bundle.migration);
  const cohort = migration.cohorts.find(row => row.id === 'terraform-reads');
  const origin = 'https://app.terraform.io';
  const workspaceId = 'ws-fixture123';
  const workspaceUrl = origin + '/api/v2/workspaces/' + workspaceId;
  const listUrl = page => origin + '/api/v2/state-versions?filter%5Bworkspace%5D%5Bname%5D=fixture-workspace'
    + '&filter%5Borganization%5D%5Bname%5D=fixture-team&page%5Bnumber%5D=' + page + '&page%5Bsize%5D=1';
  const workspace = { id: workspaceId, type: 'workspaces', attributes: { name: 'fixture-workspace' },
    relationships: { organization: { data: { type: 'organizations', id: 'fixture-team' } } } };
  const metadata = {
    id: 'sv-fixture42', type: 'state-versions',
    attributes: { serial: 42, status: 'finalized', 'terraform-version': '1.12.0', 'created-at': '2025-01-06T12:00:00Z' },
    relationships: { workspace: { data: { type: 'workspaces', id: workspaceId } } }
  };
  const version = { ...metadata, attributes: { ...metadata.attributes,
    'hosted-state-download-url': 'https://storage.example/fixture-private-signed-state',
    'hosted-json-state-download-url': 'https://storage.example/fixture-private-json-state',
    outputs: { secret: 'fixture-private-state' } } };
  const args = { workspace_id: workspaceId, page_size: 1 };
  const tabId = 7;
  const saved = Object.fromEntries(['chrome', 'fetch', 'location', 'FsbRecipeIndex', 'FsbConsentPolicyStore']
    .map(name => [name, globalThis[name]]));

  async function run(params, replies, { tabOrigin = origin, pageOrigin = origin, mode = 'auto' } = {}) {
    const urls = [];
    globalThis.location = new URL(pageOrigin + '/app/fixture-team/workspaces/fixture-workspace');
    globalThis.FsbConsentPolicyStore = { readPolicies: async () => ({}), getConsentForOrigin: () => ({ mode }) };
    globalThis.chrome = {
      tabs: { get: async id => ({ id, url: tabOrigin + '/app/fixture-team' }) },
      scripting: { executeScript: async ({ world, target, func, args: scriptArgs }) => {
        assert.deepEqual(target, { tabId });
        assert.equal(world, 'ISOLATED');
        const result = await func(...structuredClone(scriptArgs));
        assert.doesNotMatch(JSON.stringify(result), /fixture-private-/);
        return [{ result }];
      } }
    };
    globalThis.fetch = async (url, init) => {
      urls.push(url);
      const reply = replies.get(url);
      assert.ok(reply, url);
      assert.equal(init.method, 'GET');
      assert.equal(init.mode, 'same-origin');
      assert.equal(init.credentials, 'include');
      assert.equal(init.redirect, 'manual');
      assert.deepEqual(init.headers, { Accept: 'application/vnd.api+json', 'Content-Type': 'application/vnd.api+json' });
      assert.equal(init.body, undefined);
      const response = new Response(reply.body ?? JSON.stringify(reply.data), {
        status: reply.status ?? 200, headers: { 'Content-Type': 'application/vnd.api+json', ...reply.headers }
      });
      Object.defineProperty(response, 'url', { value: reply.url ?? url });
      return response;
    };
    const result = await invoke('terraform.list_state_versions', params, { origin, tabId });
    assert.doesNotMatch(JSON.stringify(result), /fixture-private-/);
    assert.equal(result.text, undefined);
    return { result, urls };
  }

  const pagination = page => ({ 'current-page': page, 'page-size': 1, 'next-page': page === 1 ? 2 : null,
    'prev-page': page === 2 ? 1 : null, 'total-pages': 2, 'total-count': 2 });
  const inventory = (page, versions) => ({ data: { data: versions, meta: { pagination: pagination(page) },
    links: { next: 'https://app.terraform.io/fixture-private-pagination' } } });
  const responseFor = (page, reply) => new Map([[workspaceUrl, { data: { data: workspace } }], [listUrl(page), reply]]);

  try {
    globalThis.FsbRecipeIndex = { ...bundle, migration };
    catalog.seedHeadHandlers();
    for (const enabled of [true, false]) {
      cohort.enabled = enabled;
      const first = await run(args, responseFor(1, inventory(1, [version])));
      assert.equal(first.result.tier, enabled ? 'T1b' : 'T1a', JSON.stringify(first.result));
      assert.deepEqual(first.result.data, { data: [metadata], meta: { pagination: pagination(1) } });
      assert.deepEqual(first.urls, [workspaceUrl, listUrl(1)]);
      const page = first.result.data.meta.pagination['next-page'];
      const secondVersion = { ...version, id: 'sv-fixture41', attributes: { ...version.attributes, serial: 41 } };
      const second = await run({ ...args, page }, responseFor(page, inventory(page, [secondVersion])));
      assert.equal(second.result.tier, first.result.tier);
      assert.equal(second.result.data.data[0].attributes.serial, 41);
      assert.equal(second.result.data.meta.pagination['next-page'], null);
      assert.deepEqual(second.urls, [workspaceUrl, listUrl(2)]);
    }

    cohort.enabled = true;
    const empty = await run(args, responseFor(1, { data: { data: [], meta: { pagination: {
      'current-page': 1, 'page-size': 1, 'next-page': null, 'prev-page': null, 'total-pages': 0, 'total-count': 0
    } } } }));
    assert.deepEqual(empty.result.data.data, []);
    for (const invalid of [
      { data: { data: { ...workspace, id: 'ws-other' } } },
      { data: { data: { ...workspace, relationships: {} } } },
      { data: { data: workspace }, url: origin + '/login' },
      { data: { data: workspace }, status: 302, headers: { Location: 'https://other.example/' } },
      { data: { errors: [{ detail: 'fixture-private-auth' }] }, status: 403 }
    ]) {
      const denied = await run(args, new Map([[workspaceUrl, invalid]]));
      assert.deepEqual(denied.urls, [workspaceUrl]);
      assert.equal(denied.result.success, false);
      assert.equal(denied.result.data, undefined);
    }
    for (const invalid of [
      inventory(1, [{ ...version, relationships: {} }]),
      inventory(1, [{ ...version, relationships: { workspace: { data: { type: 'workspaces', id: 'ws-other' } } } }]),
      inventory(2, [version]),
      { ...inventory(1, [version]), url: origin + '/api/v2/state-versions' },
      { ...inventory(1, [version]), status: 302, headers: { Location: 'https://other.example/' } },
      { body: '<html>Sign in</html>' }
    ]) {
      const denied = await run(args, responseFor(1, invalid));
      assert.deepEqual(denied.urls, [workspaceUrl, listUrl(1)]);
      assert.equal(denied.result.success, false);
      assert.equal(denied.result.data, undefined);
    }
    for (const scope of [{ tabOrigin: 'https://other.example' }, { pageOrigin: 'https://other.example' }, { mode: 'off' }]) {
      const denied = await run(args, new Map(), scope);
      assert.equal(denied.result.success, false);
      assert.deepEqual(denied.urls, []);
    }
    const invalid = await run({ ...args, workspace_id: 'ws-a/other' }, new Map());
    assert.equal(invalid.result.code, 'RECIPE_SCHEMA_INVALID');
    assert.deepEqual(invalid.urls, []);
  } finally {
    for (const [name, value] of Object.entries(saved)) {
      if (value === undefined) delete globalThis[name];
      else globalThis[name] = value;
    }
  }
});

test('Netlify environment reads return metadata across the page boundary in both tiers', async () => {
  await compiler;
  const catalog = require('../extension/utils/capability-catalog.js');
  const { invoke } = require('../extension/utils/capability-router.js');
  const bundle = require('../extension/catalog/recipe-index.generated.js');
  require('../extension/catalog/handlers/netlify.js');
  const migration = structuredClone(bundle.migration);
  const cohort = migration.cohorts.find(row => row.id === 'netlify-reads');
  const origin = 'https://app.netlify.com';
  const base = origin + '/access-control/bb-api/api/v1/accounts/fixture-team/env';
  const key = 'DATABASE_URL';
  const keyUrl = base + '/' + key + '?site_id=fixture-site';
  const tabId = 7;
  const get = 'netlify.get_env_var';
  const list = 'netlify.list_env_vars';
  const secret = { key, scopes: ['builds', 'functions'], is_secret: true, updated_at: '2025-01-06T12:00:00Z',
    values: [{ context: 'dev', value: 'fixture-private-dev' }, { context: 'branch-deploy',
      context_parameter: 'fixture-branch', value: 'fixture-private-branch', id: 'fixture-private-id' }],
    oauth_metadata: { token: 'fixture-private-token' }
  };
  const secretMetadata = { key, scopes: secret.scopes, is_secret: true, updated_at: secret.updated_at,
    contexts: [{ context: 'dev' }, { context: 'branch-deploy', context_parameter: 'fixture-branch' }] };
  const normal = { key: 'UPSTREAM', scopes: ['runtime'], is_secret: false,
    values: [{ context: 'production', value: 'fixture-private-unmarked' }] };
  const normalMetadata = { key: normal.key, scopes: normal.scopes, is_secret: false, contexts: [{ context: 'production' }] };
  const names = ['chrome', 'fetch', 'location', 'FsbRecipeIndex', 'FsbConsentPolicyStore'];
  const previous = Object.fromEntries(names.map(name => [name, globalThis[name]]));

  async function run(slug, args, url, reply, { tabOrigin = origin, pageOrigin = origin, mode = 'auto' } = {}) {
    const requests = [];
    globalThis.location = new URL(pageOrigin + '/projects/fixture');
    globalThis.FsbConsentPolicyStore = {
      readPolicies: async () => ({}), getConsentForOrigin: () => ({ mode })
    };
    globalThis.chrome = {
      tabs: { get: async id => ({ id, url: tabOrigin + '/projects/fixture' }) },
      scripting: { executeScript: async ({ world, target, func, args: scriptArgs }) => {
        assert.deepEqual(target, { tabId });
        assert.equal(world, 'ISOLATED');
        const result = await func(...structuredClone(scriptArgs));
        assert.doesNotMatch(JSON.stringify(result), /fixture-private-/);
        return [{ result }];
      } }
    };
    globalThis.fetch = async (target, init) => {
      requests.push({ url: target, method: init.method, mode: init.mode, credentials: init.credentials,
        redirect: init.redirect, headers: init.headers, body: init.body });
      assert.equal(target, url);
      const response = new Response(reply.body ?? JSON.stringify(reply.data), {
        status: reply.status || 200, headers: { 'Content-Type': 'application/json', ...reply.headers }
      });
      Object.defineProperty(response, 'url', { value: reply.url ?? target });
      return response;
    };
    const result = await invoke(slug, args, { origin, tabId, url: origin + '/projects/fixture' });
    for (const sent of requests) {
      assert.deepEqual(sent, { url, method: 'GET', mode: 'same-origin', credentials: 'include',
        redirect: 'manual', headers: { Accept: 'application/json' }, body: undefined });
    }
    assert.doesNotMatch(JSON.stringify(result), /fixture-private-/);
    return { result, requests };
  }

  try {
    globalThis.FsbRecipeIndex = { ...bundle, migration };
    catalog.seedHeadHandlers();
    const args = { account_id: 'fixture-team', site_id: 'fixture-site', key };
    for (const enabled of [true, false]) {
      cohort.enabled = enabled;
      const tier = enabled ? 'T1b' : 'T1a';
      const single = await run(get, args, keyUrl, { data: secret });
      assert.equal(single.result.tier, tier, JSON.stringify(single.result));
      assert.deepEqual(single.result.data, secretMetadata);
      assert.equal(single.result.text, undefined);
      assert.equal(single.requests.length, 1);
      const inventory = await run(list, { account_id: args.account_id }, base, { data: [secret, normal] });
      assert.equal(inventory.result.tier, tier);
      assert.deepEqual(inventory.result.data, [secretMetadata, normalMetadata]);
      assert.equal(inventory.result.text, undefined);
      assert.equal(inventory.requests.length, 1);
    }

    cohort.enabled = true;
    const empty = await run(list, { account_id: args.account_id, site_id: args.site_id },
      base + '?site_id=fixture-site', { data: [] });
    assert.deepEqual(empty.result.data, []);
    for (const response of [
      { data: normal },
      { data: { ...secret, error: { message: 'fixture-private-error' } } },
      { data: secret, url: origin + '/login' },
      { status: 302, headers: { Location: '/login' }, data: secret },
      { status: 403, data: { error: 'fixture-private-error' } },
      { body: '<html>Sign in</html>' },
      { data: { ...secret, other: 'x'.repeat(4 * 1024 * 1024) } }
    ]) {
      const denied = await run(get, args, keyUrl, response);
      assert.equal(denied.result.success, false);
      assert.equal(denied.result.data, undefined);
      assert.equal(denied.result.text, undefined);
    }
    for (const options of [{ tabOrigin: 'https://other.example' }, { pageOrigin: 'https://other.example' }, { mode: 'off' }]) {
      const denied = await run(get, args, keyUrl, { data: secret }, options);
      assert.equal(denied.result.success, false);
      assert.equal(denied.requests.length, 0);
    }
    const invalidScope = await run(get, { ...args, site_id: '' }, keyUrl, { data: secret });
    assert.equal(invalidScope.result.code, 'RECIPE_SCHEMA_INVALID');
    assert.equal(invalidScope.requests.length, 0);
  } finally {
    for (const [name, value] of Object.entries(previous)) {
      if (value === undefined) delete globalThis[name];
      else globalThis[name] = value;
    }
  }
});

test('Grafana dashboard recipes resolve folders and pin both tiers to the selected Cloud stack', async () => {
  await compiler;
  const catalog = require('../extension/utils/capability-catalog.js');
  const { invoke } = require('../extension/utils/capability-router.js');
  const { executeBoundPageRead } = require('../extension/utils/capability-fetch.js');
  const bundle = require('../extension/catalog/recipe-index.generated.js');
  require('../extension/catalog/handlers/grafana.js');
  const migration = structuredClone(bundle.migration);
  const cohort = migration.cohorts.find(row => row.id === 'grafana-cloud-dashboards');
  const origin = 'https://fixturestack.grafana.net';
  const otherStack = 'https://otherstack.grafana.net';
  const tabId = 7;
  const dashboardSlug = 'grafana.get_dashboard';
  const listSlug = 'grafana.list_dashboards';
  const listPath = '/api/search';
  const dashboardPath = '/api/dashboards/uid/service_health';
  const folderTitle = 'Platform & Équipe';
  const folder = { id: 23, uid: 'platform-folder', type: 'dash-folder', title: folderTitle };
  const folderSearch = listPath + '?type=dash-folder&query=Platform%20%26%20%C3%89quipe&limit=1000';
  const namedList = listPath + '?type=dash-db&folderUIDs=platform-folder&tag=infra&limit=3';
  const numericList = listPath + '?type=dash-db&folderIds=23';
  const summary = { id: 12, uid: 'service_health', type: 'dash-db', title: 'Service Health',
    folderId: 23, folderUid: folder.uid, folderTitle, url: '/d/service_health/service-health', tags: ['infra'] };
  const detail = {
    dashboard: { uid: 'service_health', title: 'Service Health', panels: [{ id: 1, title: 'Latency' }],
      templating: { list: [{ name: 'region' }] } },
    meta: { folderUid: folder.uid, canSave: false }
  };
  const globals = ['chrome', 'fetch', 'location', 'FsbRecipeIndex', 'FsbConsentPolicyStore'];
  const previous = Object.fromEntries(globals.map(name => [name, globalThis[name]]));

  async function run(slug, args, replies, {
    selectedOrigin = origin, tabOrigin = selectedOrigin, pageOrigin = selectedOrigin, changeStack = false, mode = 'auto'
  } = {}) {
    const calls = [];
    const worlds = [];
    globalThis.location = new URL(pageOrigin + '/dashboards');
    globalThis.FsbConsentPolicyStore = {
      readPolicies: async () => ({}), getConsentForOrigin: () => ({ mode })
    };
    globalThis.chrome = {
      tabs: { get: async id => {
        assert.equal(id, tabId);
        return { id, url: tabOrigin + '/dashboards' };
      } },
      scripting: { executeScript: async ({ world, target, func, args: scriptArgs }) => {
        assert.deepEqual(target, { tabId });
        worlds.push(world);
        return [{ result: await func(...structuredClone(scriptArgs)) }];
      } }
    };
    globalThis.fetch = async (url, init) => {
      const { method, credentials, mode, redirect, headers, body } = init;
      calls.push({ url, method, credentials, mode, redirect, headers, body });
      const reply = replies.get(url.slice(selectedOrigin.length));
      assert.ok(url.startsWith(selectedOrigin + '/api/') && reply, url);
      if (changeStack) tabOrigin = otherStack;
      const response = new Response(reply.body ?? JSON.stringify(reply.data), {
        status: reply.status ?? 200, headers: { 'Content-Type': 'application/json', ...reply.headers }
      });
      Object.defineProperty(response, 'url', { value: reply.url ?? url });
      return response;
    };

    const result = await invoke(slug, args, { origin: selectedOrigin, tabId, url: selectedOrigin + '/dashboards' });
    for (const request of calls) {
      assert.deepEqual(request, {
        url: request.url, method: 'GET', credentials: 'include', mode: 'same-origin', redirect: 'manual',
        headers: { Accept: 'application/json' }, body: undefined
      });
    }
    assert.ok(worlds.every(world => world === 'ISOLATED'));
    return { result, urls: calls.map(request => request.url) };
  }

  try {
    globalThis.FsbRecipeIndex = { ...bundle, migration };
    catalog.seedHeadHandlers();
    for (const enabled of [true, false]) {
      cohort.enabled = enabled;
      const tier = enabled ? 'T1b' : 'T1a';
      const read = await run(dashboardSlug, { uid: summary.uid }, new Map([[dashboardPath, {
        data: { ...detail, other: 'fixture-private-envelope' }
      }]]), { selectedOrigin: otherStack });
      assert.equal(read.result.tier, tier, JSON.stringify(read.result));
      assert.deepEqual(read.result.data, detail);
      assert.equal(read.result.text, undefined);
      assert.deepEqual(read.urls, [otherStack + dashboardPath]);

      const named = await run(listSlug, { folder: folderTitle, tag: 'infra', limit: 3 }, new Map([
        [folderSearch, { data: [{ ...folder, uid: 'other-folder', title: folderTitle + ' Archive' }, folder] }],
        [namedList, { data: [{ ...summary, other: 'fixture-private-field' }] }]
      ]));
      assert.equal(named.result.tier, tier, JSON.stringify(named.result));
      assert.deepEqual(named.result.data, { dashboards: [summary] });
      assert.equal(named.result.text, undefined);
      assert.deepEqual(named.urls, [origin + folderSearch, origin + namedList]);

      const numeric = await run(listSlug, { folder: '23' }, new Map([[numericList, { data: [summary] }]]));
      assert.equal(numeric.result.tier, tier);
      assert.deepEqual(numeric.result.data, { dashboards: [summary] });
      assert.deepEqual(numeric.urls, [origin + numericList]);
    }

    cohort.enabled = true;
    const newSchema = { kind: 'Dashboard', apiVersion: 'dashboard.grafana.app/v2',
      metadata: { name: summary.uid }, spec: { elements: {}, layout: {} } };
    const modern = await run(dashboardSlug, { uid: summary.uid }, new Map([[dashboardPath, { data: { dashboard: newSchema } }]]));
    assert.deepEqual(modern.result.data, { dashboard: newSchema });
    const empty = await run(listSlug, {}, new Map([[listPath + '?type=dash-db', { data: [] }]]));
    assert.deepEqual(empty.result.data, { dashboards: [] });
    const absentFolder = await run(listSlug, { folder: folderTitle }, new Map([[folderSearch, { data: [] }]]));
    assert.deepEqual(absentFolder.result.data, { dashboards: [] });
    assert.equal(absentFolder.urls.length, 1);

    const duplicate = await run(listSlug, { folder: folderTitle }, new Map([
      [folderSearch, { data: [folder, { ...folder, uid: 'other-folder' }] }]
    ]));
    assert.equal(duplicate.result.reason, 'grafana-folder-title-ambiguous');
    assert.equal(duplicate.urls.length, 1);
    const misplaced = await run(listSlug, { folder: '23' }, new Map([[numericList, { data: [{ ...summary, folderId: 99 }] }]]));
    assert.equal(misplaced.result.reason, 'grafana-dashboard-search-scope-mismatch');
    assert.equal(misplaced.result.data, undefined);
    const switched = await run(listSlug, { folder: folderTitle }, new Map([[folderSearch, { data: [folder] }]]), { changeStack: true });
    assert.equal(switched.result.code, 'RECIPE_ORIGIN_MISMATCH');
    assert.deepEqual(switched.urls, [origin + folderSearch]);

    for (const reply of [
      { data: { dashboard: { uid: 'different-dashboard' } } },
      { data: detail, url: otherStack + dashboardPath },
      { data: detail, status: 302, headers: { Location: '/login' } },
      { data: { message: 'denied' }, status: 403 },
      { body: '<html>Sign in</html>', headers: { 'Content-Type': 'text/html' } },
      { data: { dashboard: { uid: summary.uid, content: 'x'.repeat(4 * 1024 * 1024) } } }
    ]) {
      const denied = await run(dashboardSlug, { uid: summary.uid }, new Map([[dashboardPath, reply]]));
      assert.equal(denied.result.success, false);
      assert.equal(denied.result.data, undefined);
      assert.equal(denied.result.text, undefined);
    }
    for (const options of [{ selectedOrigin: 'https://grafana.com' }, { tabOrigin: otherStack },
      { selectedOrigin: 'https://fixturestack.grafana.net.example.test' }, { pageOrigin: otherStack }, { mode: 'off' }]) {
      const denied = await run(dashboardSlug, { uid: summary.uid }, new Map(), options);
      assert.equal(denied.result.success, false);
      assert.deepEqual(denied.urls, []);
    }
    const invalidUid = await run(dashboardSlug, { uid: '' }, new Map());
    assert.equal(invalidUid.result.code, 'RECIPE_SCHEMA_INVALID');
    assert.deepEqual(invalidUid.urls, []);
    assert.equal((await executeBoundPageRead({ origin, namespace: 'grafana', action: 'delete_dashboard', args: {} }, tabId)).success, false);
  } finally {
    for (const [name, value] of Object.entries(previous)) {
      if (value === undefined) delete globalThis[name];
      else globalThis[name] = value;
    }
  }
});

test('Grafana metrics queries use one matched data source in the selected stack and project time-series frames', async () => {
  await compiler;
  const catalog = require('../extension/utils/capability-catalog.js');
  const { FsbConsentGate, invoke } = require('../extension/utils/capability-router.js');
  const bundle = require('../extension/catalog/recipe-index.generated.js');
  const globals = ['chrome', 'fetch', 'location', 'FsbRecipeIndex', 'FsbConsentPolicyStore'];
  const previous = Object.fromEntries(globals.map(name => [name, globalThis[name]]));
  const slug = 'grafana.query_metrics';
  const origin = 'https://fixturestack.grafana.net';
  const otherStack = 'https://otherstack.grafana.net';
  const tabId = 7;
  const catalogPath = '/api/datasources';
  const queryPath = '/api/ds/query';
  const prom = { uid: 'p_metrics', name: 'Production Metrics', type: 'prometheus', url: 'https://internal.example/' };
  const loki = { uid: 'l_metrics', name: 'Loki & Logs', type: 'loki' };
  const args = { datasource: prom.uid, query: 'rate(http_requests_total{job="api"}[5m])' };
  const fields = [
    { name: 'Time', type: 'time' },
    { name: 'Value', type: 'number', labels: { job: 'api' }, config: { unit: 'reqps' } }
  ];
  const data = { values: [[1760000000000, 1760000060000], [2, null]] };
  const frame = { schema: { refId: 'A', name: 'requests', fields, meta: { unrelated: 'unreturned metadata' } }, data };
  const metricsReply = { results: { A: { status: 200, frames: [frame] } } };
  const withEntities = entities => ({ results: { A: { frames: [{ ...frame, data: { ...data, entities } }] } } });
  const projected = { results: { A: { frames: [{ schema: { refId: 'A', name: 'requests', fields }, data }] } } };

  async function run(input, {
    selectedOrigin = origin, tabOrigin = selectedOrigin, pageOrigin = selectedOrigin, mode = 'auto',
    sources = [prom, loki], response = metricsReply, status = 200, finalUrl, switchOn = ''
  } = {}) {
    const calls = [];
    globalThis.location = new URL(pageOrigin + '/explore');
    globalThis.FsbConsentPolicyStore = { readPolicies: async () => ({}), getConsentForOrigin: () => ({ mode }) };
    globalThis.chrome = {
      tabs: { get: async id => {
        assert.equal(id, tabId);
        return { id, url: tabOrigin + '/explore' };
      } },
      scripting: { executeScript: async ({ world, target, func, args: scriptArgs }) => {
        assert.deepEqual(target, { tabId });
        assert.equal(world, 'ISOLATED');
        return [{ result: await func(...structuredClone(scriptArgs)) }];
      } }
    };
    globalThis.fetch = async (url, init) => {
      const target = new URL(url);
      const { method, credentials, mode, redirect, body, headers } = init;
      const isLookup = target.pathname === catalogPath;
      assert.equal(target.origin, selectedOrigin);
      assert.equal(target.search, '');
      assert.equal(credentials, 'include');
      assert.equal(mode, 'same-origin');
      assert.equal(redirect, 'manual');
      calls.push({ path: target.pathname, method, body: body && JSON.parse(body) });
      assert.deepEqual(headers, isLookup ? { Accept: 'application/json' }
        : { Accept: 'application/json', 'Content-Type': 'application/json' });
      if (switchOn === target.pathname) tabOrigin = otherStack;
      const reply = new Response(JSON.stringify(isLookup ? sources : response), {
        status: isLookup ? 200 : status, headers: { 'Content-Type': 'application/json' }
      });
      Object.defineProperty(reply, 'url', { value: isLookup ? url : finalUrl ?? url });
      return reply;
    };
    const result = await invoke(slug, input, { origin: selectedOrigin, tabId, url: selectedOrigin + '/explore' });
    return { result, calls };
  }

  try {
    require('../extension/catalog/handlers/grafana.js');
    const migration = structuredClone(bundle.migration);
    const cohort = migration.cohorts.find(row => row.id === 'grafana-cloud-metrics');
    globalThis.FsbRecipeIndex = { ...bundle, migration };
    catalog.seedHeadHandlers();
    const entry = catalog.resolve(slug, origin);
    const consent = await FsbConsentGate.evaluate({ slug, origin, entry });
    assert.equal(entry.tier, 'T1b');
    assert.equal(consent.sideEffectClass, 'read');
    assert.equal(interpretRecipe(entry.recipe, args, { trustedProvenance: 'bundled', tabOrigin: origin }).success, true);

    const expectedLookup = { path: catalogPath, method: 'GET', body: undefined };
    for (const enabled of [true, false]) {
      cohort.enabled = enabled;
      const tier = enabled ? 'T1b' : 'T1a';
      const byUid = await run(args);
      assert.equal(byUid.result.tier, tier, JSON.stringify(byUid.result));
      assert.deepEqual(byUid.result.data, projected);
      assert.equal(byUid.result.text, undefined);
      assert.equal(byUid.result.headers, undefined);
      assert.deepEqual(byUid.calls, [expectedLookup, { path: queryPath, method: 'POST', body: {
        from: 'now-1h', to: 'now', queries: [{ refId: 'A', datasource: { uid: prom.uid, type: 'prometheus' },
          expr: args.query, intervalMs: 1000, maxDataPoints: 1000, range: true, instant: false, format: 'time_series' }]
      } }]);

      const query = 'count_over_time({job="api"} |= "DELETE; audit" [5m])';
      const byName = await run({ datasource: loki.name, query, from: '2026-12-27T20:00:00-06:00', to: 'now-5m/m' });
      assert.equal(byName.result.tier, tier);
      assert.deepEqual(byName.result.data, projected);
      assert.deepEqual(byName.calls, [expectedLookup, { path: queryPath, method: 'POST', body: {
        from: String(Date.parse('2026-12-28T02:00:00Z')), to: 'now-5m/m', queries: [{ refId: 'A',
          datasource: { uid: loki.uid, type: 'loki' }, expr: query, intervalMs: 1000, maxDataPoints: 1000,
          queryType: 'range', maxLines: 1000 }]
      } }]);
    }
    assert.equal(catalog.resolve('grafana.get_dashboard', origin).tier, 'T1b');
    cohort.enabled = true;

    // JSON has no NaN or infinity. Grafana sends null and names the rows, so without them the value reads as "no data".
    const special = await run(args, { response: withEntities([null, { NaN: [1], Inf: [], NegInf: [0], Undef: [1], other: [1] }]) });
    assert.deepEqual(special.result.data.results.A.frames[0].data,
      { ...data, entities: [null, { NaN: [1], Inf: [], NegInf: [0], Undef: [1] }] });
    const plain = await run(args, { response: withEntities(null) });
    assert.deepEqual(plain.result.data, projected);
    const empty = await run(args, { response: { results: { A: { frames: [] } } } });
    assert.deepEqual(empty.result.data, { results: { A: { frames: [] } } });
    for (const [sources, reason] of [
      [[], 'grafana-datasource-unresolved'],
      [[prom, { ...loki, name: prom.uid }], 'grafana-datasource-unresolved'],
      [[{ ...prom, type: 'mysql' }], 'grafana-metrics-datasource-unsupported'],
      [new Array(5000).fill(prom), 'grafana-datasource-list-inconclusive']
    ]) {
      const rejected = await run(args, { sources });
      assert.equal(rejected.result.reason, reason);
      assert.deepEqual(rejected.calls, [expectedLookup]);
      assert.equal(rejected.result.data, undefined);
    }
    for (const input of [{ ...args, from: 'bad time' }, { ...args, from: '2026-02-30' }, { ...args, from: '2000', to: '1000' },
      { ...args, query: 'DROP TABLE dashboards' }, { ...args, origin: otherStack }]) {
      const rejected = await run(input);
      assert.equal(rejected.result.success, false);
      assert.deepEqual(rejected.calls, []);
    }
    for (const options of [
      { response: { results: { B: { frames: [frame] } } } },
      { response: { results: { A: { frames: [frame], error: 'unreturned plugin error' } } } },
      { response: { results: { A: { frames: [{ ...frame, data: { values: [[1, 2], [3]] } }] } } } },
      ...[[null], {}, [null, 'NaN'], [null, { NaN: [2] }], [null, { Inf: [-1] }], [null, { NaN: ['1'] }], [null, { NaN: 1 }]]
        .map(entities => ({ response: withEntities(entities) })),
      { finalUrl: otherStack + queryPath }, { status: 302 }, { status: 403 },
      { response: { ...metricsReply, unrelated: 'x'.repeat(4 * 1024 * 1024) } }, { switchOn: queryPath }
    ]) {
      const rejected = await run(args, options);
      assert.equal(rejected.result.success, false);
      assert.equal(rejected.result.data, undefined);
      assert.equal(rejected.result.text, undefined);
      assert.equal(rejected.calls.length, 2);
    }
    const switched = await run(args, { switchOn: catalogPath });
    assert.equal(switched.result.code, 'RECIPE_ORIGIN_MISMATCH');
    assert.deepEqual(switched.calls, [expectedLookup]);
    for (const options of [{ mode: 'off' }, { tabOrigin: otherStack }, { pageOrigin: otherStack },
      { selectedOrigin: 'https://grafana.com' }, { selectedOrigin: 'https://fixturestack.grafana.net.example.test' }]) {
      const rejected = await run(args, options);
      assert.equal(rejected.result.success, false);
      assert.deepEqual(rejected.calls, []);
    }
  } finally {
    for (const [name, value] of Object.entries(previous)) {
      if (value === undefined) delete globalThis[name];
      else globalThis[name] = value;
    }
  }
});

test('Page context reads bind the selected document and keep Fiverr drafts in the worker', async () => {
  await compiler;
  const { runInNewContext } = require('node:vm');
  const catalog = require('../extension/utils/capability-catalog.js');
  const { invoke } = require('../extension/utils/capability-router.js');
  const bundle = require('../extension/catalog/recipe-index.generated.js');
  require('../extension/catalog/handlers/aws.js');
  require('../catalog/handlers/ebay.js');
  require('../catalog/handlers/facebook.js');
  require('../extension/catalog/handlers/fiverr.js');
  require('../catalog/handlers/gemini.js');
  require('../catalog/handlers/homedepot.js');
  const migration = structuredClone(bundle.migration);
  const cohorts = migration.cohorts.filter(row =>
    ['aws-console-metadata', 'ebay-reads', 'facebook-marketplace-reads', 'fiverr-reads',
      'gemini-page-context', 'homedepot-page-context'].includes(row.id));
  assert.equal(cohorts.length, 6);
  const aws = 'https://console.aws.amazon.com';
  const regional = 'https://us-west-2.console.aws.amazon.com';
  const fiverr = 'https://www.fiverr.com';
  const ebay = 'https://www.ebay.com';
  const facebook = 'https://www.facebook.com';
  const identity = 'aws.get_current_user';
  const regions = 'aws.list_regions';
  const context = 'fiverr.get_current_page_context';
  const draft = 'fiverr.draft_message';
  const tabId = 7;
  const session = {
    accountId: '123456789012', displayName: 'Fixture Operator',
    sessionARN: 'arn:aws:sts::123456789012:assumed-role/Engineering/Fixture',
    infrastructureRegion: 'us-east-1', signinType: 'federated', extra: 'fixture-private-session'
  };
  const regionRows = [
    { id: 'us-east-1', name: 'US East', location: 'N. Virginia', optIn: false, extra: 'fixture-private-region' },
    { region: 'ap-east-1', name: 'Asia Pacific', geography: 'Hong Kong', optInStatus: 'opted-in' }
  ];
  const metadata = {
    'awsc-session-data': JSON.stringify(session),
    'awsc-mezz-region': 'us-west-2',
    'awsc-mezz-data': JSON.stringify({ regions: regionRows, extra: 'fixture-private-services' })
  };
  const initialData = {
    FiverrContext: { userId: 42, currency: 'EUR', countryCode: 'FR', locale: 'fr-FR', isPro: true,
      extra: 'fixture-private-account' },
    UserActivationMessage: { username: 'fixture_buyer' },
    FloatingChat: { currentUsername: 'fixture_alternate' }
  };
  const saved = Object.fromEntries(['chrome', 'fetch', 'FsbRecipeIndex', 'FsbConsentPolicyStore']
    .map(name => [name, globalThis[name]]));

  async function run(slug, args = {}, options = {}) {
    const isAws = slug.startsWith('aws.');
    const origin = options.origin ?? (isAws ? regional : fiverr);
    const path = options.path ?? (isAws ? '/console/home?region=us-west-2' : '/inbox/fixture?context=fixture-private-query');
    const tabUrl = options.tabUrl ?? origin + path + '#fixture-private-fragment';
    const location = new URL(options.loadedUrl ?? tabUrl);
    const meta = options.metadata ?? metadata;
    const pageReads = [];
    const injections = [];
    const networkAttempts = [];
    const noNetwork = (...input) => {
      networkAttempts.push(input[0]);
      throw new Error('Unexpected network call from page read');
    };
    globalThis.fetch = noNetwork;
    globalThis.FsbConsentPolicyStore = {
      readPolicies: async () => ({}), getConsentForOrigin: () => ({ mode: options.mode ?? 'auto' })
    };
    globalThis.chrome = {
      tabs: { get: async id => ({ id, url: tabUrl }) },
      scripting: { executeScript: async ({ world, target, func, args: [request] }) => {
        const page = {
          title: 'Fixture inbox',
          head: { querySelector: selector => {
            pageReads.push(selector);
            const name = /^meta\[name="([^"]+)"\]$/.exec(selector)?.[1];
            return Object.hasOwn(meta, name) ? { content: meta[name] } : null;
          } }
        };
        const result = structuredClone(runInNewContext('(' + func.toString() + ')(request)', {
          location, URL, request: structuredClone(request), document: page, fetch: noNetwork,
          get GHpre() {
            pageReads.push('GHpre');
            return options.ebayProfile;
          },
          get WIZ_global_data() {
            pageReads.push('WIZ_global_data');
            return options.geminiIdentity;
          },
          get __EXPERIENCE_CONTEXT__() {
            pageReads.push('__EXPERIENCE_CONTEXT__');
            return options.storeContext;
          },
          require: name => {
            pageReads.push(name);
            assert.equal(name, 'CurrentUserInitialData');
            return options.facebookProfile;
          },
          get initialData() {
            pageReads.push('initialData');
            return options.state ?? initialData;
          }
        }, { timeout: 1000 }));
        injections.push({ world, target, request, result });
        assert.doesNotMatch(JSON.stringify(result), /fixture-private-/);
        return [{ result }];
      } }
    };
    const result = await invoke(slug, args, { origin, tabId, url: origin + path });
    assert.deepEqual(networkAttempts, []);
    assert.doesNotMatch(JSON.stringify(result), /fixture-private-/);
    return { result, injections, pageReads };
  }

  try {
    globalThis.FsbRecipeIndex = { ...bundle, migration };
    catalog.seedHeadHandlers();
    for (const enabled of [true, false]) {
      for (const cohort of cohorts) cohort.enabled = enabled;
      const tier = enabled ? 'T1b' : 'T1a';
      for (const [slug, origin, path, state, readField, expected] of [
        ['gemini.get_current_user', 'https://gemini.google.com', '/u/1/app/fixture?authuser=1',
          { geminiIdentity: { oPEP7c: 'viewer@example.test', S06Grb: 'viewer-id', extra: 'fixture-private-google' } },
          'WIZ_global_data', { user: { email: 'viewer@example.test', user_id: 'viewer-id' } }],
        ['homedepot.get_store_context', 'https://www.homedepot.com', '/p/fixture',
          { storeContext: { store: { storeId: 121, storeName: 'Fixture Store', storeZip: '02108' },
            deliveryZip: '02109', extra: 'fixture-private-store' } },
          '__EXPERIENCE_CONTEXT__', { store_id: '121', store_name: 'Fixture Store', store_zip: '02108', delivery_zip: '02109' }]
      ]) {
        const options = { origin, path, ...state };
        const selected = await run(slug, {}, options);
        assert.equal(selected.result.tier, tier, JSON.stringify(selected.result));
        assert.deepEqual(selected.result.data, expected);
        assert.deepEqual(selected.pageReads, [readField]);
        assert.equal(selected.injections[0].world, 'MAIN');
        const missing = await run(slug, {}, { origin, path });
        assert.equal(missing.result.code, 'RECIPE_DOM_FALLBACK_PENDING');
        const moved = await run(slug, {}, { ...options, loadedUrl: origin + path + (path.includes('?') ? '&changed=true' : '?changed=true') });
        assert.equal(moved.result.code, 'RECIPE_ORIGIN_MISMATCH');
        assert.deepEqual(moved.pageReads, []);
        const blocked = await run(slug, {}, { ...options, mode: 'off' });
        assert.equal(blocked.result.success, false);
        assert.deepEqual(blocked.injections, []);
      }
      for (const entry of [
        {
          origin: ebay, slug: 'ebay.get_current_user',
          fixture: { ebayProfile: { userId: 'fixture-buyer', fn: 'Fixture', extra: 'fixture-private-ebay' } },
          reads: ['GHpre'], user: { user_id: 'fixture-buyer', first_name: 'Fixture' }
        },
        {
          origin: facebook, slug: 'facebook.get_current_user',
          fixture: { facebookProfile: { USER_ID: '9007199254740999', NAME: 'Fixture User', extra: 'fixture-private-facebook' } },
          reads: ['CurrentUserInitialData'], user: { id: '9007199254740999', name: 'Fixture User', short_name: 'Fixture' }
        }
      ]) {
        const options = { origin: entry.origin, ...entry.fixture };
        const read = await run(entry.slug, {}, options);
        assert.equal(read.result.tier, tier, JSON.stringify(read.result));
        assert.deepEqual(read.result.data, { user: entry.user });
        assert.deepEqual(read.pageReads, entry.reads);
        assert.equal(read.injections[0].world, 'MAIN');
        const changed = await run(entry.slug, {}, { ...options, loadedUrl: entry.origin + '/different-page' });
        assert.equal(changed.result.code, 'RECIPE_ORIGIN_MISMATCH');
        assert.deepEqual(changed.pageReads, []);
        const blocked = await run(entry.slug, {}, { ...options, mode: 'off' });
        assert.deepEqual(blocked.injections, []);
        assert.equal(blocked.result.success, false);
        const missing = await run(entry.slug, {}, { origin: entry.origin, facebookProfile: { USER_ID: '0', NAME: 'Guest' } });
        assert.equal(missing.result.code, 'RECIPE_DOM_FALLBACK_PENDING');
        assert.equal(missing.result.data, undefined);
      }
      for (const origin of [aws, regional, 'https://global.console.aws.amazon.com']) {
        const user = await run(identity, {}, { origin });
        assert.equal(user.result.tier, tier, JSON.stringify(user.result));
        assert.deepEqual(user.result.data.user, {
          account_id: session.accountId, username: session.displayName, arn: '', session_arn: session.sessionARN,
          region: 'us-west-2', signin_type: 'federated'
        });
        assert.deepEqual(user.pageReads, ['meta[name="awsc-session-data"]', 'meta[name="awsc-mezz-region"]']);
        assert.equal(user.injections.length, 1);
        assert.equal(user.injections[0].world, 'ISOLATED');
        assert.deepEqual(user.injections[0].target, { tabId });
        assert.equal(user.injections[0].request.tabUrl, origin + '/console/home?region=us-west-2');
      }
      const list = await run(regions);
      assert.equal(list.result.tier, tier);
      assert.equal(list.injections[0].world, 'ISOLATED');
      assert.deepEqual(list.result.data, { current_region: 'us-west-2', regions: [
        { id: 'us-east-1', name: 'US East', location: 'N. Virginia', opt_in: false },
        { id: 'ap-east-1', name: 'Asia Pacific', location: 'Hong Kong', opt_in: true }
      ] });
      assert.deepEqual(list.pageReads, ['meta[name="awsc-mezz-data"]', 'meta[name="awsc-mezz-region"]']);

      const viewer = await run(context);
      assert.equal(viewer.result.tier, tier);
      assert.deepEqual(viewer.result.data, {
        username: 'fixture_buyer', user_id: 42, currency: 'EUR', country_code: 'FR', locale: 'fr-FR', is_pro: true,
        current_url: fiverr + '/inbox/fixture', page_title: 'Fixture inbox'
      });
      assert.equal(viewer.injections[0].world, 'MAIN');
      assert.deepEqual(viewer.injections[0].target, { tabId });

      const preview = await run(draft, { recipient_username: ' @fixture_seller ', body: '  Draft text  ' });
      assert.equal(preview.result.tier, tier);
      assert.deepEqual(preview.result.data, {
        from: 'fixture_buyer', recipient_username: 'fixture_seller', body: 'Draft text',
        char_count: 10, ready_to_send: true
      });
      assert.deepEqual(preview.injections[0].request.args, {});
      assert.deepEqual(preview.injections[0].result.data, { username: 'fixture_buyer' });

      for (const [slug, options] of [
        [identity, { origin: regional + '.example.test' }],
        [identity, { origin: 'https://signin.aws.amazon.com' }],
        [identity, { tabUrl: aws + '/console/home' }],
        [identity, { mode: 'off' }],
        [context, { origin: 'https://fiverr.com' }],
        [context, { mode: 'off' }]
      ]) {
        const denied = await run(slug, {}, options);
        assert.equal(denied.result.success, false);
        assert.deepEqual(denied.injections, []);
      }
    }

    for (const cohort of cohorts) cohort.enabled = true;
    const switched = await run(identity, {}, { loadedUrl: regional + '/console/home?region=us-east-1' });
    assert.equal(switched.result.code, 'RECIPE_ORIGIN_MISMATCH');
    assert.deepEqual(switched.pageReads, []);
    const navigated = await run(context, {}, { loadedUrl: 'https://other.example/inbox/fixture' });
    assert.equal(navigated.result.code, 'RECIPE_ORIGIN_MISMATCH');
    assert.deepEqual(navigated.pageReads, []);
    for (const [slug, input] of [
      [identity, { 'awsc-session-data': '{' }],
      [identity, { 'awsc-session-data': JSON.stringify({ ...session, accountId: '999999999999' }) }],
      [regions, { 'awsc-mezz-data': JSON.stringify({ regions: [regionRows[0], regionRows[0]] }) }],
      [regions, { 'awsc-mezz-data': JSON.stringify({ regions: [] }) }]
    ]) {
      const denied = await run(slug, {}, { metadata: input });
      assert.equal(denied.result.code, 'RECIPE_DOM_FALLBACK_PENDING');
      assert.equal(denied.result.data, undefined);
    }
    const fallbackRegion = await run(identity, {}, { metadata: { 'awsc-session-data': JSON.stringify(session) } });
    assert.equal(fallbackRegion.result.data.user.region, session.infrastructureRegion);

    const signedOut = await run(context, {}, { state: { ...initialData, FiverrContext: { userId: 0 } } });
    assert.equal(signedOut.result.reason, 'fiverr-auth-context-missing');
    const switchedUser = await run(context, {}, { state: {
      FiverrContext: { userId: '51', country_code: 'GB' },
      FloatingChat: { currentUsername: 'switched_user' }
    } });
    assert.equal(switchedUser.result.data.user_id, 51);
    assert.equal(switchedUser.result.data.username, 'switched_user');
    assert.equal(switchedUser.result.data.currency, 'USD');
    assert.equal(switchedUser.result.data.country_code, 'GB');
    const unknownSender = await run(draft, { recipient_username: 'seller', body: 'Preview' }, {
      state: { FiverrContext: { userId: 51 } }
    });
    assert.equal(unknownSender.result.reason, 'fiverr-draft-sender-unavailable');
    for (const args of [{ recipient_username: 'buyer/seller', body: 'Preview' }, { recipient_username: 'seller', body: '   ' }]) {
      const denied = await run(draft, args);
      assert.equal(denied.result.code, 'RECIPE_SCHEMA_INVALID');
      assert.deepEqual(denied.injections, []);
    }

    const awsRecipe = catalog.resolve(identity, aws).recipe;
    const options = { trustedProvenance: 'bundled', tabOrigin: regional };
    assert.equal(interpretRecipe({ ...awsRecipe, id: 'aws.list_instances', pageRead: {
      namespace: 'aws', action: 'list_instances'
    } }, {}, options).success, false);
    const fiverrRecipe = catalog.resolve(context, fiverr).recipe;
    assert.equal(interpretRecipe({ ...fiverrRecipe, id: 'fiverr.send_message', pageRead: {
      namespace: 'fiverr', action: 'send_message'
    } }, {}, { ...options, tabOrigin: fiverr }).success, false);
    assert.equal(catalog.resolve('fiverr.send_message', fiverr).tier, 'T1a');
  } finally {
    for (const [name, value] of Object.entries(saved)) {
      if (value === undefined) delete globalThis[name];
      else globalThis[name] = value;
    }
  }
});

test('each page-read recipe preserves its existing bound action and result', async () => {
  const { compilePageReadCandidate } = await compiler;
  const { pageReadCohortCases } = await cohortGuide;
  const migration = require('../catalog/recipe-migration.json');
  const operations = new Set(migration.cohorts.flatMap(cohort => cohort.operations));
  for (const { slug, handler, sampleArgs, tabOrigin } of pageReadCohortCases()) {
    assert.ok(operations.has(slug));
    const recipe = require('../catalog/recipes/cohorts/' + slug + '.json');
    const result = await compilePageReadCandidate(slug, handler, sampleArgs, tabOrigin);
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

test('packaged Maps place details project initialization state from the reviewed GET', async () => {
  const { compileDocumentReadCandidate } = await compiler;
  const slug = 'gmaps.get_place_details';
  const handler = require('../catalog/handlers/gmaps.js')[slug];
  const catalog = require('../extension/utils/capability-catalog.js');
  const { invoke } = require('../extension/utils/capability-router.js');
  const bundle = require('../extension/catalog/recipe-index.generated.js');
  const migration = structuredClone(bundle.migration);
  const before = globalThis.FsbRecipeIndex;
  try {
    globalThis.FsbRecipeIndex = { ...bundle, migration };
    catalog.seedHeadHandlers();
    const entry = catalog.resolve(slug, handler.origin);
    assert.equal(entry.tier, 'T1b');
    assert.equal(entry.legacyHandler.handler.sideEffectClass, 'read');
    const compile = await compileDocumentReadCandidate(slug, handler);
    assert.equal(compile.status, 'candidate', compile.reason);
    assert.deepEqual(compile.recipe, entry.recipe);

    const args = { query: 'Café & tea / Fixture' };
    const embedded = JSON.stringify([['0xabc:0x123', 'Fixture Café',
      [[0, -85.75, 38.25]], [null, null, 38.26, -85.76], 'unreturned synthetic place metadata'
    ]]);
    const document = state => '<script>window.APP_INITIALIZATION_STATE = ' + JSON.stringify(state) + '; window.flags = {};</script>';
    const page = { body: document([null, null, null, [embedded]]), headers: { 'Content-Type': 'text/html' },
      tabPath: '/maps/@38.25,-85.75,14z', invoke };
    const { migrated, request } = await replayPair(entry.recipe, entry.legacyHandler.handler, args, null, handler.origin, page);
    const placeUrl = handler.origin + '/maps/place/' + encodeURIComponent(args.query);
    assert.equal(request.url, placeUrl + '?authuser=0&hl=en&gl=us&entry=ttu');
    assert.equal(request.headers.accept, handler.documentRead.accept);
    assert.equal(request.redirect, 'manual');
    assert.equal(migrated.tier, 'T1b');
    assert.equal(migrated.text, undefined);
    assert.deepEqual(migrated.data, { place: {
      name: 'Fixture Café', place_id: '0xabc:0x123', address: '', lat: 38.26, lng: -85.76, rating: 0,
      review_count: 0, phone: '', website: '', type: '', price_level: '', hours: [], url: placeUrl
    } });

    const defaults = await replayPair(entry.recipe, entry.legacyHandler.handler, args, null, handler.origin,
      { ...page, body: document([null, null, null, []]) });
    assert.deepEqual(defaults.migrated.data.place, { ...migrated.data.place, name: args.query, place_id: '', lat: 0, lng: 0 });

    const malformed = await replayPair(entry.recipe, entry.legacyHandler.handler, args, null, handler.origin,
      { ...page, body: '<html>No initialization state</html>' });
    assert.equal(malformed.migrated.success, false);
    assert.equal(malformed.migrated.data, undefined);
    const denied = await replayPair(entry.recipe, entry.legacyHandler.handler, args, null, handler.origin,
      { ...page, status: 401 });
    assert.equal(denied.migrated.code, 'RECIPE_LOGGED_OUT');
    assert.equal(denied.migrated.data, undefined);
    const redirected = await replayPair(entry.recipe, entry.legacyHandler.handler, args, null, handler.origin,
      { ...page, status: 302, headers: { Location: 'https://denied.example/maps' } });
    assert.equal(redirected.migrated.success, false);
    assert.equal(redirected.migrated.data, undefined);
    const options = { trustedProvenance: 'bundled', tabOrigin: handler.origin };
    assert.equal(interpretRecipe(entry.recipe, { query: '..' }, options).success, false);
    assert.equal(interpretRecipe(entry.recipe, { ...args, authuser: '1' }, options).success, false);
    assert.equal(interpretRecipe(entry.recipe, args, { ...options, tabOrigin: 'https://denied.example' }).success, false);

    migration.cohorts.find(cohort => cohort.id === 'gmaps-document-reads').enabled = false;
    assert.equal(catalog.resolve(slug, handler.origin).tier, 'T1a');
  } finally {
    if (before === undefined) delete globalThis.FsbRecipeIndex;
    else globalThis.FsbRecipeIndex = before;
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
    // The body of an HTTP error misses the projection too. Its status is the cause.
    for (const [status, code, retryAfterMs] of [[401, 'RECIPE_LOGGED_OUT'], [403, 'RECIPE_FORBIDDEN'],
      [429, 'RECIPE_RATE_LIMITED', 30000], [500, 'RECIPE_HTTP_5XX', 30000]]) {
      globalThis.FsbCapabilityFetch = { executeBoundSpec: async () => ({
        success: true, status, data: { error: 'fixture' }, projectionMiss: true, headers: { 'retry-after': '30' }
      }) };
      const refused = await invoke(recipe.id, {}, { origin: recipe.origin, tabId: 1 });
      assert.deepEqual([refused.code, refused.status, refused.retryAfterMs], [code, status, retryAfterMs]);
    }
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

test('New Relic pins scoped NerdGraph reads and preserves raw data and cursors through the packaged router', async () => {
  const { compileGraphqlReadCandidate, sampleReadArguments } = await compiler;
  const { newRelicCohortCases } = await cohortGuide;
  const catalog = require('../extension/utils/capability-catalog.js');
  const { FsbConsentGate, invoke } = require('../extension/utils/capability-router.js');
  const origin = 'https://one.newrelic.com';
  const previous = {
    FsbRecipeIndex: globalThis.FsbRecipeIndex,
    FsbConsentPolicyStore: globalThis.FsbConsentPolicyStore,
    chrome: globalThis.chrome
  };
  const cursorContainers = {
    'newrelic.list_dashboards': data => data.actor.entitySearch.results,
    'newrelic.search_entities': data => data.actor.entitySearch.results,
    'newrelic.list_alert_policies': data => data.actor.account.alerts.policiesSearch,
    'newrelic.list_nrql_conditions': data => data.actor.account.alerts.nrqlConditionsSearch
  };
  try {
    catalog.seedHeadHandlers();
    const bundle = require('../extension/catalog/recipe-index.generated.js');
    globalThis.FsbRecipeIndex = bundle;
    for (const { slug, handler, payloads } of newRelicCohortCases()) {
      const entry = catalog.resolve(slug, origin);
      assert.equal(entry.tier, 'T1b', slug);
      assert.equal(entry.postRead, true, slug);
      assert.equal(entry.legacyHandler.handler, handler, slug);
      assert.deepEqual((await compileGraphqlReadCandidate(slug, handler)).recipe, entry.recipe, slug);
      const consent = await FsbConsentGate.evaluate({ slug, origin, entry });
      assert.equal(consent.method, 'POST', slug);
      assert.equal(consent.sideEffectClass, 'read', slug);

      for (const args of sampleReadArguments(handler.params)) {
        for (const payload of payloads) {
          const { request, migrated } = await replayPair(entry.recipe, handler, args, payload, origin, { invoke });
          assert.equal(migrated.tier, 'T1b', slug);
          assert.equal(migrated.text, undefined, slug);
          assert.equal(request.url, origin + '/graphql', slug);
          assert.equal(request.redirect, 'manual', slug);
        }
      }

      const minimalArgs = sampleReadArguments(handler.params)[2];
      const cursorContainer = cursorContainers[slug];
      if (cursorContainer) {
        const firstPage = structuredClone(payloads[0]);
        cursorContainer(firstPage.data).nextCursor = 'fixture+page/2=';
        const nextPage = structuredClone(payloads[1]);
        const args = slug === 'newrelic.list_nrql_conditions' ? { ...minimalArgs, policy_id: '21' }
          : slug === 'newrelic.search_entities' ? { ...minimalArgs, query: "name LIKE 'fixture' AND domain = 'APM'" }
          : minimalArgs;
        const first = await replayPair(entry.recipe, handler, args, firstPage, origin, { invoke });
        const replyCursor = cursorContainer(first.migrated.data).nextCursor;
        const firstVariables = JSON.parse(first.request.body).variables;
        assert.equal(firstVariables.cursor, undefined, slug);
        const next = await replayPair(entry.recipe, handler, { ...args, cursor: replyCursor }, nextPage, origin, { invoke });
        assert.equal(cursorContainer(next.migrated.data).nextCursor, null, slug);
        assert.deepEqual(JSON.parse(next.request.body).variables, { ...firstVariables, cursor: replyCursor }, slug);
      }

      const denied = { errors: [{ message: 'FORBIDDEN fixture' }] };
      const failure = await replayPair(entry.recipe, handler, minimalArgs, denied, origin, { invoke });
      assert.equal(failure.migrated.code, 'RECIPE_RESPONSE_SHAPE_INVALID', slug);
      assert.equal(failure.migrated.data, undefined, slug);
      const forbidden = await replayPair(entry.recipe, handler, minimalArgs, denied, origin, { invoke, status: 403 });
      assert.equal(forbidden.migrated.code, 'RECIPE_FORBIDDEN', slug);
      assert.equal(forbidden.migrated.data, undefined, slug);
      await replayPair(entry.recipe, handler, minimalArgs, { ...payloads[0], ...denied }, origin,
        { invoke, rejectPartialGraphqlData: true });
      // An unknown ID or a refused query is an error of that call. The read stays available.
      const next = await replayPair(entry.recipe, handler, minimalArgs, payloads[0], origin, { invoke });
      assert.equal(next.migrated.tier, 'T1b', slug);
    }

    const slug = 'newrelic.get_dashboard';
    const recipe = catalog.resolve(slug, origin).recipe;
    const opts = { trustedProvenance: 'bundled', tabOrigin: origin };
    const args = { guid: 'fixture-dashboard' };
    for (const change of [
      r => { r.request.graphql.query = 'query GetDashboard { actor { user { id } } }'; },
      r => { r.request.graphql.variables.guid = 'fixture-different-guid'; },
      r => { r.request.header['newrelic-requesting-services'] = 'fixture'; },
      r => { r.params.properties.guid.default = 'fixture-other'; },
      r => { r.endpoint = '/other'; },
      r => { r.extract = '@'; }
    ]) {
      const changed = structuredClone(recipe);
      change(changed);
      assert.equal(catalog.isReviewedPostRead(changed), false);
      assert.equal(interpretRecipe(changed, args, opts).success, false);
    }

    const tabId = 7;
    globalThis.chrome = {
      tabs: { get: async id => {
        assert.equal(id, tabId);
        return { id, url: 'https://one.newrelic.com.fixture.example/dashboard' };
      } },
      scripting: { executeScript: async () => assert.fail('The denied tab must not execute scripts') }
    };
    const changedTab = await invoke(slug, args, { origin, tabId });
    assert.equal(changedTab.code, 'RECIPE_ORIGIN_MISMATCH');
    globalThis.FsbConsentPolicyStore = {
      readPolicies: async () => ({}),
      getConsentForOrigin: (_policies, currentOrigin) => {
        assert.equal(currentOrigin, origin);
        return { mode: 'off' };
      }
    };
    assert.equal((await invoke(slug, args, { origin, tabId })).code, 'RECIPE_CONSENT_REQUIRED');

    const migration = structuredClone(bundle.migration);
    migration.cohorts.find(cohort => cohort.id === 'newrelic-reads').enabled = false;
    globalThis.FsbRecipeIndex = { ...bundle, migration };
    for (const { slug, handler } of newRelicCohortCases()) {
      const entry = catalog.resolve(slug, origin);
      assert.equal(entry.tier, 'T1a', slug);
      assert.equal(entry.handler, handler, slug);
    }
    assert.equal(catalog.resolve('newrelic.get_organization', origin).tier, 'T1b');
  } finally {
    for (const [name, value] of Object.entries(previous)) {
      if (value === undefined) delete globalThis[name];
      else globalThis[name] = value;
    }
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
    if (path === dataApi + '123:runReport') return { ...report, metadata: { currencyCode: 'USD', timeZone: 'UTC' } };
    if (path === dataApi + '123:runRealtimeReport') return report;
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

    const dimensionFilter = { andGroup: { expressions: [
      { filter: { fieldName: 'country', inListFilter: { values: ['US', 'CA'], caseSensitive: true } } },
      { notExpression: { filter: { fieldName: 'country', emptyFilter: {} } } }
    ] } };
    const metricFilter = { filter: { fieldName: 'activeUsers',
      betweenFilter: { fromValue: { int64Value: '1' }, toValue: { doubleValue: 10.5 } } } };
    const orderBys = [
      { metric: { metricName: 'activeUsers' }, desc: true },
      { dimension: { dimensionName: 'country', orderType: 'ALPHANUMERIC' } }
    ];
    const reportArgs = {
      property_id: '123', dimensions: ['country'], metrics: ['activeUsers'], start_date: '7daysAgo', end_date: 'today',
      dimension_filter: JSON.stringify(dimensionFilter), metric_filter: JSON.stringify(metricFilter),
      order_by: JSON.stringify(orderBys), limit: 25
    };
    const reportBody = {
      dimensions: [{ name: 'country' }], metrics: [{ name: 'activeUsers' }],
      dateRanges: [{ startDate: '7daysAgo', endDate: 'today' }],
      dimensionFilter, metricFilter, orderBys, limit: '25'
    };
    const reportResult = { ...expectedReport, currency_code: 'USD', time_zone: 'UTC' };
    for (const offset of [0, 25]) {
      await replay('run_report', { ...reportArgs, offset }, reportResult, [
        { path: dataApi + '123:runReport', method: 'POST', body: { ...reportBody, offset: String(offset) } }
      ]);
    }
    const realtimeFilter = { filter: { fieldName: 'activeUsers',
      numericFilter: { operation: 'GREATER_THAN', value: { int64Value: '0' } } } };
    await replay('run_realtime_report', {
      property_id: '123', metrics: ['activeUsers'], metric_filter: JSON.stringify(realtimeFilter)
    }, expectedReport, [
      { path: dataApi + '123:runRealtimeReport', method: 'POST',
        body: { metrics: [{ name: 'activeUsers' }], metricFilter: realtimeFilter, limit: '100' } }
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
    assert.equal((await run('run_report', { ...reportArgs, property_id: '321' })).code, 'RECIPE_ORIGIN_MISMATCH');
    const oversizedFilter = ' '.repeat(65537);
    for (const [changes, reason] of [
      [{ dimension_filter: '{' }, 'ganalytics-dimension-filter-invalid-json'],
      [{ dimension_filter: '{"filter":{"fieldName":"country","unknown":{}}}' }, 'ganalytics-dimension-filter-invalid-shape'],
      [{ dimension_filter: oversizedFilter }, 'request-data-size'],
      [{ metric_filter: '{"filter":{"fieldName":"activeUsers","numericFilter":{"value":{"doubleValue":"not a number"}}}}' },
        'ganalytics-metric-filter-invalid-shape'],
      [{ order_by: '[{"desc":true,"metric":{"metricName":"activeUsers"},"dimension":{"dimensionName":"country"}}]' },
        'ganalytics-order-by-invalid-shape']
    ]) {
      assert.equal((await run('run_report', { ...reportArgs, ...changes })).reason, reason);
    }
    const nestedFilter = Array.from({ length: 64 }).reduce(expression => ({ notExpression: expression }), dimensionFilter);
    assert.equal((await run('run_realtime_report', {
      property_id: '123', metrics: ['activeUsers'], dimension_filter: JSON.stringify(nestedFilter)
    })).reason, 'ganalytics-dimension-filter-invalid-shape');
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
    assert.equal((await run('run_report', reportArgs)).tier, 'T1a');
    assert.equal((await run('run_report', { ...reportArgs, property_id: '321' })).code, 'RECIPE_ORIGIN_MISMATCH');
    assert.equal((await run('run_report', { ...reportArgs, dimension_filter: oversizedFilter })).reason, 'ganalytics-request-too-large');
    assert.deepEqual(calls, [
      { path: dataApi + '123:checkCompatibility', method: 'POST', body: {} },
      { path: dataApi + '123:runReport', method: 'POST', body: reportBody }
    ]);
  } finally {
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) delete globalThis[key];
      else globalThis[key] = value;
    }
  }
});

test('Temporal page reads preserve namespace scope, projections, cursors and the history deadline', async (t) => {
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
  let startHistoryWait;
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
      if (startHistoryWait) {
        return new Promise((_resolve, reject) => {
          init.signal.addEventListener('abort', () => reject(new Error('Fixture history deadline')), { once: true });
          startHistoryWait(init.signal);
        });
      }
      const response = new Response(JSON.stringify(payload), { status: http, headers: { 'content-type': 'application/json' } });
      Object.defineProperty(response, 'url', { value: finalUrl ?? url });
      return response;
    };

    async function replay(action, args, vendorPayload, expectedData, path, base = api) {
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
      const expectedRequest = { url: base + path, method: 'GET', credentials: 'include', redirect: 'manual', mode: 'cors' };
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
    await replay('get_task_queue', { task_queue: 'payments:high' }, {}, {
      pollers: [], rate_limit_per_second: 0, rate_limit_source: ''
    }, '/task-queues/payments%3Ahigh');
    const workflowArgs = { workflow_id: 'fixture-flow', run_id: 'fixture+run' };
    const execution = {
      execution: { workflowId: workflowArgs.workflow_id, runId: workflowArgs.run_id },
      memo: { fields: { note: { data: 'aGVsbG8=' } } }
    };
    const expectedExecution = {
      workflow_id: workflowArgs.workflow_id, run_id: workflowArgs.run_id, type: '', status: '', task_queue: '',
      start_time: '', execution_time: '', close_time: '', history_length: '0', memo: { note: 'hello' },
      parent_workflow_id: '', parent_run_id: '', root_workflow_id: '', root_run_id: ''
    };
    await replay('get_workflow', workflowArgs, { workflowExecutionInfo: execution }, {
      ...expectedExecution, history_size_bytes: '0',
      state_transition_count: '0', first_run_id: '', execution_timeout: '0s', run_timeout: '0s', task_timeout: '10s',
      search_attributes: {}
    }, '/workflows/fixture-flow?execution.runId=fixture%2Brun');
    for (const [id, segment] of [
      ['nightly-report-2026-12-28T00:00:00Z', 'nightly-report-2026-12-28T00%3A00%3A00Z'],
      ['orders/2026/12', 'orders%2F2026%2F12'],
      ['team\\nightly;a=1?b#c', 'team%5Cnightly%3Ba%3D1%3Fb%23c'],
      ['100%..done', '100%25..done']
    ]) {
      await replay('get_schedule', { schedule_id: id }, { schedule: {} }, {
        schedule_id: id, workflow_type: '', workflow_id: '', task_queue: '', spec_summary: '', overlap_policy: '',
        catchup_window: '', paused: false, notes: '', action_count: '0', recent_actions: [], next_action_times: []
      }, '/schedules/' + segment);
      await replay('get_workflow_history', { workflow_id: id }, { history: { events: [] } },
        { events: [], next_page_token: '' }, '/workflows/' + segment + '/history?maximumPageSize=100');
    }

    const query = 'WorkflowType="Fixture & É" AND ExecutionStatus="Running"';
    const filter = 'query=' + encodeURIComponent(query);
    await replay('count_workflows', {}, {}, { count: '0' }, '/workflow-count');
    await replay('count_workflows', { query }, { count: '9007199254740993' },
      { count: '9007199254740993' }, '/workflow-count?' + filter);

    const workflowList = await replay('list_workflows', { query }, { executions: [execution], nextPageToken: cursor },
      { workflows: [expectedExecution], next_page_token: cursor }, '/workflows?' + filter + '&maximumPageSize=100');
    await replay('list_workflows', { query, page_size: 200, next_page_token: workflowList.next_page_token },
      { executions: [] }, { workflows: [], next_page_token: '' },
      '/workflows?' + filter + '&maximumPageSize=200&nextPageToken=fixture%2Bpage%2F%3D');

    const event = {
      eventId: '1', eventType: 'EVENT_TYPE_WORKFLOW_EXECUTION_STARTED', eventTime: '2026-12-16T12:00:00Z',
      workflowExecutionStartedEventAttributes: { taskQueue: { name: 'fixture-queue' } }
    };
    const historyPath = '/workflows/fixture-flow/history';
    const history = await replay('get_workflow_history', { workflow_id: workflowArgs.workflow_id },
      { history: { events: [event] }, nextPageToken: cursor }, {
        events: [{ event_id: event.eventId, event_type: event.eventType, event_time: event.eventTime,
          attributes: event.workflowExecutionStartedEventAttributes }],
        next_page_token: cursor
      }, historyPath + '?maximumPageSize=100');
    await replay('get_workflow_history', { ...workflowArgs, next_page_token: history.next_page_token,
      page_size: 1000, wait_new_event: false }, { history: { events: [] } }, { events: [], next_page_token: '' },
      historyPath + '?execution.runId=fixture%2Brun&maximumPageSize=1000&nextPageToken=fixture%2Bpage%2F%3D&waitNewEvent=false');

    const settings = { Version: 'fixture-version', DisableWriteActions: true, WorkflowPauseDisabled: true,
      Codec: { Endpoint: 'https://unreturned.example/' } };
    const expectedSettings = {
      version: 'fixture-version', disable_write_actions: true, workflow_terminate_disabled: false,
      workflow_cancel_disabled: false, workflow_signal_disabled: false, workflow_reset_disabled: false,
      workflow_pause_disabled: true, start_workflow_disabled: false, batch_actions_disabled: false
    };
    for (const args of [{}, { namespace }]) {
      await replay('get_settings', args, settings, expectedSettings, '/api/v1/settings', namespaceOrigin);
    }

    const slug = 'temporal.list_schedules';
    const settingsSlug = 'temporal.get_settings';
    const historySlug = 'temporal.get_workflow_history';
    const recipe = catalog.resolve(slug, origin).recipe;
    const unreviewed = { ...recipe, id: 'temporal.start_workflow', pageRead: { namespace: 'temporal', action: 'start_workflow' } };
    assert.equal(interpretRecipe(unreviewed, {}, { trustedProvenance: 'bundled', tabOrigin: origin }).code, 'RECIPE_SCHEMA_INVALID');
    assert.equal(interpretRecipe(recipe, {}).code, 'RECIPE_SIGNATURE_INVALID');
    const priorReads = authReads;
    assert.equal((await invoke(slug, { namespace: 'other.acct2' }, context)).code, 'RECIPE_ORIGIN_MISMATCH');
    assert.equal((await invoke(settingsSlug, { namespace: 'other.acct2' }, context)).code, 'RECIPE_ORIGIN_MISMATCH');
    for (const action of ['count_workflows', 'list_workflows', 'get_workflow_history']) {
      const args = action === 'get_workflow_history' ? workflowArgs : {};
      assert.equal((await invoke('temporal.' + action, { ...args, namespace: 'other.acct2' }, context)).code, 'RECIPE_ORIGIN_MISMATCH');
    }
    assert.equal((await invoke(historySlug, { workflow_id: '..' }, context)).code, 'RECIPE_SCHEMA_INVALID');
    assert.equal((await invoke(historySlug, { ...workflowArgs, page_size: 1001 }, context)).code, 'RECIPE_SCHEMA_INVALID');
    assert.equal((await invoke('temporal.count_workflows', { query: 'x'.repeat(16384) }, context)).code, 'RECIPE_SCHEMA_INVALID');
    for (const schedule_id of ['.', '..', 'a/../b', 'a\\..\\b', '../b', 'wrong%2Fsegment', 'wrong%2e%2e', 'wrong%252F', 'wrong\nline', 'wrong\u007f']) {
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
    assert.equal((await invoke(settingsSlug, {}, context)).reason, 'temporal-auth-failed');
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

    t.mock.timers.enable({ apis: ['setTimeout'] });
    try {
      const requestStarted = new Promise(resolve => { startHistoryWait = resolve; });
      const pending = invoke(historySlug, { ...workflowArgs, wait_new_event: true }, context);
      const signal = await Promise.race([requestStarted, pending.then(result => assert.fail(JSON.stringify(result)))]);
      t.mock.timers.tick(24999);
      assert.equal(signal.aborted, false);
      t.mock.timers.tick(1);
      assert.equal((await pending).code, 'RECIPE_TIMEOUT');
      assert.equal(requests.splice(0)[0].url,
        api + historyPath + '?execution.runId=fixture%2Brun&maximumPageSize=100&waitNewEvent=true');
    } finally {
      startHistoryWait = undefined;
      t.mock.timers.reset();
    }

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
    payload = settings;
    const settingsResult = await invoke(settingsSlug, { namespace }, namespaceContext);
    assert.deepEqual(settingsResult.data, expectedSettings);
    assert.equal(settingsResult.tier, 'T1b');
    assert.deepEqual(requests.splice(0), [{
      url: namespaceOrigin + '/api/v1/settings', method: 'GET', credentials: 'include', redirect: 'manual', mode: 'same-origin'
    }]);
    migration.cohorts.find(cohort => cohort.id === 'temporal-page-reads').enabled = false;
    assert.deepEqual(await invoke(settingsSlug, {}, namespaceContext), { ...settingsResult, tier: 'T1a' });
    payload = { history: { events: [] } };
    const historyRollback = await invoke(historySlug, workflowArgs, namespaceContext);
    assert.deepEqual(historyRollback, { success: true, status: 200, data: { events: [], next_page_token: '' }, tier: 'T1a' });
    payload = { schedules: [] };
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

test('Amazon product detail replays the legacy GET and projection through the packaged router', async () => {
  await compiler;
  const catalog = require('../extension/utils/capability-catalog.js');
  const { FsbConsentGate, invoke } = require('../extension/utils/capability-router.js');
  const bundle = require('../extension/catalog/recipe-index.generated.js');
  const saved = {
    FsbRecipeIndex: globalThis.FsbRecipeIndex,
    FsbConsentPolicyStore: globalThis.FsbConsentPolicyStore,
    chrome: globalThis.chrome
  };
  const slug = 'amazon.get_product';
  const origin = 'https://www.amazon.com';
  const args = { product_id: '  b0fixture1  ' };
  const productHtml = '<script type="application/ld+json">' + JSON.stringify({
    '@type': 'Product',
    name: 'Fixture headphones',
    offers: { price: 39.99, priceCurrency: 'USD', availability: 'https://schema.org/InStock' },
    description: 'Fixture description',
    aggregateRating: { ratingValue: 4.2, reviewCount: 17 },
    image: 'https://images.example.test/fixture.jpg',
    extra: 'unreturned field'
  }) + '</script>';
  const plainHtml = '<span id="productTitle">Fixture headphones</span>'
    + '<div id="feature-bullets"><li><span>Fixture feature</span></li></div>'
    + '<div id="availability"><span>In Stock</span></div>'
    + '<span class="a-price"><span class="a-offscreen">$39.99</span></span>'
    + '<img id="landingImage" src="https://images.example.test/fixture.jpg">';
  const html = body => ({ body, headers: { 'Content-Type': 'text/html' }, invoke });

  try {
    const migration = structuredClone(bundle.migration);
    globalThis.FsbRecipeIndex = { ...bundle, migration };
    require('../extension/catalog/handlers/amazon.js');
    catalog.seedHeadHandlers();
    const entry = catalog.resolve(slug, origin);
    assert.equal(entry.tier, 'T1b');
    assert.equal(entry.legacyHandler.tier, 'T1a');
    const { recipe, legacyHandler: { handler } } = entry;
    const consent = await FsbConsentGate.evaluate({ slug, origin, entry });
    assert.equal(consent.method, 'GET');
    assert.equal(consent.sideEffectClass, 'read');

    const run = (body, http = {}) => replayPair(recipe, handler, args, null, origin, { ...html(body), ...http });
    const { request, migrated } = await run(productHtml);
    const url = origin + '/dp/B0FIXTURE1';
    assert.equal(request.url, url);
    assert.equal(request.redirect, 'manual');
    assert.deepEqual(request.headers, { accept: 'text/html' });
    assert.equal(request.method, 'GET');
    assert.equal(request.body, undefined);
    assert.equal(migrated.tier, 'T1b');
    assert.deepEqual(migrated.data, { product: {
      product_id: 'B0FIXTURE1', asin: 'B0FIXTURE1', title: 'Fixture headphones', price: 'USD 39.99',
      availability: 'InStock', description: 'Fixture description', rating: 4.2, review_count: 17,
      image_url: 'https://images.example.test/fixture.jpg', url
    } });
    assert.equal(migrated.text, undefined);
    const plain = (await run(plainHtml)).migrated.data.product;
    assert.equal(plain.availability, 'In Stock');
    assert.deepEqual(plain.bullet_descriptions, ['Fixture feature']);
    // Related products come before the product's own price, and its screen-reader copy can be blank.
    const priceSpan = (classes, hidden, visible) => '<span class="a-price ' + classes + '"><span class="a-offscreen">' + hidden
      + '</span><span aria-hidden="true">' + visible + '</span></span>';
    const relatedPrice = '<div data-asin="B0OTHER001">' + priceSpan('', '$198.00', '$198.00') + '</div>';
    const splitPrice = '<span class="a-price-symbol">$</span><span class="a-price-whole">1,035<span class="a-price-decimal">.</span></span>'
      + '<span class="a-price-fraction">99</span>';
    const listPrice = priceSpan('a-text-price apex-basisprice-value', '$1,239.99', '$1,239.99');
    const scriptedPrice = '<script>var card = \'' + priceSpan('priceToPay', '$1.00', '$1.00') + '\';</script>';
    for (const [markup, price] of [
      [relatedPrice + listPrice + priceSpan('reinventPricePriceToPayMargin priceToPay', ' ', splitPrice), '$1,035.99'],
      [relatedPrice + priceSpan('priceToPay', '&nbsp;', splitPrice) + listPrice, '$1,035.99'],
      [relatedPrice + priceSpan('apex-pricetopay-value', '$21.90', splitPrice) + priceSpan('priceToPay', '$14.97', '$14.97'), '$21.90'],
      [scriptedPrice + relatedPrice + priceSpan('priceToPay', '$21.90', splitPrice), '$21.90'],
      [relatedPrice + listPrice, ''],
      [relatedPrice + '<span class="a-price priceToPay"><span class="a-offscreen">$21.90', '']
    ]) {
      const { legacy, migrated: read } = await run('<span id="productTitle">Fixture headphones</span>' + markup);
      assert.equal(read.data.product.price, price, markup);
      assert.equal(legacy.data.product.price, price, markup);
    }
    for (const [body, reason] of [
      ['<div>Robot Check</div>', 'amazon-robot-check'],
      ['<main id="signin-container">Sign in to view</main>', 'amazon-auth-required'],
      ['<article>Unknown document</article>', 'amazon-product-shape-mismatch']
    ]) {
      const failed = (await run(body)).migrated;
      assert.equal(failed.reason, reason);
      assert.equal(failed.data, undefined);
    }
    // Most product pages carry this script and a sign-in link. Only a sign-in form, box or title is a sign-in page.
    const signInMentions = '<a href="/ap/signin?openid.return_to=x">Sign in to view your lists</a>'
      + '<!-- <form action="/ap/signin"> --><script>var authPortalLink = getAuthenticationPageURL(asin, hostname);'
      + 'function getAuthenticationPageURL(asin, hostname) { return hostname + \'/ap/signin?asin=\' + asin; }'
      + 'var box = \'<div id="authportal-main-section">\';</script>';
    const signInPages = ['<form name="signIn" method="post" action="https://www.amazon.com/ap/signin"></form>',
      '<div id="authportal-main-section"></div>', '<title dir="ltr">Amazon Sign-In</title>'];
    assert.deepEqual((await run(signInMentions + productHtml)).migrated.data, migrated.data);
    assert.equal((await run(signInMentions + plainHtml)).migrated.data.product.title, 'Fixture headphones');
    for (const page of signInPages) {
      assert.equal((await run(signInMentions + page + productHtml)).migrated.reason, 'amazon-auth-required', page);
    }
    const forbidden = (await run(productHtml, { status: 403 })).migrated;
    assert.equal(forbidden.success, false);
    assert.equal(forbidden.data, undefined);

    const opts = { trustedProvenance: 'bundled', tabOrigin: origin };
    for (const product_id of ['', ' ', '../cart', 'B0FIX%2F01', 'B0FIX/0001', 'https://www.amazon.com/dp/B0FIXTURE1']) {
      assert.equal(interpretRecipe(recipe, { product_id }, opts).success, false, product_id);
    }
    assert.equal(interpretRecipe(recipe, args, { ...opts, tabOrigin: 'https://sellercentral.amazon.com' }).success, false);
    assert.equal(interpretRecipe({ ...recipe, endpoint: '/gp/cart/view.html' }, args, opts).success, false);
    assert.equal(interpretRecipe({ ...recipe, id: 'amazon.list_orders' }, args, opts).success, false);

    const ctx = { origin, tabId: 7 };
    globalThis.FsbConsentPolicyStore = { readPolicies: async () => ({}), getConsentForOrigin: () => ({ mode: 'off' }) };
    globalThis.chrome = { scripting: { executeScript: async () => assert.fail('denied product read injected') } };
    const denied = await invoke(slug, args, ctx);
    assert.equal(denied.code, 'RECIPE_CONSENT_REQUIRED');
    if (saved.FsbConsentPolicyStore === undefined) delete globalThis.FsbConsentPolicyStore;
    else globalThis.FsbConsentPolicyStore = saved.FsbConsentPolicyStore;

    const bound = interpretRecipe(recipe, args, opts);
    assert.equal(bound.success, true);
    globalThis.chrome.tabs = { get: async id => ({ id, url: 'https://www.amazon.co.uk/' }) };
    assert.equal((await executeBoundSpec(bound.spec, ctx.tabId)).code, 'RECIPE_ORIGIN_MISMATCH');
    globalThis.chrome.tabs = { get: async id => ({ id, url: origin + '/' }) };
    assert.equal((await executeBoundSpec({ ...bound.spec, url: origin + '/gp/cart/view.html' }, ctx.tabId)).code,
      'RECIPE_SCHEMA_INVALID');

    const search = catalog.resolve('amazon.search_products', origin);
    const searchArgs = { query: '  tea & coffee  ', category: 'grocery', sort: 'rating', limit: 1 };
    const resultCard = (asin, title) =>
      '<div data-component-type="s-search-result" data-asin="' + asin + '"><h2><span>' + title + '</span></h2></div>';
    const results = resultCard('B0FIXTURE1', 'Fixture tea') + resultCard('B0FIXTURE2', 'Fixture coffee');
    const replaySearch = (input, body = results, http = {}) =>
      replayPair(search.recipe, search.legacyHandler.handler, input, null, origin, { ...html(body), ...http });
    const projected = await replaySearch(searchArgs);
    assert.equal(projected.request.url, origin + '/s?k=tea%20%26%20coffee&i=grocery&s=review-rank');
    assert.equal(projected.request.redirect, 'manual');
    assert.equal(projected.migrated.tier, 'T1b');
    assert.equal(projected.migrated.data.total_results, 1);
    assert.deepEqual(projected.migrated.data.products.map(item => item.asin), ['B0FIXTURE1']);
    const defaults = await replaySearch({ query: 'tea', category: '', sort: 'relevance' });
    assert.equal(defaults.request.url, origin + '/s?k=tea');
    assert.equal(defaults.migrated.data.total_results, 2);
    // As Amazon writes a result whose brand has a line of its own, with the count in the label of its link.
    const branded = (asin, title, label, shown) => '<div data-component-type="s-search-result" data-asin="' + asin + '">'
      + '<h2 class="a-size-mini s-line-clamp-1"><span class="a-size-medium a-color-base">Amazon</span></h2>'
      + '<a class="a-link-normal s-line-clamp-2" href="/Fixture/dp/' + asin + '/ref=sr_1_1">'
      + '<h2 aria-label="Sponsored Ad - ' + title + '" class="a-size-medium a-text-normal"><span>' + title + '</span></h2></a>'
      + '<a aria-label="4.4 out of 5 stars, rating details" href="javascript:void(0)"><span class="a-icon-alt">4.4 out of 5 stars</span></a>'
      + '<a aria-label="' + label + '" href="/Fixture/dp/' + asin + '#customerReviews"><span aria-hidden="true">' + shown + '</span></a></div>';
    const brandedResults = await replaySearch({ query: 'tea' }, branded('B0FIXTURE3', 'Fixture reader', '1,214 ratings', '(1.2K)')
      + branded('B0FIXTURE4', 'Fixture case', '1 rating', '(1)') + '<h2>More results</h2>');
    assert.deepEqual(brandedResults.migrated.data.products.map(item => [item.title, item.rating, item.review_count]),
      [['Fixture reader', 4.4, 1214], ['Fixture case', 4.4, 1]]);
    assert.deepEqual((await replaySearch(searchArgs, signInMentions + results)).migrated.data, projected.migrated.data);
    for (const page of signInPages) {
      assert.equal((await replaySearch(searchArgs, page + results)).migrated.reason, 'amazon-auth-required', page);
    }
    // An unclosed tag runs to the end of the page. Looking for its end from every start would take minutes.
    for (const opener of ['<!-- ', '<script>', '<script ', '<form ']) {
      const started = performance.now();
      const unclosed = await replaySearch(searchArgs, results + opener.repeat(Math.ceil(1024 * 1024 / opener.length)));
      assert.deepEqual(unclosed.migrated.data, projected.migrated.data, opener);
      assert.ok(performance.now() - started < 10000, opener);
    }
    const track = catalog.resolve('amazon.track_order', origin).handler;
    const tracked = text => track.handle({ order_id: '111-2222222-3333333' }, { ...ctx,
      executeBoundSpec: async () => ({ success: true, status: 200, text }) });
    const orderPage = '<div>Order # 111-2222222-3333333</div><div>Delivered Monday, June 22</div>';
    assert.equal((await tracked(signInMentions + orderPage)).success, true);
    for (const page of signInPages) {
      assert.equal((await tracked(page + orderPage)).reason, 'amazon-auth-required', page);
    }
    assert.equal((await replaySearch(searchArgs, '<h1>Robot Check</h1>')).migrated.reason, 'amazon-robot-check');
    assert.equal((await replaySearch(searchArgs, results, { status: 403 })).migrated.success, false);
    assert.equal(interpretRecipe(search.recipe, { query: ' ' }, opts).success, false);
    assert.equal(interpretRecipe({ ...search.recipe, endpoint: '/gp/cart/view.html' }, searchArgs, opts).success, false);

    migration.cohorts.find(cohort => cohort.id === 'amazon-product-read').enabled = false;
    assert.equal(catalog.resolve(slug, origin).tier, 'T1a');
    globalThis.chrome.scripting.executeScript = async ({ target, world, args: [spec] }) => {
      assert.equal(target.tabId, ctx.tabId);
      assert.equal(world, 'MAIN');
      assert.equal(spec.url, url);
      return [{ result: { status: 200, finalUrl: url, text: productHtml } }];
    };
    const rolledBack = await invoke(slug, args, ctx);
    assert.equal(rolledBack.tier, 'T1a');
    assert.deepEqual(rolledBack.data, migrated.data);
    assert.equal(catalog.resolve('amazon.list_orders', origin).tier, 'T1b');
    assert.equal(catalog.resolve('amazon.search_products', origin).tier, 'T1a');
  } finally {
    for (const [name, value] of Object.entries(saved)) {
      if (value === undefined) delete globalThis[name];
      else globalThis[name] = value;
    }
  }
});

test('Amazon order history pins the account GET and keeps each order projection inside its card', async () => {
  await compiler;
  const catalog = require('../extension/utils/capability-catalog.js');
  const { FsbConsentGate, invoke } = require('../extension/utils/capability-router.js');
  const bundle = require('../extension/catalog/recipe-index.generated.js');
  const saved = {
    FsbRecipeIndex: globalThis.FsbRecipeIndex,
    FsbConsentPolicyStore: globalThis.FsbConsentPolicyStore,
    chrome: globalThis.chrome
  };
  const slug = 'amazon.list_orders';
  const origin = 'https://www.amazon.com';
  const url = origin + '/gp/your-account/order-history';
  const delivered = '<div class="a-box-group order-card" data-csa-c-slot-id="amzn1.yourorders.order-card.111-2222222-3333333">'
    + '<div><span>Order placed</span><span>June 20, 2026</span></div>'
    + '<div><span>Order # 111-2222222-3333333</span><span>Total</span><span>$42.10</span></div>'
    + '<div><h4>Delivered Monday, June 22</h4><a href="/gp/product/B0FIXTURE1">Fixture headphones</a></div>'
    + '<div>Ship to: Fixture Buyer</div></div>';
  const pending = '<div class="a-box-group order js-order-card"><span>444-5555555-6666666</span>'
    + '<div><span>Order placed</span><span>June 25, 2026</span></div>'
    + '<div><h4>Not yet shipped</h4><a href="/dp/B0FIXTURE2">Fixture tea</a><span>$9.99</span></div></div>';
  const ordersPage = '<h1>Your Orders</h1><a href="/ap/signin">Switch accounts</a>'
    + '<script>"777-8888888-9999999"</script><template>' + delivered + '</template>'
    + '<span data-fixture=\'<div class="order-card">\'></span>'
    + delivered + pending + delivered + '<footer>000-0000000-0000000</footer>';

  try {
    const migration = structuredClone(bundle.migration);
    globalThis.FsbRecipeIndex = { ...bundle, migration };
    require('../extension/catalog/handlers/amazon.js');
    catalog.seedHeadHandlers();
    const entry = catalog.resolve(slug, origin);
    assert.equal(entry.tier, 'T1b');
    assert.equal(entry.legacyHandler.tier, 'T1a');
    const { recipe, legacyHandler: { handler } } = entry;
    const consent = await FsbConsentGate.evaluate({ slug, origin, entry });
    assert.equal(consent.method, 'GET');
    assert.equal(consent.sideEffectClass, 'read');

    const run = (args = {}, body = ordersPage, http = {}) => replayPair(recipe, handler, args, null, origin, {
      body, headers: { 'Content-Type': 'text/html' }, invoke, ...http
    });
    const { request, migrated } = await run();
    assert.deepEqual(request, {
      url, method: 'GET', credentials: 'include', headers: { accept: 'text/html' },
      redirect: 'manual', body: undefined, mode: 'same-origin'
    });
    assert.equal(migrated.tier, 'T1b');
    const link = id => origin + '/gp/your-account/order-details?orderID=' + id;
    assert.deepEqual(migrated.data, {
      total_results: 2,
      unreadable_orders: 0,
      unclassified_orders: 0,
      orders: [
        { order_id: '111-2222222-3333333', status: 'Delivered Monday, June 22', status_bucket: 'delivered',
          order_date: 'June 20, 2026', total: '$42.10', items: ['Fixture headphones'], url: link('111-2222222-3333333') },
        { order_id: '444-5555555-6666666', status: 'Not yet shipped', status_bucket: 'open',
          order_date: 'June 25, 2026', total: '', items: ['Fixture tea'], url: link('444-5555555-6666666') }
      ]
    });
    assert.equal(migrated.text, undefined);
    assert.deepEqual((await run({ status: 'open', limit: 1 })).migrated.data,
      { orders: [migrated.data.orders[1]], total_results: 1, unreadable_orders: 0, unclassified_orders: 0 });
    assert.deepEqual((await run({ limit: 1 })).migrated.data,
      { orders: [migrated.data.orders[0]], total_results: 1, unreadable_orders: 0, unclassified_orders: 0 });
    for (const result of [await run({ status: 'shipped' }),
      await run({}, '<h1>Your Orders</h1><span class="num-orders">0 orders</span>')]) {
      assert.deepEqual(result.migrated.data, { orders: [], total_results: 0, unreadable_orders: 0, unclassified_orders: 0 });
    }

    // One card without an order number, such as a gift card, must not hide the orders around it.
    const giftCard = '<div class="order-card"><h4>Gift card reload</h4><a href="/dp/B0FIXTURE4">Fixture gift</a></div>';
    const mixed = await run({}, giftCard + ordersPage + giftCard);
    assert.deepEqual(mixed.migrated.data, { ...migrated.data, unreadable_orders: 2 });
    // The page can word a status in a way the read does not know. A status filter then counts the order it leaves out.
    const delayed = delivered.replaceAll('111-2222222-3333333', '222-3333333-4444444')
      .replace('Delivered Monday, June 22', 'Running late');
    const unfiltered = (await run({}, ordersPage + delayed)).migrated.data;
    assert.deepEqual(unfiltered.orders.map(order => order.status_bucket), ['delivered', 'open', '']);
    assert.equal(unfiltered.unclassified_orders, 0);
    const filtered = (await run({ status: 'delivered' }, ordersPage + delayed + delayed + giftCard)).migrated.data;
    assert.deepEqual(filtered, { orders: [migrated.data.orders[0]], total_results: 1, unreadable_orders: 1, unclassified_orders: 1 });

    for (const [body, reason] of [
      ['<div>Robot Check</div>', 'amazon-robot-check'],
      ['<form action="/ap/signin"></form>' + ordersPage, 'amazon-auth-required'],
      ['<h1>Your Orders</h1><template>No orders found</template>', 'amazon-orders-shape-mismatch'],
      ['<h1>Your Orders</h1><div>111-2222222-3333333</div>', 'amazon-orders-shape-mismatch'],
      ['<div class="order-card" data-csa-c-slot-id="amzn1.yourorders.order-card.111-2222222-3333333"></div>',
        'amazon-orders-shape-mismatch'],
      [delivered.replace('</div></div>', '</div>'), 'amazon-orders-shape-mismatch'],
      [delivered.replace('Order # 111-2222222-3333333', 'Order # 444-5555555-6666666'), 'amazon-orders-shape-mismatch']
    ]) {
      const failed = (await run({}, body)).migrated;
      assert.equal(failed.success, false);
      assert.equal(failed.reason, reason);
      assert.equal(failed.data, undefined);
    }
    for (const http of [{ status: 403 }, { status: 302 }, { finalUrl: origin + '/gp/cart/view.html' }]) {
      const failed = (await run({}, ordersPage, http)).migrated;
      assert.equal(failed.success, false);
      assert.equal(failed.data, undefined);
    }
    const oversized = (await run({}, ordersPage + ' '.repeat(recipe.maxBytes), { invoke: undefined })).migrated;
    assert.equal(oversized.success, false);
    assert.equal(oversized.bodyLimitExceeded, true);
    assert.equal(oversized.data, undefined);

    const opts = { trustedProvenance: 'bundled', tabOrigin: origin };
    assert.equal(interpretRecipe(recipe, { status: 'everything' }, opts).success, false);
    assert.equal(interpretRecipe(recipe, { limit: 51 }, opts).success, false);
    assert.equal(interpretRecipe(recipe, { order_id: '111-2222222-3333333' }, opts).success, false);
    assert.equal(interpretRecipe(recipe, {}, { ...opts, tabOrigin: 'https://www.amazon.co.uk' }).success, false);
    const bound = interpretRecipe(recipe, {}, opts);
    assert.equal(bound.success, true);

    const ctx = { origin, tabId: 7 };
    globalThis.FsbConsentPolicyStore = { readPolicies: async () => ({}), getConsentForOrigin: () => ({ mode: 'off' }) };
    globalThis.chrome = {
      tabs: { get: async id => ({ id, url: origin + '/' }) },
      scripting: { executeScript: async () => assert.fail('denied or tampered account read injected') }
    };
    assert.equal((await invoke(slug, {}, ctx)).code, 'RECIPE_CONSENT_REQUIRED');
    assert.equal((await executeBoundSpec({ ...bound.spec, url: url + '?timeFilter=year-2026' }, ctx.tabId)).code,
      'RECIPE_SCHEMA_INVALID');
    if (saved.FsbConsentPolicyStore === undefined) delete globalThis.FsbConsentPolicyStore;
    else globalThis.FsbConsentPolicyStore = saved.FsbConsentPolicyStore;

    migration.cohorts.find(cohort => cohort.id === 'amazon-order-read').enabled = false;
    assert.equal(catalog.resolve(slug, origin).tier, 'T1a');
    assert.equal(catalog.resolve('amazon.search_products', origin).tier, 'T1b');
    globalThis.chrome.scripting.executeScript = async ({ target, world, args: [spec] }) => {
      assert.equal(target.tabId, ctx.tabId);
      assert.equal(world, 'MAIN');
      assert.equal(spec.url, url);
      return [{ result: { status: 200, finalUrl: url, text: ordersPage } }];
    };
    const rolledBack = await invoke(slug, {}, ctx);
    assert.equal(rolledBack.tier, 'T1a');
    assert.deepEqual(rolledBack.data, migrated.data);
  } finally {
    for (const [name, value] of Object.entries(saved)) {
      if (value === undefined) delete globalThis[name];
      else globalThis[name] = value;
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

test('Walmart search replays both pages on the selected storefront and retains rollback', async () => {
  const { compileStorefrontReadCandidate } = await compiler;
  const catalog = require('../extension/utils/capability-catalog.js');
  const { FsbConsentGate, invoke } = require('../extension/utils/capability-router.js');
  const index = require('../extension/catalog/recipe-index.generated.js');
  const slug = 'walmart.search_products';
  const handler = require('../extension/catalog/handlers/walmart.js')[slug];
  const origin = 'https://www.walmart.com';
  const tabId = 7;
  const tabPath = '/store/1234-fixture';
  const query = { query: '  café & tea  ' };
  const fixture = (id, name) => '<script id="__NEXT_DATA__" type="application/json">' + JSON.stringify({
    props: { pageProps: { initialData: { searchResult: {
      count: 2,
      paginationV2: { maxPage: 2 },
      itemStacks: [{ items: [{ usItemId: id, name, priceInfo: { currentPrice: { price: 4.5, priceString: '$4.50' } },
        availabilityStatusV2: { value: 'IN_STOCK' }, snapEligible: true, unrelated: 'fixture-unreturned' },
      { name: 'Non-product card' }] }]
    } } } }
  }) + '</script>';
  const firstPage = fixture('123456', 'Fixture tea');
  const secondPage = fixture('789012', 'Fixture coffee');
  const previous = {
    FsbRecipeIndex: globalThis.FsbRecipeIndex,
    FsbServiceDenylist: globalThis.FsbServiceDenylist,
    FsbCapabilityFetch: globalThis.FsbCapabilityFetch,
    chrome: globalThis.chrome
  };
  try {
    globalThis.FsbRecipeIndex = index;
    catalog.seedHeadHandlers();
    const { tier, recipe, legacyHandler } = catalog.resolve(slug, origin);
    assert.equal(tier, 'T1b');
    assert.equal(legacyHandler.handler, handler);
    assert.deepEqual((await compileStorefrontReadCandidate(slug, legacyHandler.handler)).recipe, recipe);
    const consent = await FsbConsentGate.evaluate({ slug, origin, entry: catalog.resolve(slug, origin) });
    assert.equal(consent.sideEffectClass, 'read');
    assert.equal(consent.method, 'GET');

    const first = await replayPair(recipe, legacyHandler.handler, query, null, origin,
      { invoke, tabPath, body: firstPage, headers: { 'Content-Type': 'text/html' } });
    assert.deepEqual(first.request, {
      url: origin + '/search?q=caf%C3%A9%20%26%20tea&page=1&sort=best_match',
      method: 'GET', headers: { accept: 'text/html' }, credentials: 'include',
      body: undefined, redirect: 'manual', mode: 'same-origin'
    });
    assert.equal(first.migrated.tier, 'T1b');
    assert.deepEqual(first.migrated.data, {
      items: [{
        us_item_id: '123456', name: 'Fixture tea', brand: '', price: '$4.50', price_value: 4.5, was_price: '',
        average_rating: 0, num_reviews: 0, image_url: '', url: '/ip/item/123456', availability: 'IN_STOCK',
        fulfillment_badge: '', seller_name: '', snap_eligible: true
      }],
      total_results: 2, max_page: 2, current_page: 1
    });
    assert.equal(first.migrated.text, undefined);

    // Walmart's page since December 2026: the old price fields are there and empty.
    const priced = (id, price, ...lines) => ({ usItemId: id, name: 'Fixture tea', price, priceInfo: {
      itemPrice: '', linePrice: '', linePriceDisplay: '', wasPrice: '', minPrice: 0, priceDetails: { currency: 'USD',
        priceLines: lines.map(([lineType, key, value]) => ({ lineType, values: [{ key, value }] })) } } });
    const moved = '<script id="__NEXT_DATA__" type="application/json">' + JSON.stringify({
      props: { pageProps: { initialData: { searchResult: { itemStacks: [{ items: [
        priced('1', 19.97, ['CURRENT_PRICE', 'PRICE', '19.97']),
        priced('2', 328, ['DISCOUNTED_PRICE', 'PRICE', '328.00'], ['COMPARISON', 'WAS_PRICE', '349.99'], ['OPTIONS', 'LOW_PRICE', '289.00']),
        priced('3', 5.9), priced('4', undefined)
      ] }] } } } }
    }) + '</script>';
    const current = await replayPair(recipe, legacyHandler.handler, query, null, origin,
      { invoke, tabPath, body: moved, headers: { 'Content-Type': 'text/html' } });
    assert.deepEqual(current.migrated.data.items.map(item => [item.price, item.price_value, item.was_price]),
      [['$19.97', 19.97, ''], ['$328.00', 328, '$349.99'], ['$5.90', 5.9, ''], ['', 0, '']]);

    // As Walmart sends a page: one list in two parts, with an advert block between them and suggestions after
    // them. Each part can hold placeholders, and an advertised product can stand in the list a second time.
    const searchPage = (sort, blocks, totals = { count: 9, aggregatedCount: 272 }) =>
      '<script id="__NEXT_DATA__" type="application/json">' + JSON.stringify({
        props: { pageProps: { initialData: { searchResult: {
          ...totals, paginationV2: { maxPage: 9, pageProperties: { page: 1, sort } },
          itemStacks: blocks.map(([stackId, ...ids]) => ({ meta: stackId === undefined ? undefined : { stackId },
            items: ids.map(id => id ? { usItemId: id, name: 'Fixture ' + id } : { __typename: 'AdPlaceholder' }) }))
        } } } }
      }) + '</script>';
    const list = [[0, '11', null, '12'], [1000, '91'], [0, '12', '13', null, '14'], [1, '92', '11']];
    const search = async (args, body) => (await replayPair(recipe, legacyHandler.handler, { ...query, ...args }, null, origin,
      { invoke, tabPath, body, headers: { 'Content-Type': 'text/html' } })).migrated;
    const ids = result => result.data.items.map(item => item.us_item_id);
    const whole = await search({}, searchPage('best_match', list));
    assert.deepEqual(ids(whole), ['11', '12', '13', '14']);
    assert.deepEqual([whole.data.total_results, whole.data.max_page], [272, 9]);
    // Without an ID nothing says that a later block belongs to the list.
    assert.deepEqual(ids(await search({}, searchPage('best_match', [[undefined, '11'], [undefined, '91']]))), ['11']);
    assert.equal((await search({}, searchPage('best_match', list, { count: 9 }))).data.total_results, 9);
    assert.equal((await search({}, searchPage('best_match', list, {}))).data.total_results, 4);

    // Walmart does not refuse a sort that it does not know. It answers with its best matches.
    const sorts = recipe.params.properties.sort.enum;
    assert.deepEqual(sorts, ['best_match', 'price_low', 'price_high', 'best_seller', 'new', 'rating_high']);
    for (const sort of sorts) {
      const sorted = await replayPair(recipe, legacyHandler.handler, { ...query, sort }, null, origin,
        { invoke, tabPath, body: searchPage(sort, list), headers: { 'Content-Type': 'text/html' } });
      assert.equal(new URL(sorted.request.url).searchParams.get('sort'), sort);
      assert.deepEqual(ids(sorted.migrated), ['11', '12', '13', '14']);
      for (const reported of [sort === 'best_match' ? 'price_low' : 'best_match', undefined]) {
        const other = await search({ sort }, searchPage(reported, list));
        assert.deepEqual([other.code, other.reason, other.data],
          ['RECIPE_DOM_FALLBACK_PENDING', 'walmart-search-sort-mismatch', undefined], sort + ' ' + reported);
      }
    }
    assert.deepEqual(ids(await search({}, searchPage(undefined, list))), ['11', '12', '13', '14']);

    const nextArgs = { ...query, page: first.migrated.data.current_page + 1 };
    const next = await replayPair(recipe, legacyHandler.handler, nextArgs, null, origin,
      { invoke, tabPath, body: secondPage, headers: { 'Content-Type': 'text/html' } });
    assert.equal(next.request.url, origin + '/search?q=caf%C3%A9%20%26%20tea&page=2&sort=best_match');
    assert.equal(next.migrated.data.current_page, 2);
    assert.equal(next.migrated.data.items[0].us_item_id, '789012');

    for (const [body, status] of [['<html>No search data</html>', 200], [firstPage, 403], [firstPage, 302]]) {
      const { migrated } = await replayPair(recipe, legacyHandler.handler, query, null, origin,
        { invoke, tabPath, body, status, headers: { 'Content-Type': 'text/html' } });
      assert.equal(migrated.success, false);
      assert.equal(migrated.data, undefined);
      assert.doesNotMatch(JSON.stringify(migrated), /fixture-unreturned/);
    }

    const opts = { trustedProvenance: 'bundled', tabOrigin: origin };
    const bound = interpretRecipe(recipe, query, opts);
    assert.equal(bound.success, true);
    assert.equal(interpretRecipe(recipe, { ...nextArgs, sort: 'price_low' }, opts).spec.url,
      origin + '/search?q=caf%C3%A9%20%26%20tea&page=2&sort=price_low');
    assert.equal(interpretRecipe(recipe, { ...query, sort: 'price_asc' }, opts).success, false);
    assert.equal(interpretRecipe(recipe, { query: '  ' }, opts).success, false);
    assert.equal(interpretRecipe({ ...recipe, endpoint: '/cart' }, query, opts).success, false);
    assert.equal(interpretRecipe(recipe, { ...query, store_id: '1234' }, opts).success, false);
    assert.equal(interpretRecipe(recipe, query, { ...opts, tabOrigin: 'https://www.walmart.ca' }).success, false);
    let activeUrl = 'https://www.walmart.ca/';
    globalThis.chrome = {
      tabs: { get: async () => ({ url: activeUrl }) },
      scripting: { executeScript: async () => assert.fail('Denied Walmart request must not inject a script') }
    };
    assert.equal((await executeBoundSpec(bound.spec, tabId)).code, 'RECIPE_ORIGIN_MISMATCH');
    activeUrl = origin + tabPath;
    assert.equal((await executeBoundSpec({ ...bound.spec, url: origin + '/cart' }, tabId)).code, 'RECIPE_SCHEMA_INVALID');

    globalThis.FsbServiceDenylist = { isDenied: value => ({ denied: value === origin, reason: 'fixture denied' }) };
    assert.equal((await invoke(slug, query, { origin, tabId })).code, 'RECIPE_CONSENT_BLOCKED');
    if (previous.FsbServiceDenylist === undefined) delete globalThis.FsbServiceDenylist;
    else globalThis.FsbServiceDenylist = previous.FsbServiceDenylist;

    globalThis.FsbRecipeIndex = { ...index, migration: { ...index.migration, cohorts: index.migration.cohorts.map(cohort =>
      cohort.id === 'walmart-reads' ? { ...cohort, enabled: false } : cohort) } };
    assert.equal(catalog.resolve(slug, origin).handler, legacyHandler.handler);
    globalThis.FsbCapabilityFetch = {
      executeBoundSpec: async (spec, selectedTab) => {
        assert.equal(selectedTab, tabId);
        assert.equal(spec.url, first.request.url);
        assert.equal(spec.authStrategy, 'same-origin-cookie');
        return { success: true, status: 200, text: firstPage };
      }
    };
    const rollback = await invoke(slug, query, { origin, tabId });
    assert.equal(rollback.tier, 'T1a');
    assert.deepEqual(rollback.data, first.migrated.data);
  } finally {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete globalThis[key];
      else globalThis[key] = value;
    }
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

test('Facebook Marketplace replays the pinned Relay listing document', async () => {
  const recipe = require('../catalog/recipes/cohorts/facebook.search_marketplace.json');
  const handler = require('../catalog/handlers/facebook.js')[recipe.id];
  const { compileHtmlReadCandidate } = await compiler;
  assert.deepEqual((await compileHtmlReadCandidate(recipe.id, handler)).recipe, recipe);
  const catalog = require('../extension/utils/capability-catalog.js');
  const { invoke } = require('../extension/utils/capability-router.js');
  const originalIndex = globalThis.FsbRecipeIndex;
  const originalGate = globalThis.FsbConsentGate;
  const originalChrome = globalThis.chrome;
  const args = { query: "  O'Brien café & lamp  " };
  const fixtureListing = {
    id: 'fixture-lamp',
    marketplace_listing_title: 'Desk lamp',
    listing_price: { formatted_amount: '$20', amount: '20.00' },
    location: { reverse_geocode: { city: 'Fixture', state: 'IL' } },
    marketplace_listing_seller: { name: 'Fixture seller' },
    primary_listing_photo: { image: { uri: 'https://image.example.test/lamp.jpg' } },
    marketplace_listing_category_id: 'fixture-category'
  };
  const row = listing => ({ node: { listing } });
  const edges = [
    row(fixtureListing),
    row({ ...fixtureListing, id: 'fixture-chair', marketplace_listing_title: 'Desk chair', is_sold: true }),
    row(fixtureListing)
  ];
  const script = data => '<script type="application/json">' + JSON.stringify(data) + '</script>';
  const preloader = (list, errors) => script({ require: [
    ['ScheduledServerJS', null, null, [{ __bbox: { require: [
      ['RelayPrefetchedStreamCache', 'next', null, ['MarketplaceSearchContentContainer', {
        __bbox: { result: { ...(errors ? { errors } : {}), data: { marketplace_search: { feed_units: { edges: list } } } } }
      }]]
    ] } }]]
  ], outside_projection: 'fixture-unreturned' });
  const body = preloader(edges);
  const headers = { 'Content-Type': 'text/html' };
  const opts = { trustedProvenance: 'bundled', tabOrigin: recipe.origin };
  const bound = interpretRecipe(recipe, args, opts);
  assert.equal(bound.success, true);
  assert.equal(interpretRecipe(recipe, { query: '  ' }, opts).reason, 'facebook-invalid-args');
  assert.equal(interpretRecipe(recipe, {}, opts).success, false);
  assert.equal(interpretRecipe(recipe, args, { ...opts, tabOrigin: 'https://example.test' }).success, false);
  assert.equal(interpretRecipe(recipe, args, { ...opts, trustedProvenance: 'learned' }).success, false);
  assert.equal(interpretRecipe({ ...recipe, endpoint: '/login' }, args, opts).success, false);

  try {
    const bundle = require('../extension/catalog/recipe-index.generated.js');
    const migration = structuredClone(bundle.migration);
    globalThis.FsbRecipeIndex = { ...bundle, migration };
    catalog.seedHeadHandlers();
    const entry = catalog.resolve(recipe.id, recipe.origin);
    assert.equal(entry.tier, 'T1b');
    assert.equal(entry.legacyHandler.handler, handler);
    const { migrated, request } = await replayPair(entry.recipe, handler, args, null, recipe.origin, { invoke, body, headers });
    assert.equal(request.credentials, 'include');
    assert.equal(request.redirect, 'manual');
    assert.deepEqual(request.headers, { accept: 'text/html' });
    assert.equal(new URL(request.url).searchParams.get('query'), args.query.trim());
    assert.equal(migrated.tier, 'T1b');
    assert.deepEqual(migrated.data.listings.map(listing => listing.id), ['fixture-lamp', 'fixture-chair']);
    assert.equal(migrated.data.listings[1].is_sold, true);
    assert.equal(migrated.data.listings[0].location, 'Fixture, IL');
    assert.doesNotMatch(JSON.stringify(migrated), /fixture-unreturned/);
    assert.equal(migrated.text, undefined);

    const empty = await replayPair(recipe, handler, args, null, recipe.origin, { body: preloader([]), headers });
    assert.equal(empty.migrated.code, 'RECIPE_DOM_FALLBACK_PENDING');
    const forbidden = await replayPair(recipe, handler, args, null, recipe.origin, { body, headers, status: 403 });
    assert.equal(forbidden.migrated.status, 403);
    assert.equal(forbidden.migrated.data, undefined);

    let executions = 0;
    let document = body + script({ marker: 'Marketplace', listing: { ...fixtureListing, id: 'unrelated-listing' } });
    let finalUrl = new URL(bound.spec.url).href;
    const installedChrome = tabUrl => ({
      tabs: { get: async id => ({ id, url: tabUrl }) },
      scripting: { executeScript: async ({ args: [spec] }) => {
        executions++;
        assert.equal(spec.htmlDecode, undefined);
        return [{ result: { text: document, status: 200, redirected: false, finalUrl, truncated: document.length > 256 * 1024 } }];
      } }
    });
    globalThis.chrome = installedChrome(recipe.origin + '/marketplace/');
    const mixed = await executeBoundSpec(bound.spec, 12);
    assert.equal(mixed.code, 'RECIPE_DOM_FALLBACK_PENDING');
    assert.equal(mixed.data, undefined);
    document = preloader(edges, [{ message: 'Fixture error' }]);
    assert.equal((await executeBoundSpec(bound.spec, 12)).code, 'RECIPE_DOM_FALLBACK_PENDING');
    document = body + '<html>' + ' '.repeat(256 * 1024) + '</html>';
    const oversized = await executeBoundSpec(bound.spec, 12);
    assert.equal(oversized.bodyLimitExceeded, true);
    assert.equal(oversized.data, undefined);
    document = body;
    finalUrl = recipe.origin + '/login/';
    const redirected = await executeBoundSpec(bound.spec, 12);
    assert.equal(redirected.redirected, true);
    assert.equal(redirected.data, undefined);
    globalThis.chrome = installedChrome('https://example.test/');
    assert.equal((await executeBoundSpec(bound.spec, 12)).code, 'RECIPE_ORIGIN_MISMATCH');
    globalThis.FsbConsentGate = { evaluate: async () => ({ decision: 'deny' }) };
    assert.equal((await invoke(recipe.id, args, { origin: recipe.origin, tabId: 12 })).code, 'RECIPE_CONSENT_REQUIRED');
    assert.equal(executions, 4);
    globalThis.FsbConsentGate = originalGate;

    migration.cohorts.find(cohort => cohort.id === 'facebook-marketplace-reads').enabled = false;
    const rolledBack = catalog.resolve(recipe.id, recipe.origin);
    assert.equal(rolledBack.tier, 'T1a');
    assert.equal(rolledBack.handler, handler);
  } finally {
    if (originalIndex === undefined) delete globalThis.FsbRecipeIndex;
    else globalThis.FsbRecipeIndex = originalIndex;
    if (originalGate === undefined) delete globalThis.FsbConsentGate;
    else globalThis.FsbConsentGate = originalGate;
    if (originalChrome === undefined) delete globalThis.chrome;
    else globalThis.chrome = originalChrome;
  }
});

test('packaged Bitbucket file reads resolve slash refs and tell a file from a folder in both tiers', async () => {
  await compiler;
  const slug = 'bitbucket.get_file_content';
  const origin = 'https://bitbucket.org';
  const repo = origin + '/!api/2.0/repositories/team-fixture/repo-fixture';
  const hash = 'f'.repeat(40);
  const args = { workspace: 'team-fixture', repo_slug: 'repo-fixture', path: 'src/notes & café%.json' };
  const sourcePath = '/src/notes%20%26%20caf%C3%A9%25.json';
  const branch = repo + '/refs/branches/release%2Fstable';
  const tag = repo + '/refs/tags/release%2Fstable';
  const file = ref => repo + '/src/' + ref + sourcePath;
  // As bitbucket.org answers: a JSON file as plain text, an SVG file as an attachment, a folder as JSON.
  const plain = { 'Content-Type': 'text/plain' };
  const attachment = { 'Content-Disposition': 'attachment' };
  const catalog = require('../extension/utils/capability-catalog.js');
  const { invoke } = require('../extension/utils/capability-router.js');
  const bundle = require('../extension/catalog/recipe-index.generated.js');
  require('../extension/catalog/handlers/bitbucket.js');
  const migration = structuredClone(bundle.migration);
  const cohort = migration.cohorts.find(row => row.id === 'bitbucket-reads');
  const names = ['fetch', 'chrome', 'location', 'FsbRecipeIndex', 'FsbConsentPolicyStore'];
  const saved = Object.fromEntries(names.map(name => [name, globalThis[name]]));
  const context = { origin, tabId: 7, url: origin + '/team-fixture/repo-fixture' };

  async function run(input, replies, { pageOrigin = origin, tabOrigin = origin, consentMode = 'auto' } = {}) {
    const requests = [];
    globalThis.location = { origin: pageOrigin };
    globalThis.FsbConsentPolicyStore = {
      readPolicies: async () => ({}), getConsentForOrigin: () => ({ mode: consentMode })
    };
    globalThis.chrome = {
      tabs: { get: async id => ({ id, url: tabOrigin + '/team-fixture/repo-fixture' }) },
      scripting: { executeScript: async ({ target, world, func, args: scriptArgs }) => {
        assert.deepEqual(target, { tabId: context.tabId });
        assert.equal(world, 'ISOLATED');
        return [{ result: await func(...structuredClone(scriptArgs)) }];
      } }
    };
    globalThis.fetch = async (url, init) => {
      const { method, mode, credentials, redirect, headers, body } = init;
      requests.push({ url, accept: headers.Accept });
      assert.deepEqual({ method, mode, credentials, redirect, body },
        { method: 'GET', mode: 'same-origin', credentials: 'include', redirect: 'manual', body: undefined });
      const entry = replies.get(url);
      assert.ok(entry, url);
      const response = new Response(entry.body, entry);
      Object.defineProperty(response, 'url', { value: entry.url || url });
      return response;
    };
    const result = await invoke(slug, input, context);
    return { result, requests };
  }

  try {
    globalThis.FsbRecipeIndex = { ...bundle, migration };
    catalog.seedHeadHandlers();
    for (const enabled of [true, false]) {
      cohort.enabled = enabled;
      const tier = enabled ? 'T1b' : 'T1a';
      const rawJson = '{ "type": "error", "description": "literal file data" }';
      const base = await run(args, new Map([[file('HEAD'), { body: rawJson, headers: plain }]]));
      assert.deepEqual(base.requests, [{ url: file('HEAD'), accept: 'text/plain,*/*' }]);
      assert.equal(base.result.tier, tier);
      assert.equal(base.result.text, rawJson);
      assert.deepEqual(base.result.data, JSON.parse(rawJson));

      const refArgs = { ...args, ref: 'release/stable' };
      const resolved = { body: JSON.stringify({ name: 'release/stable', target: { hash } }) };
      const emptyFile = { body: '', headers: plain };
      for (const refType of ['branch', 'tag']) {
        const replies = new Map([
          [branch, refType === 'branch' ? resolved : { status: 404, body: '' }],
          [tag, resolved],
          [file(hash), emptyFile]
        ]);
        const empty = await run(refArgs, replies);
        assert.deepEqual(empty.requests.map(request => request.url),
          refType === 'branch' ? [branch, file(hash)] : [branch, tag, file(hash)]);
        assert.equal(empty.result.tier, tier);
        assert.equal(empty.result.text, '');
      }
      const wrongRef = await run(refArgs, new Map([
        [branch, { body: JSON.stringify({ name: 'other-ref', target: { hash } }) }]
      ]));
      assert.equal(wrongRef.result.code, 'RECIPE_DOM_FALLBACK_PENDING');
      assert.equal(wrongRef.requests.length, 1);

      for (const reply of [
        { body: '{"values":[]}', headers: { 'Content-Type': 'application/json' } },
        { body: '<html>Sign in</html>', headers: { 'Content-Type': 'text/html' } },
        { body: '', status: 301, headers: { Location: 'https://media.example/fixture' } },
        { body: '{"error":"denied"}', status: 403 },
        { ...emptyFile, url: origin + '/login' },
        { ...emptyFile, body: 'a'.repeat(4 * 1024 * 1024 + 1) }
      ]) {
        const blocked = await run(args, new Map([[file('HEAD'), reply]]));
        assert.equal(blocked.result.success, false);
        assert.equal(blocked.result.text, undefined);
        assert.equal(blocked.result.data, undefined);
        assert.equal(blocked.requests.length, 1);
      }
      const folder = await run(args, new Map([[file('HEAD'),
        { body: '{"values":[]}', headers: { 'Content-Type': 'application/json; charset=utf-8' } }]]));
      assert.equal(folder.result.reason, 'bitbucket-path-not-a-file');
      for (const headers of [plain, { ...attachment, 'Content-Type': 'text/html' }, { ...attachment, 'Content-Type': 'image/svg+xml' }]) {
        const html = await run(args, new Map([[file('HEAD'), { body: '<html>Repository source</html>', headers }]]));
        assert.equal(html.result.text, '<html>Repository source</html>');
      }
      const invalid = await run({ ...args, path: 'src/' }, new Map());
      assert.equal(invalid.result.success, false);
      assert.deepEqual(invalid.requests, []);
      for (const options of [{ tabOrigin: 'https://unrelated.example' }, { pageOrigin: 'https://unrelated.example' },
        { consentMode: 'off' }]) {
        const denied = await run(args, new Map(), options);
        assert.equal(denied.result.success, false);
        assert.deepEqual(denied.requests, []);
      }
    }
  } finally {
    for (const [name, value] of Object.entries(saved)) {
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

test('Craigslist saved-search counts replay only on the selected account origin', async () => {
  const { craigslistReadCohortCase } = await cohortGuide;
  const { slug, handler } = craigslistReadCohortCase();
  const origin = handler.origin;
  const catalog = require('../extension/utils/capability-catalog.js');
  const { FsbConsentGate, invoke } = require('../extension/utils/capability-router.js');
  const bundle = require('../extension/catalog/recipe-index.generated.js');
  const prior = {
    FsbRecipeIndex: globalThis.FsbRecipeIndex, FsbServiceDenylist: globalThis.FsbServiceDenylist,
    FsbCapabilityFetch: globalThis.FsbCapabilityFetch, chrome: globalThis.chrome
  };
  try {
    const migration = structuredClone(bundle.migration);
    globalThis.FsbRecipeIndex = { ...bundle, migration };
    catalog.seedHeadHandlers();
    const entry = catalog.resolve(slug, origin);
    assert.equal(entry.tier, 'T1b');
    assert.equal(entry.legacyHandler.handler.sideEffectClass, 'read');
    const consent = await FsbConsentGate.evaluate({ slug, origin, entry });
    assert.equal(consent.sideEffectClass, 'read');
    assert.equal(consent.method, 'GET');

    for (const [payload, searches] of [
      [[{ id: 7, count: 3, unused: 'fixture-unreturned' }, { id: '12' }, {}, null],
        [{ id: 7, count: 3 }, { id: 12, count: 0 }, { id: 0, count: 0 }, { id: 0, count: 0 }]],
      [[], []]
    ]) {
      const { request, migrated } = await replayPair(entry.recipe, entry.legacyHandler.handler, {},
        payload, origin, { invoke, tabPath: '/login/home?show_tab=searches' });
      assert.deepEqual(request, {
        url: origin + '/savesearch/counts', method: 'GET', headers: { accept: 'application/json' },
        credentials: 'include', body: undefined, redirect: 'manual', mode: 'same-origin'
      });
      assert.equal(migrated.tier, 'T1b');
      assert.deepEqual(migrated.data, { searches });
      assert.equal(migrated.text, undefined);
    }

    const forbidden = await replayPair(entry.recipe, entry.legacyHandler.handler, {},
      { error: 'fixture-unreturned' }, origin, { invoke, status: 403 });
    assert.equal(forbidden.migrated.success, false);
    assert.equal(forbidden.migrated.data, undefined);
    assert.doesNotMatch(JSON.stringify(forbidden.migrated), /fixture-unreturned/);

    const redirect = await replayPair(entry.recipe, entry.legacyHandler.handler, {},
      { error: 'fixture-unreturned' }, origin, { invoke, status: 302,
        headers: { Location: 'https://www.craigslist.org/' } });
    assert.equal(redirect.migrated.success, false);
    assert.equal(redirect.migrated.data, undefined);
    assert.doesNotMatch(JSON.stringify(redirect.migrated), /fixture-unreturned/);

    const opts = { trustedProvenance: 'bundled', tabOrigin: origin };
    const bound = interpretRecipe(entry.recipe, {}, opts);
    assert.equal(bound.success, true);
    assert.equal(interpretRecipe(entry.recipe, { account: 'other' }, opts).success, false);
    for (const tabOrigin of ['https://www.craigslist.org', 'https://wapi.craigslist.org',
      'https://capi.craigslist.org', 'https://accounts.craigslist.org.example.test']) {
      globalThis.chrome = {
        tabs: { get: async () => ({ url: tabOrigin + '/' }) },
        scripting: { executeScript: async () => assert.fail('Navigated tab must be rejected before injection') }
      };
      assert.equal((await executeBoundSpec(bound.spec, 7)).code, 'RECIPE_ORIGIN_MISMATCH', tabOrigin);
    }

    globalThis.FsbServiceDenylist = {
      isDenied: value => ({ denied: value === origin, reason: 'fixture blocked account' })
    };
    globalThis.FsbCapabilityFetch = {
      executeBoundSpec: async () => assert.fail('Consent denial must be checked before the request')
    };
    assert.equal((await invoke(slug, {}, { origin, tabId: 7 })).code, 'RECIPE_CONSENT_BLOCKED');
    delete globalThis.FsbServiceDenylist;

    migration.cohorts.find(cohort => cohort.id === 'craigslist-reads').enabled = false;
    assert.equal(catalog.resolve(slug, origin).handler, entry.legacyHandler.handler);
    globalThis.FsbCapabilityFetch = {
      executeBoundSpec: async (spec, tabId) => {
        assert.equal(tabId, 7);
        assert.equal(spec.origin, origin);
        assert.equal(spec.url, origin + '/savesearch/counts');
        return { success: true, status: 200, data: [{ id: 7, count: 3 }] };
      }
    };
    const rolledBack = await invoke(slug, {}, { origin, tabId: 7 });
    assert.equal(rolledBack.tier, 'T1a');
    assert.deepEqual(rolledBack.data, { searches: [{ id: 7, count: 3 }] });
  } finally {
    for (const [key, value] of Object.entries(prior)) {
      if (value === undefined) delete globalThis[key];
      else globalThis[key] = value;
    }
  }
});

test('eBay storefront reads replay first-party requests and projected results through the packaged router', async () => {
  const { compileStorefrontReadCandidate } = await compiler;
  const catalog = require('../extension/utils/capability-catalog.js');
  const { invoke } = require('../extension/utils/capability-router.js');
  const handlers = require('../extension/catalog/handlers/ebay.js');
  const origin = 'https://www.ebay.com';
  const index = require('../extension/catalog/recipe-index.generated.js');
  const firstSearch = '<h1>2 results</h1><li class="s-card"><a href="/itm/10000001"><span role="heading">First watch</span></a></li>';
  const nextSearch = '<h1>2 results</h1><li class="s-card"><a href="/itm/10000002"><span role="heading">Second watch</span></a></li>';
  const watchlistUrl = origin + '/itm/10000001';
  const suggestions = { url: 'https://static.example.test/autocomplete.js', activeFactors: { mode: 'fixture' }, unrelated: 'ignore' };
  const cases = [
    ['get_deals', {}, '/deals', '<article class="deal-card"><a href="/itm/10000002"><span role="heading">Fixture deal</span></a></article>', {
      deals: [{ title: 'Fixture deal', url: origin + '/itm/10000002', price: '', original_price: '', discount: '', image: '' }]
    }],
    ['get_seller_profile', { seller_id: '  sample.seller  ' }, '/usr/sample.seller',
      '<div class="str-seller-card__store-stats-content">99.5% positive feedback 12K items sold</div>', {
        seller_id: 'sample.seller', items_sold: '12K', positive_feedback_pct: '99.5%', followers: '', store_name: '',
        url: origin + '/usr/sample.seller'
      }],
    ['get_watchlist', {}, '/mye/myebay/Watchlist',
      '<h1>Watchlist</h1><a href="/itm/10000001?extra=1">Watch</a><a href="/itm/10000001?extra=2">Watch</a>', {
        items: [{ item_id: '10000001', url: watchlistUrl, title: '', price: '', image: '', time_left: '' }]
      }],
    ['get_watchlist', {}, '/mye/myebay/Watchlist', '<h1>Watchlist</h1>', { items: [] }],
    ['search_items', { query: '  watch & café  ', category: '' }, '/sch/i.html?_nkw=watch%20%26%20caf%C3%A9&_sacat=0', firstSearch, {
      total_results: 2, items: [{
        item_id: '10000001', title: 'First watch', url: watchlistUrl, price: '', image: '', condition: '', shipping: '', bids: ''
      }]
    }],
    ['search_items', { query: 'watch & café', category: '12', page: 2, sort: 'price_asc', condition: 'refurbished', min_price: 0, max_price: 50 },
      '/sch/i.html?_nkw=watch%20%26%20caf%C3%A9&_sacat=12&_sop=15&_pgn=2&_udlo=0&_udhi=50&LH_ItemCondition=2000%7C2500', nextSearch, {
        total_results: 2, items: [{
          item_id: '10000002', title: 'Second watch', url: origin + '/itm/10000002', price: '', image: '', condition: '', shipping: '', bids: ''
        }]
      }],
    ['search_suggestions', { query: '  &watch  ' }, '/sch/ajax/autocomplete?kwd=%26watch', suggestions, {
      url: suggestions.url, active_factors: { mode: 'fixture' }
    }],
    ['search_suggestions', { query: 'watch' }, '/sch/ajax/autocomplete?kwd=watch', {}, { url: '', active_factors: {} }]
  ];
  const prior = globalThis.FsbRecipeIndex;
  try {
    globalThis.FsbRecipeIndex = index;
    catalog.seedHeadHandlers();
    for (const [action, args, path, fixture, expected] of cases) {
      const slug = 'ebay.' + action;
      const { recipe, tier, legacyHandler } = catalog.resolve(slug, origin);
      assert.equal(tier, 'T1b', slug);
      assert.equal(legacyHandler.handler, handlers[slug], slug);
      assert.deepEqual((await compileStorefrontReadCandidate(slug, legacyHandler.handler)).recipe, recipe, slug);
      const documentOptions = typeof fixture === 'string' ? { body: fixture, headers: { 'Content-Type': 'text/html' } } : {};
      const { migrated, request } = await replayPair(recipe, legacyHandler.handler, args, fixture, origin, { invoke, ...documentOptions });
      assert.equal(migrated.tier, 'T1b', slug);
      assert.deepEqual(migrated.data, expected, slug);
      assert.equal(migrated.text, undefined, slug);
      assert.equal(migrated.headers, undefined, slug);
      assert.equal(request.url, origin + path, slug);
      assert.equal(request.redirect, 'manual', slug);
    }
    assert.equal(catalog.resolve('ebay.get_current_user', origin).tier, 'T1b');
    const watchlist = catalog.resolve('ebay.get_watchlist', origin);
    const malformed = await replayPair(watchlist.recipe, watchlist.legacyHandler.handler, {}, null, origin,
      { invoke, body: '<html>Sign in</html>', headers: { 'Content-Type': 'text/html' } });
    assert.equal(malformed.migrated.code, 'RECIPE_DOM_FALLBACK_PENDING');
    const suggest = catalog.resolve('ebay.search_suggestions', origin);
    const error = await replayPair(suggest.recipe, suggest.legacyHandler.handler, { query: 'watch' },
      { ...suggestions, error: 'Fixture failure' }, origin, { invoke });
    assert.equal(error.migrated.code, 'RECIPE_DOM_FALLBACK_PENDING');
    assert.equal(error.migrated.data, undefined);
    const rejected = await replayPair(suggest.recipe, suggest.legacyHandler.handler, { query: 'watch' }, suggestions, origin,
      { invoke, status: 403 });
    assert.equal(rejected.migrated.success, false);
    assert.equal(rejected.migrated.status, 403);
    assert.equal(rejected.migrated.data, undefined);
    const limited = await replayPair(suggest.recipe, suggest.legacyHandler.handler, { query: 'watch' }, null, origin,
      { body: 'x'.repeat(suggest.recipe.maxBytes + 1) });
    assert.equal(classifyRecipeBroken(limited.migrated, suggest.recipe).code, 'RECIPE_RESPONSE_TOO_LARGE');

    const redirect = await replayPair(suggest.recipe, suggest.legacyHandler.handler, { query: 'watch' }, suggestions, origin,
      { status: 302, headers: { Location: 'https://sign-in.example.test/' } });
    assert.equal(redirect.migrated.redirected, true);
    assert.equal(redirect.migrated.data, undefined);
  } finally {
    if (prior === undefined) delete globalThis.FsbRecipeIndex;
    else globalThis.FsbRecipeIndex = prior;
  }
});

test('eBay storefront recipes reject unreviewed routes, forged transports and denied scope before execution', async () => {
  const catalog = require('../extension/utils/capability-catalog.js');
  const { invoke } = require('../extension/utils/capability-router.js');
  const handlers = require('../extension/catalog/handlers/ebay.js');
  const index = require('../extension/catalog/recipe-index.generated.js');
  const origin = 'https://www.ebay.com';
  const url = origin + '/';
  const tabId = 7;
  const ctx = { origin, tabId, url };
  const previous = {
    FsbRecipeIndex: globalThis.FsbRecipeIndex, FsbConsentGate: globalThis.FsbConsentGate,
    chrome: globalThis.chrome, location: globalThis.location, fetch: globalThis.fetch
  };
  try {
    globalThis.FsbRecipeIndex = index;
    catalog.seedHeadHandlers();
    const seller = catalog.resolve('ebay.get_seller_profile', origin).recipe;
    const opts = { trustedProvenance: 'bundled', tabOrigin: origin };
    const args = { seller_id: 'fixture-seller' };
    const spec = interpretRecipe(seller, args, opts).spec;
    assert.equal(interpretRecipe({ ...seller, endpoint: '/usr/{{seller_id}}/logout' }, args, opts).success, false);
    assert.equal(interpretRecipe({ ...seller, params: { ...seller.params, required: [] } }, args, opts).success, false);
    assert.equal(interpretRecipe(seller, { ...args, url: '/logout' }, opts).success, false);
    for (const seller_id of [' . ', '..', '../logout', '/logout', 'shop%2Fescape']) {
      assert.equal(interpretRecipe(seller, { seller_id }, opts).success, false);
    }
    assert.equal(interpretRecipe(seller, args, { ...opts, tabOrigin: 'https://www.ebay.co.uk' }).success, false);
    assert.equal(interpretRecipe({ ...seller, id: 'ebay.watch_item' }, args, opts).success, false);

    let tabUrl = 'https://www.ebay.co.uk/';
    globalThis.chrome = {
      tabs: { get: async () => ({ url: tabUrl }) },
      scripting: { executeScript: async () => assert.fail('Denied storefront request injected a script') }
    };
    assert.equal((await executeBoundSpec(spec, tabId)).code, 'RECIPE_ORIGIN_MISMATCH');
    tabUrl = url;
    for (const forged of [{ dashboardRead: 'stripe' }, { url: origin + '/logout' }, { followRedirects: true }]) {
      assert.equal((await executeBoundSpec({ ...spec, ...forged }, tabId)).code, 'RECIPE_SCHEMA_INVALID');
    }
    const gateError = { success: false, code: 'RECIPE_CONSENT_BLOCKED' };
    globalThis.FsbConsentGate = { evaluate: async request => {
      assert.equal(request.origin, origin);
      assert.equal(request.method, 'GET');
      assert.equal(request.entry.tier, 'T1b');
      return { decision: 'blocked', error: gateError };
    } };
    assert.deepEqual(await invoke(seller.id, args, ctx), gateError);

    globalThis.FsbConsentGate = previous.FsbConsentGate;
    globalThis.FsbRecipeIndex = { ...index, migration: { ...index.migration, cohorts: index.migration.cohorts.map(cohort =>
      cohort.id === 'ebay-reads' ? { ...cohort, enabled: false } : cohort) } };
    for (const slug of Object.keys(handlers).filter(slug => handlers[slug].storefrontRead)) {
      const entry = catalog.resolve(slug, origin);
      assert.equal(entry.tier, 'T1a', slug);
      assert.equal(entry.handler, handlers[slug], slug);
    }
    globalThis.location = { origin, href: url };
    globalThis.chrome.scripting.executeScript = async ({ target, world, func, args: scriptArgs }) => {
      assert.equal(target.tabId, tabId);
      assert.equal(world, 'MAIN');
      return [{ result: await func(...scriptArgs) }];
    };
    globalThis.fetch = async (requestUrl, init) => {
      assert.equal(requestUrl, origin + '/usr/fixture-seller');
      assert.equal(init.method, 'GET');
      assert.equal(init.credentials, 'include');
      const response = new Response('<div class="str-seller-card__store-name">Fixture seller</div>');
      Object.defineProperty(response, 'url', { value: requestUrl });
      return response;
    };
    const rollback = await invoke(seller.id, args, ctx);
    assert.equal(rollback.tier, 'T1a');
    assert.equal(rollback.data.store_name, 'Fixture seller');
  } finally {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete globalThis[key];
      else globalThis[key] = value;
    }
  }
});

test('Airbnb persisted GETs retain projections, first-party headers and wishlist pagination', async () => {
  const { compileAirbnbReadCandidate } = await compiler;
  const handlers = require('../catalog/handlers/airbnb.js');
  const catalog = require('../extension/utils/capability-catalog.js');
  const { invoke, FsbConsentGate } = require('../extension/utils/capability-router.js');
  const origin = 'https://www.airbnb.com';
  const header = {
    viewer: { user: { id: 'user-1', isExperienceHostV2: true } },
    presentation: { header: { avatarImageUrl: 'https://fixture.example/avatar.jpg',
      menuItemGroups: [{ groupId: 'SECONDARY_MENU', items: [{ itemId: 'MESSAGES', badgeCount: 3 }] }] } }
  };
  const wishlistData = id => ({
    presentation: { wishlistIndexPage: { wishlists: [{ id, name: 'Fixture list', productIds: { stayIds: ['stay-1'] } }] } }
  });
  const cases = {
    get_current_user: [{}, header, ['user', 'id'], 'user-1'],
    get_header_info: [{}, header, ['unread_message_count'], 3],
    get_inbox_filters: [{}, { viewer: { messagingInbox: { inboxFiltersConfig: {
      filters: [{ id: 'all', title: 'All', unreadCount: 3 }]
    } } } }, ['filters', 0, 'unread_count'], '3'],
    get_map_viewport_info: [{ southwest_lat: -33.8, southwest_lng: -70.9, northeast_lat: -33.2, northeast_lng: -70.2, zoom_level: 9 },
      { maps: { getMapViewportInfo: { localizedLocationName: 'Fixture place' } } }, ['location_name'], 'Fixture place'],
    get_message_thread: [{ thread_id: 'fixture+thread/=' }, { threadData: {
      orderedParticipants: [{ accountId: 'account-1', enrichedParticipantInfo: { name: 'Fixture participant' } }],
      messages: { edges: [{ node: { id: 'message-1', account: { accountId: 'account-1' }, content: { text: 'Fixture message' } } }] }
    } }, ['messages', 0, 'sender_name'], 'Fixture participant'],
    get_user_thumbnail: [{ user_id: '104' }, { userBlock: { users: [{ userRepresentationUrl: {
      thumbnailUrl: 'https://fixture.example/thumbnail.jpg'
    } }] } }, ['thumbnail_url'], 'https://fixture.example/thumbnail.jpg'],
    get_wishlist_items: [{ listing_ids: ['listing+1', 'listing/2'] }, { presentation: { wishlistItemsInfo: [
      { listingId: 'listing+1', wishlistItems: [{ id: 'wishlist-1', name: 'Fixture wishlist' }] }
    ] } }, ['items', 0, 'wishlists', 0, 'id'], 'wishlist-1'],
    is_host: [{}, { viewer: { user: { isHomeHost: true } } }, ['is_host'], true],
    list_wishlists: [{}, wishlistData('wishlist-first'), ['wishlists', 0, 'id'], 'wishlist-first'],
    search_suggestions: [{ query: 'San José & coast' }, { presentation: { autoSuggestions: { staysAutoSuggestionResults: [{
      items: [{ __typename: 'UnknownItem', title: 'Excluded' },
        { __typename: 'LocationSuggestionItem', title: 'Fixture place', subtitle: 'Fixture region' }]
    }] } } }, ['suggestions', 0, 'display_name'], 'Fixture place']
  };

  const previous = globalThis.FsbRecipeIndex;
  const bundle = require('../extension/catalog/recipe-index.generated.js');
  try {
    catalog.seedHeadHandlers();
    const migration = structuredClone(bundle.migration);
    globalThis.FsbRecipeIndex = { ...bundle, migration };
    const cohort = migration.cohorts.find(row => row.id === 'airbnb-persisted-reads');
    assert.deepEqual(cohort.operations, Object.keys(cases).map(action => 'airbnb.' + action));
    const variables = {};
    for (const [action, [input, data, path, expected]] of Object.entries(cases)) {
      const slug = 'airbnb.' + action;
      const entry = catalog.resolve(slug, origin);
      assert.equal(entry.tier, 'T1b', slug);
      assert.ok(entry.legacyHandler, slug);
      assert.deepEqual((await compileAirbnbReadCandidate(slug, handlers[slug])).recipe, entry.recipe);
      const consent = await FsbConsentGate.evaluate({ slug, origin, entry });
      assert.equal(consent.decision, 'allow');
      assert.equal(consent.method, 'GET');
      assert.equal(consent.sideEffectClass, 'read');

      const payload = { data: { ...data, vendor_hidden_field: 'unreturned' } };
      const { request, migrated } = await replayPair(entry.recipe, entry.legacyHandler.handler, input, payload, origin, { invoke });
      assert.equal(migrated.tier, 'T1b', slug);
      assert.equal(path.reduce((value, key) => value[key], migrated.data), expected);
      assert.equal(migrated.headers, undefined);
      assert.equal(migrated.text, undefined);
      assert.equal(JSON.stringify(migrated).includes('unreturned'), false);
      assert.equal(request.method, 'GET');
      assert.equal(request.redirect, 'manual');
      assert.equal(request.body, undefined);
      assert.equal(request.headers['x-airbnb-api-key'], '[present]');
      assert.equal(request.headers['x-airbnb-graphql-platform-client'], 'minimalist-niobe');
      const url = new URL(request.url);
      const [, , , operationName, hash] = url.pathname.split('/');
      assert.equal(url.pathname, entry.recipe.endpoint);
      assert.equal(url.searchParams.get('operationName'), operationName);
      assert.equal(url.searchParams.get('locale'), 'en');
      assert.equal(url.searchParams.get('currency'), 'USD');
      assert.deepEqual(JSON.parse(url.searchParams.get('extensions')), { persistedQuery: { version: 1, sha256Hash: hash } });
      variables[action] = JSON.parse(url.searchParams.get('variables'));

      const failed = await replayPair(entry.recipe, entry.legacyHandler.handler, input, {
        ...payload, errors: [{ message: 'unreturned GraphQL error' }]
      }, origin, { invoke });
      assert.equal(failed.migrated.code, 'RECIPE_DOM_FALLBACK_PENDING', slug);
      assert.equal(JSON.stringify(failed.migrated).includes('unreturned'), false);
    }
    assert.deepEqual(variables.get_map_viewport_info, { request: { boundingBox: {
      southwest: { lat: -33.8, lng: -70.9 }, northeast: { lat: -33.2, lng: -70.2 }
    }, zoomLevel: 9 } });
    assert.equal(variables.get_message_thread.globalThreadId, cases.get_message_thread[0].thread_id);
    assert.equal(variables.get_message_thread.numRequestedMessages, 50);
    assert.deepEqual(variables.get_user_thumbnail.ids, [btoa('User:104')]);
    assert.deepEqual(variables.get_wishlist_items.listingIds, cases.get_wishlist_items[0].listing_ids);
    assert.deepEqual(variables.search_suggestions.autoSuggestionsRequest.rawParams,
      [{ filterName: 'query', filterValues: [cases.search_suggestions[0].query] }]);
    assert.equal(variables.list_wishlists.limit, 12);
    assert.equal(variables.list_wishlists.offset, 0);
    const { recipe, legacyHandler } = catalog.resolve('airbnb.list_wishlists', origin);
    const second = await replayPair(recipe, legacyHandler.handler, { offset: 12 },
      { data: wishlistData('wishlist-second') }, origin, { invoke });
    assert.equal(JSON.parse(new URL(second.request.url).searchParams.get('variables')).offset, 12);
    assert.equal(second.migrated.data.wishlists[0].id, 'wishlist-second');

    const forbidden = await replayPair(recipe, legacyHandler.handler, {}, { error: 'unreturned HTTP error' },
      origin, { invoke, status: 403 });
    assert.equal(forbidden.migrated.code, 'RECIPE_FORBIDDEN');
    assert.equal(JSON.stringify(forbidden.migrated).includes('unreturned'), false);
    cohort.enabled = false;
    for (const slug of cohort.operations) assert.equal(catalog.resolve(slug, origin).tier, 'T1a');
    assert.equal(catalog.resolve('airbnb.get_listing_from_page', origin).tier, 'T1b');
    const rollback = await replayPair(recipe, legacyHandler.handler, {}, { data: wishlistData('rollback') },
      origin, { invoke, legacyActive: true });
    assert.equal(rollback.migrated.tier, 'T1a');
    assert.equal(rollback.migrated.data.wishlists[0].id, 'rollback');
  } finally {
    if (previous === undefined) delete globalThis.FsbRecipeIndex;
    else globalThis.FsbRecipeIndex = previous;
  }
});

test('Airbnb persisted GETs fail closed on rejected consent, wrong tabs and changed requests', async () => {
  await compiler;
  const catalog = require('../extension/utils/capability-catalog.js');
  const { invoke } = require('../extension/utils/capability-router.js');
  const recipe = require('../catalog/recipes/cohorts/airbnb.get_current_user.json');
  const index = require('../extension/catalog/recipe-index.generated.js');
  const origin = recipe.origin;
  const previous = { chrome: globalThis.chrome, fetch: globalThis.fetch, location: globalThis.location,
    FsbRecipeIndex: globalThis.FsbRecipeIndex, FsbConsentPolicyStore: globalThis.FsbConsentPolicyStore };
  const opts = { trustedProvenance: 'bundled', tabOrigin: origin };
  const bound = interpretRecipe(recipe, {}, opts);
  assert.equal(bound.success, true);
  assert.equal(interpretRecipe(recipe, {}, { ...opts, tabOrigin: 'https://airbnb.com' }).code, 'RECIPE_ORIGIN_MISMATCH');
  for (const changed of [
    { ...recipe, method: 'POST' },
    { ...recipe, endpoint: '/api/v3/Unreviewed' },
    { ...recipe, request: { query: { operationName: 'Unreviewed' } } }
  ]) {
    assert.equal(interpretRecipe(changed, {}, opts).code, 'RECIPE_SCHEMA_INVALID');
  }
  try {
    catalog.seedHeadHandlers();
    globalThis.FsbRecipeIndex = index;
    let tabOrigin = 'https://other.example';
    let injections = 0;
    globalThis.chrome = {
      tabs: { get: async () => ({ url: tabOrigin + '/' }) },
      scripting: { executeScript: async ({ func, args }) => {
        injections++;
        return [{ result: await func(...args) }];
      } }
    };

    assert.equal((await executeBoundSpec(bound.spec, 7)).code, 'RECIPE_ORIGIN_MISMATCH');
    tabOrigin = origin;
    assert.equal((await executeBoundSpec({ ...bound.spec, url: origin + '/unreviewed' }, 7)).code, 'RECIPE_SCHEMA_INVALID');
    globalThis.FsbConsentPolicyStore = {
      readPolicies: async () => ({}),
      getConsentForOrigin: () => ({ mode: 'off' })
    };
    assert.equal((await invoke(recipe.id, {}, { origin, tabId: 7 })).code, 'RECIPE_CONSENT_REQUIRED');
    assert.equal(injections, 0);

    globalThis.location = { origin };
    for (const responseUrl of ['', 'https://other.example/account']) {
      globalThis.fetch = async () => {
        const response = new Response(JSON.stringify({ data: { viewer: { user: { id: 'unreturned' } } } }));
        Object.defineProperty(response, 'url', { value: responseUrl });
        return response;
      };
      const failed = await executeBoundSpec(bound.spec, 7);
      assert.equal(failed.success, false);
      assert.equal(failed.redirected, true);
      assert.equal(failed.data, undefined);
    }
  } finally {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete globalThis[key];
      else globalThis[key] = value;
    }
  }
});

test('Instacart recipes use the pinned account, cart and order reads on the selected tab', async () => {
  const { compileStorefrontReadCandidate } = await compiler;
  const catalog = require('../extension/utils/capability-catalog.js');
  const { FsbConsentGate, invoke } = require('../extension/utils/capability-router.js');
  const { readFileSync } = require('node:fs');
  const { join } = require('node:path');
  require('../extension/catalog/handlers/instacart.js');
  const vendoredApi = readFileSync(join(__dirname,
    '../vendor/opentabs-snapshot/plugins/instacart/src/instacart-api.ts'), 'utf8');
  const pinnedHashes = new Map(Array.from(vendoredApi.matchAll(/  (\w+): '([a-f0-9]{64})',/g), match => match.slice(1)));
  const origin = 'https://www.instacart.com';
  const opts = { trustedProvenance: 'bundled', tabOrigin: origin };
  const bundle = require('../extension/catalog/recipe-index.generated.js');
  const previous = { index: globalThis.FsbRecipeIndex, chrome: globalThis.chrome, store: globalThis.FsbConsentPolicyStore };
  const cursor = 'fixture +/=& page 2';
  const order = { id: 'fixture-order', status: 'delivered', retailer: { name: 'Fixture Store' },
    viewSection: { totalString: '$13.50', itemCountString: '2 items' } };
  const deliveryId = 'fixture/order + 2';
  const cart = { id: 'fixture/cart&2', itemCount: '2', retailer: { id: 'fixture-retailer', name: 'Fixture Store' } };
  const orderPayload = { orderDeliveriesConnection: { nodes: [order], pageInfo: { hasNextPage: true, endCursor: cursor } } };
  const fixtures = [
    { action: 'get_current_user', operation: 'CurrentUser', args: {}, variables: {}, field: 'user',
      data: { currentUser: { id: 'fixture-user', firstName: 'Fixture', internal: 'unreturned' } },
      expected: { id: 'fixture-user', email: '', first_name: 'Fixture', last_name: '', full_name: '',
        guest: false, orders_count: 0, avatar_url: '', customer_since: '' } },
    { action: 'list_addresses', operation: 'UserAddresses', args: {}, variables: {}, field: 'addresses',
      data: { userAddresses: [{ id: 'fixture-address', viewSection: { lineOneString: 'Fixture Street' } }] },
      expected: [{ id: 'fixture-address', street_address: 'Fixture Street', apartment_number: '',
        city_state: '', postal_code: '', latitude: 0, longitude: 0, instructions: '' }] },
    { action: 'list_active_carts', operation: 'PersonalActiveCarts', args: {}, variables: {}, field: 'carts',
      data: { userCarts: { carts: [cart] } }, expected: [{ id: cart.id, item_count: 2,
        retailer_name: 'Fixture Store', retailer_id: 'fixture-retailer', shop_id: '' }] },
    { action: 'get_cart', operation: 'CartData', args: { cart_id: cart.id }, variables: { id: cart.id }, field: 'cart',
      data: { userCart: { ...cart, cartItemCollection: { cartItems: [{ id: 'fixture-item', quantity: '2',
        basketProduct: { name: 'Fixture Product', v4ItemId: 'fixture-product' } }] } } },
      expected: { id: cart.id, item_count: 2, retailer_name: 'Fixture Store', retailer_id: 'fixture-retailer',
        shop_id: '', cart_type: '', updated_at: '', items: [{ id: 'fixture-item', item_id: 'fixture-product',
          product_id: '', name: 'Fixture Product', quantity: 2, quantity_type: 'each', image_url: '' }] } },
    { action: 'list_orders', operation: 'OrderDeliveriesConnection', args: {}, variables: { first: 10, after: null },
      field: 'orders', data: orderPayload, expected: [{ id: 'fixture-order', status: 'delivered',
        retailer_name: 'Fixture Store', created_at: '', total: '$13.50', item_count: 2 }] },
    { action: 'get_order', operation: 'OrderDelivery', args: { order_id: deliveryId }, variables: { id: deliveryId },
      field: 'order', data: { orderDelivery: { ...order, id: deliveryId, orderItems: { totalCount: 3 } } },
      expected: { id: deliveryId, status: 'delivered', retailer_name: 'Fixture Store', created_at: '', total: '$13.50', item_count: 3 } }
  ];
  try {
    globalThis.FsbRecipeIndex = bundle;
    catalog.seedHeadHandlers();
    for (const fixture of fixtures) {
      const slug = 'instacart.' + fixture.action;
      const entry = catalog.resolve(slug, origin);
      const { recipe, legacyHandler } = entry;
      assert.equal(entry.tier, 'T1b');
      assert.ok(legacyHandler);
      assert.deepEqual((await compileStorefrontReadCandidate(slug, legacyHandler.handler)).recipe, recipe);
      const consent = await FsbConsentGate.evaluate({ slug, origin, entry });
      assert.equal(consent.sideEffectClass, 'read');
      assert.equal(consent.method, 'GET');

      const result = await replayPair(recipe, legacyHandler.handler, fixture.args, { data: fixture.data }, origin, { invoke });
      const url = new URL(result.request.url);
      assert.equal(url.pathname, '/graphql');
      assert.deepEqual([...url.searchParams.keys()], ['operationName', 'variables', 'extensions']);
      assert.equal(url.searchParams.get('operationName'), fixture.operation);
      assert.deepEqual(JSON.parse(url.searchParams.get('variables')), fixture.variables);
      assert.deepEqual(JSON.parse(url.searchParams.get('extensions')), {
        persistedQuery: { version: 1, sha256Hash: pinnedHashes.get(fixture.operation) }
      });
      assert.equal(result.request.method, 'GET');
      assert.equal(result.request.body, undefined);
      assert.equal(result.request.redirect, 'manual');
      assert.deepEqual(result.request.headers, {
        accept: 'application/json', 'content-type': 'application/json', 'x-client-identifier': 'web'
      });
      assert.deepEqual(result.migrated.data[fixture.field], fixture.expected);
      assert.equal(result.migrated.text, undefined);

      for (const response of [200, 302, 403]) {
        const failure = await replayPair(recipe, legacyHandler.handler, fixture.args, {
          errors: [{ message: 'fixture denied' }]
        }, origin, { invoke, status: response });
        assert.equal(failure.migrated.success, false);
        assert.equal(failure.migrated.data, undefined);
        assert.equal(failure.migrated.text, undefined);
      }
      assert.equal(interpretRecipe(recipe, fixture.args, { ...opts, tabOrigin: 'https://instacart.com' }).success, false);
      assert.equal(interpretRecipe(recipe, fixture.args, { ...opts, trustedProvenance: 'learned' }).success, false);
    }

    const { recipe, legacyHandler } = catalog.resolve('instacart.list_orders', origin);
    const first = await replayPair(recipe, legacyHandler.handler, { after: '' }, { data: orderPayload }, origin, { invoke });
    assert.deepEqual(JSON.parse(new URL(first.request.url).searchParams.get('variables')), { first: 10, after: null });
    assert.equal(first.migrated.data.has_next_page, true);
    const args = { first: 3, after: first.migrated.data.end_cursor };
    const secondPage = { orderDeliveriesConnection: { nodes: [], pageInfo: { hasNextPage: false } } };
    const second = await replayPair(recipe, legacyHandler.handler, args, { data: secondPage }, origin, { invoke });
    assert.deepEqual(JSON.parse(new URL(second.request.url).searchParams.get('variables')), { first: 3, after: cursor });
    assert.deepEqual(second.migrated.data, { orders: [], has_next_page: false, end_cursor: '' });

    const selectedUrl = origin + '/store';
    globalThis.chrome = {
      tabs: { get: async () => ({ url: selectedUrl }) },
      scripting: { executeScript: async () => assert.fail('Invalid binding must not inject') }
    };
    globalThis.FsbConsentPolicyStore = {
      readPolicies: async () => ({}),
      getConsentForOrigin: () => ({ mode: 'off', mutating: false })
    };
    assert.equal((await invoke(recipe.id, args, { tabId: 7, origin, url: selectedUrl })).code, 'RECIPE_CONSENT_REQUIRED');
    const bound = interpretRecipe(recipe, args, opts).spec;
    const mutated = structuredClone(recipe);
    mutated.request.query.operationName = 'UpdateCartItemsMutation';
    assert.equal(interpretRecipe(mutated, args, opts).success, false);
    const forgedHash = new URL(bound.url);
    forgedHash.searchParams.set('extensions', 'wrong fixture hash');
    assert.equal((await executeBoundSpec({ ...bound, url: forgedHash.href }, 7)).code, 'RECIPE_SCHEMA_INVALID');
    globalThis.chrome.tabs.get = async () => ({ url: 'https://other.example/store' });
    assert.equal((await executeBoundSpec(bound, 7)).code, 'RECIPE_ORIGIN_MISMATCH');
    for (const action of ['delete_cart', 'update_cart_items', 'navigate_to_checkout']) {
      assert.equal(catalog.resolve('instacart.' + action, origin)?.recipe, undefined);
    }

    const migration = structuredClone(bundle.migration);
    migration.cohorts.find(cohort => cohort.id === 'instacart-reads').enabled = false;
    globalThis.FsbRecipeIndex = { ...bundle, migration };
    for (const fixture of fixtures) {
      const rollback = catalog.resolve('instacart.' + fixture.action, origin);
      assert.equal(rollback.tier, 'T1a');
      assert.equal(typeof rollback.handler.handle, 'function');
    }
  } finally {
    for (const [name, before] of [
      ['FsbRecipeIndex', previous.index], ['chrome', previous.chrome], ['FsbConsentPolicyStore', previous.store]
    ]) {
      if (before === undefined) delete globalThis[name];
      else globalThis[name] = before;
    }
  }
});

test('Domino’s reviewed GraphQL reads preserve fixed request and legacy projection parity', async () => {
  const { readFileSync } = require('node:fs');
  const { join } = require('node:path');
  const { dominosGraphqlReadCohortCases } = await cohortGuide;
  require('../extension/catalog/handlers/dominos.js');
  const catalog = require('../extension/utils/capability-catalog.js');
  const { FsbConsentGate, invoke } = require('../extension/utils/capability-router.js');
  const bundle = require('../extension/catalog/recipe-index.generated.js');
  const fixture = {
    search_address: [
      { address: '99 Example & Oak / Blvd', service_method: 'CARRYOUT' },
      { address: '99 Example & Oak / Blvd', serviceMethod: 'CARRYOUT' },
      { getPlaceIdByAddress: { suggestions: [{ placeId: 'example-place', mainText: 'Example Boulevard', ignored: true }] } }
    ],
    find_stores_by_address: [
      { place_id: 'example-place' },
      { placeId: 'example-place' },
      { storesByPlaceId: { customerLocation: { city: 'Example City' }, stores: [{ id: 123, isOpen: true, latitude: '3.5', postalCode: '01234' }] } }
    ],
    get_menu_categories: [
      {},
      {},
      { categoriesV2: [{ id: 123, name: 'Fixture category', isNew: true }, null] }
    ],
    get_category_products: [
      { category_id: 'Fixture category', store_id: '123' },
      { categoryId: 'Fixture category', storeId: '123' },
      { category: { name: 'Fixture category', products: [{ id: 1, price: '2.99', name: 'Fixture product', isPopular: true }] } }
    ],
    get_product: [
      { product_code: 'fixture-product', store_id: '123' },
      { input: { productCode: 'fixture-product', storeId: '123' } },
      { product: { name: 'Fixture product', minQuantity: 1, maxQuantity: '5', ignored: true } }
    ]
  };
  const previousIndex = globalThis.FsbRecipeIndex;
  try {
    const migration = structuredClone(bundle.migration);
    globalThis.FsbRecipeIndex = { ...bundle, migration };
    catalog.seedHeadHandlers();
    const cases = dominosGraphqlReadCohortCases();
    // A read without a query contract would drop out of the cases and lose its recipe unnoticed.
    assert.deepEqual(cases.map(({ slug }) => slug), Object.keys(fixture).map(name => 'dominos.' + name));
    for (const { slug, handler } of cases) {
      const name = slug.split('.')[1];
      const [args, variables, data] = fixture[name];
      const origin = handler.origin;
      const entry = catalog.resolve(slug, origin);
      assert.equal(entry.tier, 'T1b', slug);
      assert.equal(entry.legacyHandler.tier, 'T1a', slug);
      const { operationName, query } = entry.recipe.request.graphql;
      const source = join(__dirname, '..', 'vendor/opentabs-snapshot/plugins/dominos/src/tools', name.replaceAll('_', '-') + '.ts');
      const vendorQuery = /`(query [^`]+)`/.exec(readFileSync(source, 'utf8'))[1];
      assert.equal(query, vendorQuery.replace(/\s+/g, ' ').trim());
      assert.deepEqual(await FsbConsentGate.evaluate({ slug, origin, entry }), {
        decision: 'allow', method: 'POST', sideEffectClass: 'read'
      });
      const { request, migrated } = await replayPair(entry.recipe, entry.legacyHandler.handler, args,
        { data, unrelated: 'unreturned' }, origin, { invoke });
      assert.equal(request.url, origin + '/api/web-bff/graphql');
      assert.equal(request.headers['x-dpz-api'], operationName);
      assert.equal(request.redirect, 'manual');
      assert.deepEqual(JSON.parse(request.body), { operationName, variables, query });
      assert.equal(migrated.tier, 'T1b');
      assert.equal(migrated.text, undefined);
      assert.equal(JSON.stringify(migrated).includes('unreturned'), false);
      if (name === 'get_category_products') {
        const defaults = await replayPair(entry.recipe, entry.legacyHandler.handler, { category_id: 'Fixture category' }, { data });
        assert.deepEqual(JSON.parse(defaults.request.body).variables, { categoryId: 'Fixture category' });
      }
      for (const [payload, http] of [
        [{ data }, { status: 403 }],
        [{ data }, { status: 302 }],
        [{ data, errors: [{ message: 'fixture restricted' }] }, {}],
        [{ data: { ...data, success: false, unrelated: 'unreturned' } }, {}]
      ]) {
        const failed = await replayPair(entry.recipe, entry.legacyHandler.handler, args, payload, origin, http);
        assert.equal(failed.migrated.success, false);
        assert.equal(failed.migrated.data, undefined);
        assert.equal(failed.migrated.text, undefined);
      }
    }
    const cohort = migration.cohorts.find(value => value.id === 'dominos-reads');
    cohort.enabled = false;
    assert.ok(cohort.operations.every(slug => catalog.resolve(slug, 'https://www.dominos.com').tier === 'T1a'));
  } finally {
    if (previousIndex === undefined) delete globalThis.FsbRecipeIndex;
    else globalThis.FsbRecipeIndex = previousIndex;
  }
});

test('Domino’s reviewed GraphQL reads reject forged requests and denied browser scope', async () => {
  const catalog = require('../extension/utils/capability-catalog.js');
  const { invoke } = require('../extension/utils/capability-router.js');
  const recipe = require('../catalog/recipes/cohorts/dominos.get_product.json');
  const origin = recipe.origin;
  const args = { product_code: 'fixture-product', store_id: '123' };
  const opts = { trustedProvenance: 'bundled', tabOrigin: origin };
  const bound = interpretRecipe(recipe, args, opts);
  assert.equal(bound.success, true);
  const changedRecipes = [
    { ...recipe, endpoint: '/checkout' },
    { ...recipe, request: { ...recipe.request, csrf: 'leetcode-cookie' } },
    { ...recipe, request: { ...recipe.request, graphql: { ...recipe.request.graphql, operationName: 'Deal' } } },
    { ...recipe, request: { ...recipe.request, graphql: { ...recipe.request.graphql, variables: {
      input: { productCode: '{{product_code}}', storeId: 'foreign-store' }
    } } } },
    { ...recipe, request: { ...recipe.request, graphql: { ...recipe.request.graphql,
      query: recipe.request.graphql.query + '\nmutation Write { createCart { id } }'
    } } }
  ];
  for (const candidate of changedRecipes) {
    assert.equal(catalog.isReviewedPostRead(candidate), false);
    assert.equal(interpretRecipe(candidate, args, opts).success, false);
  }
  assert.equal(interpretRecipe(recipe, { ...args, query: 'mutation Write { createCart { id } }' }, opts).success, false);
  assert.equal(interpretRecipe(recipe, args, { ...opts, tabOrigin: 'https://dominos.com' }).success, false);
  const original = {
    chrome: globalThis.chrome, FsbServiceDenylist: globalThis.FsbServiceDenylist, FsbRecipeIndex: globalThis.FsbRecipeIndex
  };
  let tabsUrl = origin + '/current-tab';
  let injections = 0;
  globalThis.chrome = {
    tabs: { get: async id => ({ id, url: tabsUrl }) },
    scripting: { executeScript: async () => { injections++; return []; } }
  };
  try {
    for (const forged of [
      { ...bound.spec, body: JSON.stringify({ operationName: 'Deal', variables: {}, query: 'query Deal { deal }' }) },
      { ...bound.spec, followRedirects: true },
      { ...bound.spec, publicAppView: true },
      { ...bound.spec, headers: { ...bound.spec.headers, 'x-dpz-api': 'CreateCart' } },
      { ...bound.spec, url: origin + '/checkout' }
    ]) {
      assert.equal((await executeBoundSpec(forged, 7)).code, 'RECIPE_SCHEMA_INVALID');
    }
    tabsUrl = 'https://fixture.example/current-tab';
    assert.equal((await executeBoundSpec(bound.spec, 7)).code, 'RECIPE_ORIGIN_MISMATCH');
    globalThis.FsbRecipeIndex = require('../extension/catalog/recipe-index.generated.js');
    globalThis.FsbServiceDenylist = { isDenied: () => ({ denied: true, reason: 'fixture deny' }) };
    const denied = await invoke(recipe.id, args, { origin, tabId: 7, url: origin + '/current-tab' });
    assert.equal(denied.code, 'RECIPE_CONSENT_BLOCKED');
    assert.equal(injections, 0);
  } finally {
    for (const [name, value] of Object.entries(original)) {
      if (value === undefined) delete globalThis[name];
      else globalThis[name] = value;
    }
  }
});

test('Panda Express public GETs keep both restaurant selectors and the existing store and menu projections', async () => {
  const { compilePandaExpressRestaurantCandidate, compileReadCandidate, sampleReadArguments } = await compiler;
  const { pandaExpressCohortCases } = await cohortGuide;
  const catalog = require('../extension/utils/capability-catalog.js');
  const { FsbConsentGate, invoke } = require('../extension/utils/capability-router.js');
  const bundle = require('../extension/catalog/recipe-index.generated.js');
  const previous = globalThis.FsbRecipeIndex;
  const origin = 'https://www.pandaexpress.com';
  const trusted = { trustedProvenance: 'bundled', tabOrigin: origin };
  const lookupSlug = 'pandaexpress.get_restaurant';
  try {
    require('../extension/catalog/handlers/pandaexpress.js');
    const migration = structuredClone(bundle.migration);
    globalThis.FsbRecipeIndex = { ...bundle, migration };
    catalog.seedHeadHandlers();
    for (const { slug, handler, payloads, options } of pandaExpressCohortCases()) {
      const entry = catalog.resolve(slug, origin);
      assert.equal(entry.tier, 'T1b', slug);
      assert.equal(entry.legacyHandler.tier, 'T1a', slug);
      const compiled = slug === lookupSlug
        ? await compilePandaExpressRestaurantCandidate(handler) : await compileReadCandidate(slug, handler, options);
      assert.deepEqual(compiled.recipe, entry.recipe, slug);
      const consent = await FsbConsentGate.evaluate({ slug, origin, entry });
      assert.equal(consent.method, 'GET', slug);
      assert.equal(consent.sideEffectClass, 'read', slug);
      const escaped = 'fixture /&é%';
      const samples = slug === lookupSlug ? [
        { slug: escaped }, { ext_ref: escaped }, { slug: '', ext_ref: escaped }, { slug: 'preferred-slug', ext_ref: 'ignored-ref' }
      ] : sampleReadArguments(handler.params, options);
      for (const args of samples) {
        for (const payload of payloads) {
          const { migrated, request } = await replayPair(entry.recipe, entry.legacyHandler.handler, args, payload, origin, { invoke });
          const url = new URL(request.url);
          assert.equal(migrated.success, true, slug);
          assert.equal(request.credentials, 'omit', slug);
          assert.equal(request.redirect, 'manual', slug);
          assert.deepEqual(request.headers, { accept: 'application/json' }, slug);
          assert.equal(migrated.text, undefined, slug);
          assert.doesNotMatch(JSON.stringify(migrated), /fixture-internal/, slug);
          if (slug === 'pandaexpress.find_restaurants') {
            assert.equal(url.searchParams.get('radius'), String(args.radius ?? 10));
            assert.equal(url.searchParams.get('limit'), String(args.limit ?? 10));
          } else if (slug === lookupSlug) {
            const selector = args.slug ? 'byslug' : 'byref';
            assert.equal(url.pathname, '/restaurants/' + selector + '/' + encodeURIComponent(args.slug || args.ext_ref));
            assert.equal(migrated.data.restaurant.id, 41);
          }
          if (slug === 'pandaexpress.get_restaurant_menu' && payload.categories.length) {
            assert.deepEqual(migrated.data.categories.map(row => row.product_count), [2, 1]);
            assert.deepEqual(migrated.data.products.map(row => [row.id, row.category]), [[19, 'Meals'], [20, 'Meals'], [21, 'Other']]);
            assert.equal(migrated.data.products[0].image_url, 'https://images.example.test/meal.jpg');
          }
          if (slug === 'pandaexpress.get_product_modifiers' && payload.optiongroups.length) {
            assert.deepEqual(migrated.data.groups[0].options.map(row => [row.cost, row.is_default]), [[0, true], [1.5, false], [0, false]]);
          }
        }
      }
      for (const payload of [{ unexpected: 'fixture-internal' }, { ...payloads[0], success: false, message: 'fixture-internal' }]) {
        const failed = await replayPair(entry.recipe, entry.legacyHandler.handler, samples[0], payload, origin, { invoke });
        assert.equal(failed.migrated.success, false, slug);
        assert.doesNotMatch(JSON.stringify(failed.migrated), /fixture-internal/, slug);
      }
      const denied = await replayPair(entry.recipe, entry.legacyHandler.handler, samples[0], {}, origin, { invoke, status: 403 });
      assert.equal(denied.migrated.success, false, slug);
      assert.equal(denied.migrated.status, 403, slug);
      assert.equal(interpretRecipe(entry.recipe, samples[0], { ...trusted, tabOrigin: 'https://example.test' }).success, false, slug);
      for (const changed of [
        { endpoint: '/baskets' },
        { authStrategy: 'same-origin-cookie' },
        { request: { ...entry.recipe.request, query: { ...entry.recipe.request.query, unexpected: 'fixture' } } },
        { params: { ...entry.recipe.params, properties: { ...entry.recipe.params.properties, extra: { type: 'string' } } } }
      ]) {
        assert.equal(interpretRecipe({ ...entry.recipe, ...changed }, samples[0], trusted).success, false, slug);
      }
    }
    const lookup = catalog.resolve(lookupSlug, origin);
    assert.equal(interpretRecipe(lookup.recipe, {}, trusted).reason, 'pandaexpress-required-input-missing');
    for (const args of [{ slug: '..' }, { ext_ref: '.' }]) {
      assert.equal(interpretRecipe(lookup.recipe, args, trusted).success, false);
    }
    const redirect = await replayPair(lookup.recipe, lookup.legacyHandler.handler, { slug: 'fixture' }, {}, origin, {
      invoke, status: 302, headers: { Location: 'https://example.test/' }
    });
    assert.equal(redirect.migrated.success, false);
    migration.cohorts.find(cohort => cohort.id === 'pandaexpress-reads').enabled = false;
    for (const { slug } of pandaExpressCohortCases()) assert.equal(catalog.resolve(slug, origin).tier, 'T1a', slug);
  } finally {
    if (previous === undefined) delete globalThis.FsbRecipeIndex;
    else globalThis.FsbRecipeIndex = previous;
  }
});

test('Panda Express aborts a bound read when the selected tab moves to another origin', async () => {
  const recipe = require('../catalog/recipes/cohorts/pandaexpress.get_restaurant.json');
  require('../extension/catalog/handlers/pandaexpress.js');
  const bound = interpretRecipe(recipe, { ext_ref: 'fixture' }, { trustedProvenance: 'bundled', tabOrigin: recipe.origin });
  assert.equal(bound.success, true);
  const previous = globalThis.chrome;
  let injections = 0;
  globalThis.chrome = {
    tabs: { get: async id => {
      assert.equal(id, 7);
      return { id, url: 'https://example.test/' };
    } },
    scripting: { executeScript: async () => { injections++; } }
  };
  try {
    const result = await executeBoundSpec(bound.spec, 7);
    assert.equal(result.code, 'RECIPE_ORIGIN_MISMATCH');
    assert.equal(injections, 0);
  } finally {
    if (previous === undefined) delete globalThis.chrome;
    else globalThis.chrome = previous;
  }
});

test('packaged Yelp reads preserve public projections and the search offset', async () => {
  const { compileYelpReadCandidate } = await compiler;
  const handlers = require('../catalog/handlers/yelp.js');
  const catalog = require('../extension/utils/capability-catalog.js');
  const { invoke } = require('../extension/utils/capability-router.js');
  const bundle = require('../extension/catalog/recipe-index.generated.js');
  const origin = 'https://www.yelp.com';
  const previous = globalThis.FsbRecipeIndex;
  const page = props => '<script>window.yelp = window.yelp || {}; window.yelp.react_root_props = '
    + JSON.stringify({ legacyProps: props, unrelated: 'unreturned' }) + '; window.yelp.ready = true;</script>';
  const html = { 'Content-Type': 'text/html' };
  const searchPage = (start, name) => page({
    searchAppProps: { searchPageProps: {
      mainContentComponentsListProps: {
        notice: { type: 'notice' },
        result: { bizId: 'fixture-' + start, searchResultBusiness: {
          name, businessUrl: '/biz/fixture-' + start + '?ref=search', rating: 4.5, priceRange: '$$',
          categories: [{ title: 'Pizza' }, {}], unprojected: 'unreturned'
        } }
      },
      searchContext: { totalResults: 18, startResult: start, resultsPerPage: 10 }
    } }
  });
  try {
    const migration = structuredClone(bundle.migration);
    globalThis.FsbRecipeIndex = { ...bundle, migration };
    catalog.seedHeadHandlers();
    const origins = { trustedProvenance: 'bundled', tabOrigin: origin };
    for (const [id, handler] of Object.entries(handlers)) {
      const resolved = catalog.resolve(id, origin);
      assert.equal(resolved.tier, 'T1b', id);
      assert.equal(resolved.legacyHandler.handler, handler);
      assert.deepEqual((await compileYelpReadCandidate(id, handler)).recipe, resolved.recipe);
      const args = id === 'yelp.get_business' ? { alias: 'fixture' }
        : id === 'yelp.autocomplete' ? { prefix: 'fixture', location: '' } : { query: '', location: '' };
      for (const invalid of [
        { ...resolved.recipe, endpoint: '/account' },
        { ...resolved.recipe, request: { ...resolved.recipe.request, query: { url: 'unreviewed' } } },
        { ...resolved.recipe, request: { ...resolved.recipe.request, header: { Accept: 'text/plain' } } }
      ]) {
        assert.equal(interpretRecipe(invalid, args, origins).success, false);
      }
      assert.equal(interpretRecipe(resolved.recipe, args, { ...origins, tabOrigin: 'https://m.yelp.com' }).success, false);
      assert.equal(interpretRecipe(resolved.recipe, args, { ...origins, trustedProvenance: 'learned' }).success, false);
      const malformed = await replayPair(resolved.recipe, handler, args, null, origin, {
        body: '<html>Vendor challenge</html>', headers: html
      });
      assert.equal(malformed.migrated.code, 'RECIPE_DOM_FALLBACK_PENDING', id);
      assert.equal(malformed.migrated.text, undefined);
    }

    const replay = async (id, args, payload, http) => {
      const entry = catalog.resolve(id, origin);
      const { request, migrated } = await replayPair(entry.recipe, entry.legacyHandler.handler, args, payload, origin, {
        ...http, invoke
      });
      assert.equal(migrated.tier, 'T1b');
      assert.equal(request.credentials, 'include');
      assert.equal(request.redirect, 'manual');
      assert.equal(request.body, undefined);
      assert.equal(JSON.stringify(migrated).includes('unreturned'), false);
      return { request, data: migrated.data };
    };
    const suggestId = 'yelp.autocomplete';
    const suggest = await replay(suggestId, { prefix: "café & chef's", location: '' }, { response: [
      { suggestions: [{ title: 'Coffee shop', type: 'business', thumbnail: '/fixture.png', other: 'unreturned' }] },
      {},
      { suggestions: [null] }
    ] });
    assert.equal(new URL(suggest.request.url).searchParams.get('prefix'), "café & chef's");
    assert.equal(new URL(suggest.request.url).searchParams.has('loc'), false);
    assert.deepEqual(suggest.data.suggestions, [
      { query: '', title: 'Coffee shop', subtitle: '', type: 'business', redirect_url: '', thumbnail: '/fixture.png' },
      { query: '', title: '', subtitle: '', type: '', redirect_url: '', thumbnail: '' }
    ]);
    assert.deepEqual((await replay(suggestId, { prefix: 'fixture', location: 'Test City' }, {})).data, { suggestions: [] });

    const businessId = 'yelp.get_business';
    const businessArgs = { alias: 'fixture-café' };
    const business = await replay(businessId, businessArgs, null, {
      headers: html, body: page({
        bizDetailsProps: { bizDetailsPageProps: { businessName: 'Fixture café' }, bizDetailsMetaProps: { businessId: 'biz-1' } }
      })
    });
    assert.equal(new URL(business.request.url).pathname, '/biz/fixture-caf%C3%A9');
    assert.deepEqual(business.data, { business: { id: 'biz-1', name: 'Fixture café', url: '/biz/fixture-café' } });
    const businessEntry = catalog.resolve(businessId, origin);
    for (const alias of ['.', '..', 'fixture/biz', 'fixture%2Fbiz']) {
      assert.equal(interpretRecipe(businessEntry.recipe, { alias }, origins).success, false);
    }

    const searchId = 'yelp.search_businesses';
    const first = await replay(searchId, { query: 'pizza & salads', location: '', price: '', open_now: false }, null, {
      body: searchPage(0, 'First fixture'), headers: html
    });
    assert.deepEqual(Object.fromEntries(new URL(first.request.url).searchParams), { find_desc: 'pizza & salads' });
    assert.deepEqual(first.data, {
      businesses: [{ id: 'fixture-0', alias: 'fixture-0', name: 'First fixture', url: '/biz/fixture-0?ref=search',
        rating: 4.5, review_count: 0, phone: '', price_range: '$$', categories: ['Pizza'], neighborhoods: [],
        address: '', is_ad: false, ranking: null }],
      total_results: 18, start: 0, results_per_page: 10
    });
    const second = await replay(searchId, {
      query: 'pizza & salads', location: 'Test City', start: first.data.start + first.data.results_per_page,
      price: '1,2', open_now: true, sort_by: 'rating'
    }, null, { body: searchPage(10, 'Second fixture'), headers: html });
    assert.deepEqual(Object.fromEntries(new URL(second.request.url).searchParams), {
      find_desc: 'pizza & salads', find_loc: 'Test City', start: '10', attrs: 'RestaurantsPriceRange2.1,2',
      sortby: 'rating', open_now: 'true'
    });
    assert.equal(second.data.start, 10);
    assert.equal(second.data.businesses[0].name, 'Second fixture');
    const searchRecipe = catalog.resolve(searchId, origin).recipe;
    const oversized = await replayPair(searchRecipe, handlers[searchId], { query: 'fixture', location: '' }, null, origin, {
      body: ' '.repeat(4 * 1024 * 1024) + searchPage(0, 'Too large'), headers: html
    });
    assert.equal(classifyRecipeBroken(oversized.migrated, searchRecipe).code, 'RECIPE_RESPONSE_TOO_LARGE');
    assert.equal(oversized.migrated.text, undefined);

    const suggestEntry = catalog.resolve(suggestId, origin);
    const limited = await replayPair(suggestEntry.recipe, handlers[suggestId], { prefix: 'fixture', location: '' },
      { error: 'Fixture rate limit', other: 'unreturned' }, origin, { status: 429, headers: { 'Retry-After': '2' } });
    assert.equal(classifyRecipeBroken(limited.migrated, suggestEntry.recipe).retryAfterMs, 2000);
    assert.equal(limited.migrated.data, undefined);
    assert.equal(limited.migrated.text, undefined);

    migration.cohorts.find(cohort => cohort.id === 'yelp-web-reads').enabled = false;
    for (const [id, handler] of Object.entries(handlers)) {
      const rolledBack = catalog.resolve(id, origin);
      assert.equal(rolledBack.tier, 'T1a', id);
      assert.equal(rolledBack.handler, handler);
    }
  } finally {
    if (previous === undefined) delete globalThis.FsbRecipeIndex;
    else globalThis.FsbRecipeIndex = previous;
  }
});

test('Yelp recipes require consent and the selected Yelp tab before dispatch', async () => {
  await compiler;
  require('../catalog/handlers/yelp.js');
  const catalog = require('../extension/utils/capability-catalog.js');
  const { FsbConsentGate, invoke } = require('../extension/utils/capability-router.js');
  const saved = {
    FsbRecipeIndex: globalThis.FsbRecipeIndex,
    FsbConsentPolicyStore: globalThis.FsbConsentPolicyStore,
    chrome: globalThis.chrome
  };
  const id = 'yelp.autocomplete';
  const origin = 'https://www.yelp.com';
  const args = { prefix: 'fixture', location: 'Test City' };
  let tabChecks = 0;
  let injections = 0;
  try {
    globalThis.FsbRecipeIndex = require('../extension/catalog/recipe-index.generated.js');
    catalog.seedHeadHandlers();
    globalThis.FsbConsentPolicyStore = {
      readPolicies: async () => ({}),
      getConsentForOrigin: (_envelope, candidate) => {
        assert.equal(candidate, origin);
        return { mode: 'off' };
      }
    };
    globalThis.chrome = {
      tabs: { get: async id => {
        assert.equal(id, 7);
        tabChecks++;
        return { id, url: 'https://different.example/' };
      } },
      scripting: { executeScript: async () => { injections++; } }
    };
    const entry = catalog.resolve(id, origin);
    const consent = await FsbConsentGate.evaluate({ slug: id, origin, entry });
    assert.equal(consent.sideEffectClass, 'read');
    assert.equal(consent.method, 'GET');
    assert.equal((await invoke(id, args, { origin, tabId: 7 })).code, 'RECIPE_CONSENT_REQUIRED');
    assert.equal(tabChecks, 0);
    const bound = interpretRecipe(entry.recipe, args, { trustedProvenance: 'bundled', tabOrigin: origin });
    assert.equal(bound.success, true);
    assert.equal((await executeBoundSpec(bound.spec, 7)).code, 'RECIPE_ORIGIN_MISMATCH');
    assert.equal(tabChecks, 1);
    assert.equal(injections, 0);
  } finally {
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) delete globalThis[key];
      else globalThis[key] = value;
    }
  }
});

test('Stack Overflow searches use anonymous fixed endpoints, paging, and per-method backoff in both tiers', async () => {
  await compiler;
  const catalog = require('../extension/utils/capability-catalog.js');
  const { invoke } = require('../extension/utils/capability-router.js');
  const bundle = require('../extension/catalog/recipe-index.generated.js');
  require('../extension/catalog/handlers/stackoverflow.js');
  const migration = structuredClone(bundle.migration);
  const cohort = migration.cohorts.find(row => row.id === 'stackoverflow-document-reads');
  const origin = 'https://stackoverflow.com';
  const search = 'stackoverflow.search_questions';
  const similar = 'stackoverflow.get_similar_questions';
  const path = 'https://api.stackexchange.com/2.3/';
  const params = '?site=stackoverflow&filter=withbody&page=1&pagesize=3';
  const searchUrl = path + 'search/advanced' + params + '&sort=votes&order=asc&q=sample+%26site%3Dother'
    + '&tagged=c%2B%2B%3Bexample&accepted=false&answers=0&nottagged=ignored';
  const similarUrl = path + 'similar' + params + '&sort=relevance&order=desc&title=Matching+question&tagged=c%2B%2B';
  const row = id => ({ question_id: id, link: origin + '/questions/' + id + '/fixture', title: 'Why doesn&#39;t &quot;a &lt; b&quot; &amp; &amp;lt; work?',
    body: '<p>Public &amp; body</p>', tags: ['c++', 'example'], score: -1, answer_count: 2, view_count: 10, closed_reason: 'Needs &quot;focus&quot;',
    is_answered: true, creation_date: 1736164800, owner: { display_name: 'Fran&#231;ois &#x1F600; &unknown;', reputation: 500,
      user_id: 4, profile_image: 'fixture-private-unprojected' } });
  const matches = id => ({ items: [row(id), { ...row(id + 1), tags: ['c++'] },
    { ...row(id + 2), tags: ['c++', 'example', 'ignored'] }], has_more: true, quota_remaining: 295 });
  const searchArgs = { q: 'sample &site=other', tagged: ' c++;Example ', nottagged: 'ignored', accepted: false,
    answers: 0, sort: 'votes', order: 'asc', pagesize: 3 };
  const similarArgs = { title: ' Matching question ', tagged: 'c++', pagesize: 3 };
  const tabId = 7;
  const session = {};
  const saved = Object.fromEntries(['chrome', 'fetch', 'location', 'FsbRecipeIndex', 'FsbConsentPolicyStore']
    .map(name => [name, globalThis[name]]));

  async function run(slug, args, url, reply, { tabOrigin = origin, pageOrigin = origin, mode = 'auto' } = {}) {
    const requests = [];
    globalThis.location = new URL(pageOrigin + '/questions');
    globalThis.FsbConsentPolicyStore = { readPolicies: async () => ({}), getConsentForOrigin: () => ({ mode }) };
    globalThis.chrome = {
      tabs: { get: async id => ({ id, url: tabOrigin + '/questions' }) },
      storage: { session: { get: async key => ({ [key]: session[key] }), set: async value => Object.assign(session, value) } },
      scripting: { executeScript: async ({ world, target, func, args: scriptArgs }) => {
        assert.deepEqual(target, { tabId });
        assert.equal(world, 'ISOLATED');
        const result = await func(...structuredClone(scriptArgs));
        assert.doesNotMatch(JSON.stringify(result), /fixture-private-/);
        return [{ result }];
      } }
    };
    globalThis.fetch = async (target, init) => {
      requests.push(target);
      assert.equal(target, url);
      assert.equal(init.method, 'GET');
      assert.equal(init.credentials, 'omit');
      assert.equal(init.redirect, 'manual');
      assert.equal(init.mode, 'cors');
      assert.equal(init.referrerPolicy, 'no-referrer');
      assert.deepEqual(init.headers, { Accept: 'application/json' });
      assert.equal(init.body, undefined);
      await reply.beforeResponse?.();
      const response = new Response(reply.body ?? JSON.stringify(reply.data), {
        status: reply.status ?? 200, headers: { 'Content-Type': 'application/json', ...reply.headers }
      });
      Object.defineProperty(response, 'url', { value: reply.url ?? target });
      return response;
    };
    const result = await invoke(slug, args, { origin, tabId, url: origin + '/questions' });
    assert.doesNotMatch(JSON.stringify(result), /fixture-private-/);
    assert.equal(result.backoff, undefined);
    return { result, requests };
  }

  try {
    globalThis.FsbRecipeIndex = { ...bundle, migration };
    catalog.seedHeadHandlers();
    for (const enabled of [true, false]) {
      cohort.enabled = enabled;
      const tier = enabled ? 'T1b' : 'T1a';
      const first = await run(search, searchArgs, searchUrl, { data: matches(123) });
      assert.deepEqual(first.requests, [searchUrl]);
      assert.equal(first.result.tier, tier, JSON.stringify(first.result));
      assert.deepEqual(first.result.data, { questions: [{
        // Stack Exchange encodes plain text once. The body is HTML and stays as it is.
        question_id: 123, title: 'Why doesn\'t "a < b" & &lt; work?', body: '<p>Public &amp; body</p>', tags: ['c++', 'example'],
        score: -1, answer_count: 2, view_count: 10, is_answered: true, accepted_answer_id: 0,
        creation_date: '2025-01-06T12:00:00.000Z', last_activity_date: '', link: row(123).link,
        owner_display_name: 'François \u{1F600} &unknown;', owner_reputation: 500, owner_user_id: 4, bounty_amount: 0,
        closed_reason: 'Needs "focus"'
      }], has_more: true, quota_remaining: 295 });
      const secondUrl = searchUrl.replace('page=1', 'page=2');
      const second = await run(search, { ...searchArgs, page: 2 }, secondUrl,
        { data: { ...matches(126), has_more: false, quota_remaining: 294 } });
      assert.deepEqual(second.requests, [secondUrl]);
      assert.equal(second.result.tier, tier);
      assert.equal(second.result.data.questions[0].question_id, 126);
      assert.equal(second.result.data.has_more, false);
      const related = await run(similar, similarArgs, similarUrl,
        { data: { ...matches(129), items: [row(129), { ...row(130), tags: ['other'] }] } });
      assert.deepEqual(related.requests, [similarUrl]);
      assert.equal(related.result.tier, tier);
      assert.deepEqual(related.result.data.questions.map(question => question.question_id), [129]);
      const relatedSecondUrl = similarUrl.replace('page=1', 'page=2');
      const relatedSecond = await run(similar, { ...similarArgs, page: 2 }, relatedSecondUrl,
        { data: { ...matches(132), items: [], has_more: false } });
      assert.deepEqual(relatedSecond.requests, [relatedSecondUrl]);
      assert.equal(relatedSecond.result.tier, tier);
      assert.deepEqual(relatedSecond.result.data.questions, []);
      assert.equal(relatedSecond.result.data.has_more, false);
    }

    cohort.enabled = true;
    const excludeUrl = path + 'search/advanced?site=stackoverflow&filter=withbody&page=1&pagesize=30&sort=activity&order=desc';
    const excluded = await run(search, { nottagged: 'c++' }, excludeUrl, { data: matches(123) });
    assert.deepEqual(excluded.result.data.questions, []);
    assert.equal(excluded.result.data.has_more, true);
    for (const reply of [
      { data: { ...matches(123), items: [{ ...row(123), link: origin + '/questions/124/fixture' }] } },
      { data: { ...matches(123), items: [{ ...row(123), link: 'https://other.example/questions/123/fixture' }] } },
      { data: { ...matches(123), items: [{ ...row(123), body: undefined }] } },
      { data: { ...matches(123), has_more: 'false' } },
      { data: matches(123), url: path + 'questions' },
      { data: matches(123), status: 302, headers: { Location: 'https://other.example/' } },
      { body: '<html>Challenge</html>' },
      { data: { ...matches(123), unknown: 'x'.repeat(4 * 1024 * 1024) } }
    ]) {
      const denied = await run(search, searchArgs, searchUrl, reply);
      assert.deepEqual(denied.requests, [searchUrl]);
      assert.equal(denied.result.success, false);
      assert.equal(denied.result.data, undefined);
    }
    for (const scope of [{ tabOrigin: 'https://other.example' }, { pageOrigin: 'https://other.example' }, { mode: 'off' }]) {
      const denied = await run(search, searchArgs, searchUrl, {}, scope);
      assert.equal(denied.result.success, false);
      assert.deepEqual(denied.requests, []);
    }
    const blankTitle = await run(similar, { title: ' ' }, similarUrl, {});
    assert.equal(blankTitle.result.code, 'RECIPE_SCHEMA_INVALID');
    assert.deepEqual(blankTitle.requests, []);

    let concurrent;
    let started = false;
    const busy = await run(search, searchArgs, searchUrl, { data: matches(123), async beforeResponse() {
      if (started) return;
      started = true;
      concurrent = await invoke(search, searchArgs, { origin, tabId, url: origin + '/questions' });
    } });
    assert.equal(concurrent.code, 'RECIPE_RATE_LIMITED');
    assert.deepEqual(busy.requests, [searchUrl]);
    assert.equal(busy.result.tier, 'T1b');

    // A stored deadline is enforced when the worker has no in-memory entry.
    const storedKey = 'fsb.stackexchange.backoff.get_similar_questions';
    session[storedKey] = Date.now() + 60000;
    const stored = await run(similar, similarArgs, similarUrl, {});
    assert.equal(stored.result.code, 'RECIPE_RATE_LIMITED');
    assert.deepEqual(stored.requests, []);
    delete session[storedKey];

    const backedOff = await run(search, searchArgs, searchUrl, { data: { ...matches(123), backoff: 60 } });
    assert.equal(backedOff.result.tier, 'T1b');
    assert.ok(session['fsb.stackexchange.backoff.search_questions'] > Date.now());
    cohort.enabled = false;
    const blocked = await run(search, searchArgs, searchUrl, {});
    assert.equal(blocked.result.code, 'RECIPE_RATE_LIMITED');
    assert.ok(blocked.result.retryAfterMs > 0 && blocked.result.retryAfterMs <= 60000);
    assert.deepEqual(blocked.requests, []);
    const otherMethod = await run(similar, similarArgs, similarUrl, { data: matches(129) });
    assert.equal(otherMethod.result.tier, 'T1a');
    const throttled = await run(similar, similarArgs, similarUrl,
      { status: 400, data: { error_id: 502, error_message: 'fixture-private-error', backoff: 60 } });
    assert.equal(throttled.result.code, 'RECIPE_RATE_LIMITED');
    assert.equal(throttled.result.retryAfterMs, 60000);
    assert.ok(session[storedKey] > Date.now());
  } finally {
    for (const [name, value] of Object.entries(saved)) {
      if (value === undefined) delete globalThis[name];
      else globalThis[name] = value;
    }
  }
});

test('Stack Overflow recipes preserve public document reads, page binding and legacy rollback', async () => {
  const { compileHtmlReadCandidate } = await compiler;
  const handlers = require('../extension/catalog/handlers/stackoverflow.js');
  const catalog = require('../extension/utils/capability-catalog.js');
  const { invoke } = require('../extension/utils/capability-router.js');
  const index = require('../extension/catalog/recipe-index.generated.js');
  const origin = 'https://stackoverflow.com';
  const answers = '<div id="answer-143" data-parentid="123" data-score="7" class="accepted-answer">'
    + '<div class="js-post-body"><p>Fixture &amp; answer</p></div></div>';
  const answerPage = origin + '/questions/123/fixture-question/143';
  const questionPage = origin + '/questions/123/fixture-question';
  const question = (id = 123, answerCount = 1, padding = '') =>
    '<meta property="og:title" content="Canonical &amp; question">' + padding
    + '<div id="question" class="js-question" data-questionid="' + id + '" data-score="8">'
    + '<div class="js-post-body"><p>Fixture question body</p></div><a rel="tag">javascript</a></div>'
    + '<div id="answers"><h2 data-answercount="' + answerCount + '"></h2></div>';
  const tags = name => '<div class="js-tag-cell"><a rel="tag">' + name + '</a><span>1,234 questions</span></div>';
  const questions = id => '<div id="question-summary-' + id + '">'
    + '<h3 class="s-post-summary--content-title"><a href="/questions/' + id + '">Fixture &amp; question</a></h3>'
    + '<div class="s-post-summary--content-excerpt">Fixture excerpt</div></div>';
  const next = '<a rel="next">Next</a>';
  const headers = { 'Content-Type': 'text/html' };
  const cases = [
    {
      action: 'get_answer', args: { answer_id: 143 }, path: '/a/143',
      body: answers, finalUrl: answerPage, field: 'answer.answer_id', value: 143
    },
    {
      action: 'get_question', args: { question_id: 123 }, path: '/questions/123',
      body: question(123, 1, '<!--' + 'a'.repeat(256 * 1024) + '-->'), finalUrl: questionPage,
      field: 'question.title', value: 'Canonical & question'
    },
    {
      action: 'get_question_answers', args: { question_id: 123 }, path: '/questions/123?answertab=scoredesc',
      body: question() + answers + next, finalUrl: questionPage + '?answertab=scoredesc',
      field: 'answers.0.answer_id', value: 143,
      second: {
        args: { question_id: 123, sort: 'activity', order: 'asc', page: 2, pagesize: 5 },
        path: '/questions/123?answertab=modifiedasc&page=2', finalUrl: questionPage + '?page=2&answertab=modifiedasc',
        body: question() + answers.replace('answer-143', 'answer-144'), value: 144
      }
    },
    {
      action: 'get_tag_info', args: { tag: '@c++ ' }, path: '/questions/tagged/c%2B%2B',
      body: '<meta property="og:title" content="Questions tagged c++"><meta name="description" content="Fixture &amp; tag">',
      field: 'tag.excerpt', value: 'Fixture & tag'
    },
    {
      action: 'list_questions', args: {}, path: '/questions?tab=Active',
      body: questions(123) + next, field: 'questions.0.question_id', value: 123,
      second: { args: { sort: 'creation', tagged: '@c++; node.js', page: 2, pagesize: 5, order: 'asc' },
        path: '/questions/tagged/c%2B%2B+node.js?tab=Newest&page=2', body: questions(124), value: 124 }
    },
    {
      action: 'list_unanswered_questions', args: { tagged: '   ;' }, path: '/unanswered?tab=Active',
      body: questions(123) + next, field: 'questions.0.question_id', value: 123,
      second: { args: { sort: 'votes', tagged: 'c#; node.js', page: 2 },
        path: '/unanswered/tagged/c%23+node.js?tab=Votes&page=2', body: questions(124), value: 124 }
    },
    {
      action: 'list_tags', args: { inname: '' }, path: '/tags?tab=popular',
      body: tags('c++') + next, field: 'tags.0.name', value: 'c++',
      second: { args: { inname: 'c++ & é', sort: 'activity', page: 2, pagesize: 1 },
        path: '/tags?tab=new&filter=c%2B%2B%20%26%20%C3%A9&page=2', body: tags('c#'), value: 'c#' }
    }
  ];
  const previous = { FsbRecipeIndex: globalThis.FsbRecipeIndex, chrome: globalThis.chrome };
  const options = { trustedProvenance: 'bundled', tabOrigin: origin };
  try {
    catalog.seedHeadHandlers();
    const migration = structuredClone(index.migration);
    globalThis.FsbRecipeIndex = { ...index, migration };
    for (const fixture of cases) {
      const slug = 'stackoverflow.' + fixture.action;
      const handler = handlers[slug];
      const entry = catalog.resolve(slug, origin);
      assert.equal(entry.tier, 'T1b', slug);
      const compiled = await compileHtmlReadCandidate(slug, handler);
      assert.deepEqual(entry.recipe, compiled.recipe, slug);

      const replay = async ({ args, path, body, finalUrl, value }, hasMore) => {
        const { migrated, request } = await replayPair(entry.recipe, handler, args, null, origin, { body, headers, finalUrl, invoke });
        assert.equal(request.url, origin + path);
        assert.equal(request.redirect, finalUrl ? 'follow' : 'manual');
        assert.equal(request.credentials, entry.recipe.authStrategy === 'none' ? 'omit' : 'include');
        assert.equal(migrated.tier, 'T1b');
        assert.equal(migrated.text, undefined);
        assert.equal(fixture.field.split('.').reduce((value, key) => value[key], migrated.data), value);
        if (hasMore !== undefined) assert.equal(migrated.data.has_more, hasMore);
      };
      await replay(fixture, fixture.second && true);
      if (fixture.second) await replay(fixture.second, false);

      const error = await replayPair(entry.recipe, handler, fixture.args, null, origin, { status: 403, body: '<html>Denied</html>', headers });
      assert.equal(error.migrated.success, false, slug);
      assert.equal(error.migrated.text, undefined, slug);
      const invalid = await replayPair(entry.recipe, handler, fixture.args, null, origin, {
        body: '<html>Human verification</html>', headers, finalUrl: fixture.finalUrl
      });
      assert.equal(invalid.migrated.code, 'RECIPE_DOM_FALLBACK_PENDING', slug);
      assert.equal(invalid.migrated.text, undefined, slug);
      assert.equal(interpretRecipe(entry.recipe, fixture.args, { ...options, tabOrigin: 'https://example.test' }).success, false);
      assert.equal(interpretRecipe(entry.recipe, fixture.args, { ...options, trustedProvenance: 'learned' }).success, false);
      assert.equal(interpretRecipe({ ...entry.recipe, endpoint: '/users/current' }, fixture.args, options).success, false);
    }

    const answerRecipe = catalog.resolve('stackoverflow.get_answer', origin).recipe;
    const answerSpec = interpretRecipe(answerRecipe, { answer_id: 143 }, options).spec;
    let injections = 0;
    globalThis.chrome = {
      tabs: { get: async () => ({ url: 'https://other.example/questions' }) },
      scripting: { executeScript: async () => { injections++; } }
    };
    assert.equal((await executeBoundSpec(answerSpec, 7)).code, 'RECIPE_ORIGIN_MISMATCH');
    assert.equal(injections, 0);
    globalThis.chrome.tabs.get = async () => ({ url: origin + '/questions' });
    for (const altered of [
      { url: origin + '/a/144' }, { url: origin + '/users/logout' }, { followRedirects: false },
      { credentials: 'omit' }, { headers: { Accept: 'text/html', 'X-Custom': 'fixture' } },
      { body: '{}' }, { mode: 'cors' }
    ]) {
      assert.equal((await executeBoundSpec({ ...answerSpec, ...altered }, 7)).code, 'RECIPE_SCHEMA_INVALID');
    }
    assert.equal(injections, 0);
    assert.equal(interpretRecipe(answerRecipe, { answer_id: 0 }, options).success, false);
    for (const finalUrl of [origin + '/users/login', origin + '/questions/123/fixture-question/144', 'https://other.example/questions/123/name']) {
      globalThis.chrome.scripting.executeScript = async () => [{ result: { status: 200, finalUrl, redirected: false, text: answers } }];
      const denied = await executeBoundSpec(answerSpec, 7);
      assert.equal(denied.code, 'RECIPE_DOM_FALLBACK_PENDING');
      assert.equal(denied.finalUrl, undefined);
    }
    const tagRecipe = catalog.resolve('stackoverflow.get_tag_info', origin).recipe;
    assert.equal(interpretRecipe(tagRecipe, { tag: '..' }, options).success, false);

    const questionRecipe = catalog.resolve('stackoverflow.get_question', origin).recipe;
    assert.equal(interpretRecipe(questionRecipe, { question_id: 0 }, options).success, false);
    const questionSpec = interpretRecipe(questionRecipe, { question_id: 123 }, options).spec;
    for (const altered of [
      { url: origin + '/questions/124' }, { followRedirects: false }, { credentials: 'include' }
    ]) {
      assert.equal((await executeBoundSpec({ ...questionSpec, ...altered }, 7)).code, 'RECIPE_SCHEMA_INVALID');
    }
    const answersRecipe = catalog.resolve('stackoverflow.get_question_answers', origin).recipe;
    const latePage = cases.find(fixture => fixture.action === 'get_question_answers').second;
    for (const reply of [
      { finalUrl: origin + '/questions/124/different-question?page=2&answertab=modifiedasc', body: latePage.body },
      { finalUrl: questionPage + '?answertab=modifiedasc', body: latePage.body },
      { finalUrl: latePage.finalUrl, body: question(124) + answers },
      { finalUrl: latePage.finalUrl, body: question() + answers.replace('data-parentid="123"', 'data-parentid="124"') },
      { finalUrl: latePage.finalUrl, body: latePage.body, headers: { 'Content-Type': 'application/json' } },
      { finalUrl: latePage.finalUrl, body: latePage.body + 'a'.repeat(4 * 1024 * 1024) }
    ]) {
      const out = await replayPair(answersRecipe, handlers[answersRecipe.id], latePage.args, null, origin, { headers, ...reply });
      assert.equal(out.migrated.success, false);
      assert.equal(out.migrated.data, undefined);
      assert.equal(out.migrated.text, undefined);
    }
    const empty = await replayPair(answersRecipe, handlers[answersRecipe.id], { question_id: 123 }, null, origin, {
      body: question(123, 0), headers, finalUrl: questionPage + '?answertab=scoredesc'
    });
    assert.deepEqual(empty.migrated.data, { answers: [], has_more: false, quota_remaining: 0 });

    migration.cohorts.find(cohort => cohort.id === 'stackoverflow-document-reads').enabled = false;
    for (const { action } of cases) {
      const slug = 'stackoverflow.' + action;
      const rolledBack = catalog.resolve(slug, origin);
      assert.equal(rolledBack.tier, 'T1a', slug);
      assert.equal(rolledBack.handler, handlers[slug], slug);
    }
    for (const fixture of cases.filter(row => ['get_question', 'get_question_answers'].includes(row.action))) {
      const slug = 'stackoverflow.' + fixture.action;
      const recipe = index.recipes.find(row => row.id === slug);
      const out = await replayPair(recipe, handlers[slug], fixture.args, null, origin, {
        invoke, rollback: true, headers, body: fixture.body, finalUrl: fixture.finalUrl
      });
      assert.equal(out.migrated.tier, 'T1a');
      assert.equal(out.request.credentials, 'omit');
      assert.equal(out.request.redirect, 'follow');
    }
  } finally {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete globalThis[key];
      else globalThis[key] = value;
    }
  }
});

test('packaged Ticketmaster document reads preserve the legacy requests and projections', async () => {
  const { compileHtmlReadCandidate } = await compiler;
  const handlers = require('../extension/catalog/handlers/ticketmaster.js');
  const catalog = require('../extension/utils/capability-catalog.js');
  const { invoke } = require('../extension/utils/capability-router.js');
  const origin = 'https://www.ticketmaster.com';
  const headers = { 'Content-Type': 'text/html' };
  const searchDocument = '<script id="__NEXT_DATA__">' + JSON.stringify({
    props: {
      pageProps: {
        events: [
          { eventId: 'fixture-id', title: 'Fixture Event', private_field: 'unreturned' },
          { id: 'fixture-id', name: 'Duplicate' }
        ],
        initialState: { events: [{ event_id: 'other-id', title: 'Second Fixture' }] }
      }
    }
  }) + '</script>';
  const detailDocument = '<title>Fixture &amp; Friend Tickets | Ticketmaster</title>';
  const index = require('../extension/catalog/recipe-index.generated.js');
  const previousIndex = globalThis.FsbRecipeIndex;
  const previousChrome = globalThis.chrome;
  globalThis.FsbRecipeIndex = index;
  catalog.seedHeadHandlers();

  try {
    const rows = [
      ['ticketmaster.get_event', { event_id: 'fixture / event' }, detailDocument, '/event/fixture%20%2F%20event',
        url => ({ event: { id: 'fixture / event', name: 'Fixture & Friend', event_url: url } })],
      ['ticketmaster.search_events', { keyword: 'Fixture & friends', city: 'New York', start_date: '2027-01-02', end_date: '2027-02-02' },
        searchDocument, '/search?q=Fixture%20%26%20friends&city=New%20York&startDateTime=2027-01-02&endDateTime=2027-02-02',
        url => ({ search_url: url, events: [{ id: 'fixture-id', name: 'Fixture Event' }, { id: 'other-id', name: 'Second Fixture' }], navigated: false })]
    ];
    for (const [slug, args, body, path, expected] of rows) {
      const entry = catalog.resolve(slug, origin);
      assert.equal(entry.tier, 'T1b');
      assert.equal(entry.migrationCohort, 'ticketmaster-documents');
      assert.equal(entry.legacyHandler.tier, 'T1a');
      assert.deepEqual((await compileHtmlReadCandidate(slug, handlers[slug])).recipe, entry.recipe);
      const opts = { trustedProvenance: 'bundled', tabOrigin: origin };
      const bound = interpretRecipe(entry.recipe, args, opts);
      assert.equal(bound.spec.url, origin + path);
      assert.equal(interpretRecipe(entry.recipe, args, { ...opts, tabOrigin: 'https://example.test' }).success, false);
      assert.equal(interpretRecipe(entry.recipe, args, { ...opts, trustedProvenance: 'learned' }).success, false);
      assert.equal(interpretRecipe({ ...entry.recipe, endpoint: '/my-tickets' }, args, opts).success, false);
      assert.equal(interpretRecipe({ ...entry.recipe, request: { ...entry.recipe.request, query: { status: 'upcoming' } } }, args, opts).success, false);

      globalThis.chrome = {
        tabs: { get: async () => ({ url: 'https://example.test/' }) },
        scripting: { executeScript: () => assert.fail('Wrong tab origin reached the transport') }
      };
      assert.equal((await executeBoundSpec(bound.spec, 7)).code, 'RECIPE_ORIGIN_MISMATCH');

      const { migrated, request } = await replayPair(entry.recipe, handlers[slug], args, null, origin, { invoke, body, headers });
      assert.equal(migrated.tier, 'T1b');
      assert.deepEqual(migrated.data, expected(origin + path));
      assert.equal(migrated.text, undefined);
      assert.equal(request.redirect, 'manual');
      const badBody = await replayPair(entry.recipe, handlers[slug], args, null, origin, { body: '<html>Sign in</html>', headers });
      assert.equal(badBody.migrated.code, 'RECIPE_DOM_FALLBACK_PENDING');
      const throttled = await replayPair(entry.recipe, handlers[slug], args, null, origin, { invoke, status: 429, headers: { 'Retry-After': '2' } });
      assert.equal(throttled.migrated.code, 'RECIPE_RATE_LIMITED');
      assert.equal(throttled.migrated.retryAfterMs, 2000);
    }

    const search = catalog.resolve('ticketmaster.search_events', origin);
    const defaultArgs = { keyword: 'fixture' };
    const defaultResult = await replayPair(search.recipe, handlers[search.recipe.id], defaultArgs, null, origin, {
      invoke, body: searchDocument, headers
    });
    assert.equal(defaultResult.request.url, origin + '/search?q=fixture');
    const blankFilters = await replayPair(search.recipe, handlers[search.recipe.id], {
      ...defaultArgs, city: '', start_date: '', end_date: ''
    }, null, origin, { body: searchDocument, headers });
    assert.equal(blankFilters.request.url, defaultResult.request.url);

    // An empty event list is a search with no results. A page without a readable list is a failed read.
    for (const [pageProps, events] of [
      [{ events: [] }, []],
      [{ initialState: { events: [] } }, []],
      [{ events: [], data: { events: [{ id: 'fixture-id', name: 'Fixture Event' }] } }, [{ id: 'fixture-id', name: 'Fixture Event' }]],
      [{}, null],
      [{ events: null }, null],
      [{ events: [{ private_field: 'unreadable' }] }, null]
    ]) {
      const { legacy, migrated } = await replayPair(search.recipe, handlers[search.recipe.id], defaultArgs, null, origin, {
        invoke, body: '<script id="__NEXT_DATA__">' + JSON.stringify({ props: { pageProps } }) + '</script>', headers
      });
      for (const read of [legacy, migrated]) {
        assert.equal(read.success, events !== null, JSON.stringify(pageProps));
        assert.deepEqual(read.data?.events, events ?? undefined);
        if (!events) assert.equal(read.reason, 'ticketmaster-events-not-available-in-response');
      }
    }

    const oversized = await replayPair(search.recipe, handlers[search.recipe.id], defaultArgs, null, origin, {
      body: ' '.repeat(4 * 1024 * 1024) + searchDocument, headers
    });
    assert.equal(classifyRecipeBroken(oversized.migrated, search.recipe).code, 'RECIPE_RESPONSE_TOO_LARGE');
    const redirected = await replayPair(search.recipe, handlers[search.recipe.id], defaultArgs, null, origin, {
      body: '<html>Redirect</html>', status: 302, headers: { ...headers, Location: '/signin' }
    });
    assert.equal(redirected.migrated.redirected, true);

    globalThis.FsbRecipeIndex = { ...index, migration: {
      ...index.migration, cohorts: index.migration.cohorts.map(cohort =>
        cohort.id === 'ticketmaster-documents' ? { ...cohort, enabled: false } : cohort)
    } };
    const rollback = catalog.resolve(search.recipe.id, origin);
    assert.equal(rollback.tier, 'T1a');
    assert.equal(rollback.handler, search.legacyHandler.handler);
  } finally {
    if (previousIndex === undefined) delete globalThis.FsbRecipeIndex;
    else globalThis.FsbRecipeIndex = previousIndex;
    if (previousChrome === undefined) delete globalThis.chrome;
    else globalThis.chrome = previousChrome;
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
      for (const [args] of requests) {
        for (const payload of invalid) {
          const failed = await replayPair(entry.recipe, handler, args, payload, origin, { invoke });
          assert.equal(failed.legacy.success, false, slug + ' ' + JSON.stringify(payload));
          assert.equal(failed.migrated.success, false, slug + ' ' + JSON.stringify(payload));
          assert.equal(failed.migrated.code, 'RECIPE_RESPONSE_SHAPE_INVALID', slug + ' ' + JSON.stringify(payload));
          assert.equal(failed.migrated.data, undefined);
          assert.equal(failed.migrated.text, undefined);
        }
        for (const [status, code] of [[401, 'RECIPE_LOGGED_OUT'], [403, 'RECIPE_FORBIDDEN'], [429, 'RECIPE_RATE_LIMITED']]) {
          const denied = await replayPair(entry.recipe, handler, args, { errors: ['Fixture denied'] }, origin, {
            invoke, status, headers: status === 429 ? { 'Retry-After': '2' } : {}
          });
          assert.equal(denied.legacy.success, false);
          assert.equal(denied.migrated.success, false);
          assert.equal(denied.migrated.code, code, slug + ' ' + status);
          assert.equal(denied.migrated.data, undefined);
          assert.equal(denied.migrated.text, undefined);
        }
        const moved = await replayPair(entry.recipe, handler, args, payloads[0], origin, {
          invoke, status: 302, headers: { Location: 'https://elsewhere.example.test/' }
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

test('GitLab profile recipes preserve both routes', async () => {
  await compiler;
  const catalog = require('../extension/utils/capability-catalog.js');
  const { invoke } = require('../extension/utils/capability-router.js');
  require('../catalog/handlers/gitlab.js');
  const bundle = require('../extension/catalog/recipe-index.generated.js');
  const previous = globalThis.FsbRecipeIndex;
  try {
    globalThis.FsbRecipeIndex = bundle;
    catalog.seedHeadHandlers();
    const slug = 'gitlab.get_user_profile';
    const entry = catalog.resolve(slug, gitlabOrigin);
    assert.equal(entry.tier, 'T1b');
    assert.ok(entry.legacyHandler);
    const user = { id: 42, username: 'fixture-user' };
    for (const [args, path, payload] of [
      [{ username: 'fixture-user' }, '/api/v4/users?username=fixture-user', [user]],
      [{}, '/api/v4/user', user],
      [{ username: '' }, '/api/v4/user', user]
    ]) {
      const { request, migrated } = await replayPair(entry.recipe, entry.legacyHandler.handler, args, payload, gitlabOrigin, { invoke });
      assert.equal(request.url, gitlabOrigin + path);
      assert.deepEqual(migrated.data, payload);
    }
    const altered = { ...entry.recipe, endpoint: '/api/v4/projects' };
    assert.equal(interpretRecipe(altered, {}, { trustedProvenance: 'bundled', tabOrigin: gitlabOrigin }).success, false);
  } finally {
    if (previous === undefined) delete globalThis.FsbRecipeIndex;
    else globalThis.FsbRecipeIndex = previous;
  }
});

test('GitLab job traces preserve a bounded plain-text result through the packaged router', async () => {
  const { compileDocumentReadCandidate } = await compiler;
  const catalog = require('../extension/utils/capability-catalog.js');
  const { invoke } = require('../extension/utils/capability-router.js');
  const slug = 'gitlab.get_job_log';
  const handler = require('../catalog/handlers/gitlab.js')[slug];
  const bundle = require('../extension/catalog/recipe-index.generated.js');
  const saved = {
    FsbRecipeIndex: globalThis.FsbRecipeIndex, location: globalThis.location, chrome: globalThis.chrome, fetch: globalThis.fetch
  };
  const args = { project: 'fixture/project', job_id: 42 };
  const url = gitlabOrigin + '/api/v4/projects/fixture%2Fproject/jobs/42/trace';
  try {
    const migration = structuredClone(bundle.migration);
    globalThis.FsbRecipeIndex = { ...bundle, migration };
    catalog.seedHeadHandlers();
    const { recipe, legacyHandler, tier } = catalog.resolve(slug, gitlabOrigin);
    assert.equal(tier, 'T1b');
    assert.equal(legacyHandler.tier, 'T1a');
    assert.deepEqual((await compileDocumentReadCandidate(slug, handler)).recipe, recipe);

    const page = gitlabOrigin + '/fixture/project/-/jobs/42';
    const requests = [];
    let fixture;
    globalThis.location = { origin: gitlabOrigin, href: page };
    globalThis.chrome = {
      tabs: { get: async id => ({ id, url: page }) },
      scripting: { executeScript: async ({ func, args: inputs }) => [{ result: await func(...inputs) }] }
    };
    globalThis.fetch = async (target, init) => {
      requests.push({ target, init });
      const { body, status = 200, type = 'text/plain; charset=utf-8', finalUrl = url } = fixture;
      const response = new Response(body, { status, headers: { 'Content-Type': type } });
      Object.defineProperty(response, 'url', { value: finalUrl });
      return response;
    };
    const read = async response => {
      fixture = response;
      const result = await invoke(slug, args, { origin: gitlabOrigin, tabId: 7, url: page });
      assert.equal(requests.length, 1);
      const { target, init } = requests.pop();
      assert.equal(target, url);
      assert.equal(init.method, 'GET');
      assert.equal(init.headers.Accept, 'text/plain,*/*');
      assert.equal(init.redirect, 'manual');
      assert.equal(init.credentials, 'include');
      return result;
    };
    const prefix = 'é'.repeat(256 * 1024);
    for (const [body, text, truncated] of [
      ['Building fixture\nDone\n', 'Building fixture\nDone\n', false],
      ['{"stage":"compile"}', '{"stage":"compile"}', false],
      [prefix + '\ncontinued', prefix, true]
    ]) {
      const result = await read({ body });
      assert.equal(result.tier, 'T1b');
      assert.equal(result.success, true);
      assert.equal(result.text, text);
      assert.equal(result.truncated, truncated);
      assert.equal(result.finalUrl, url);
    }
    for (const [response, code] of [
      [{ body: '<html>Sign in</html>', type: 'text/html' }, 'RECIPE_DOM_FALLBACK_PENDING'],
      [{ body: '', status: 200 }, 'RECIPE_DOM_FALLBACK_PENDING'],
      [{ body: 'Forbidden', status: 403 }, 'RECIPE_FORBIDDEN'],
      [{ body: 'Missing', status: 404 }, 'RECIPE_HTTP_NOT_FOUND'],
      [{ body: null, status: 302, finalUrl: gitlabOrigin + '/users/sign_in' }, 'RECIPE_LOGGED_OUT'],
      [{ body: 'x'.repeat(4 * 1024 * 1024 + 1) }, 'RECIPE_RESPONSE_TOO_LARGE']
    ]) {
      const result = await read(response);
      assert.equal(result.success, false);
      assert.equal(result.code, code);
      assert.equal(result.text, undefined);
      assert.equal(result.data, undefined);
    }
    const trusted = { trustedProvenance: 'bundled', tabOrigin: gitlabOrigin };
    assert.equal(interpretRecipe(recipe, args, { ...trusted, tabOrigin: 'https://elsewhere.example' }).success, false);
    assert.equal(interpretRecipe(recipe, { project: '..', job_id: 42 }, trusted).success, false);
    const { spec } = interpretRecipe(recipe, args, trusted);
    assert.equal((await executeBoundSpec({ ...spec, url: url.replace('/trace', '') }, 7)).code, 'RECIPE_SCHEMA_INVALID');
    assert.equal(requests.length, 0);

    migration.cohorts.find(cohort => cohort.operations.includes(slug)).enabled = false;
    const rollback = await read({ body: prefix + '\ncontinued' });
    assert.equal(rollback.tier, 'T1a');
    assert.equal(rollback.text, prefix);
    assert.equal(rollback.truncated, true);
  } finally {
    for (const [name, value] of Object.entries(saved)) {
      if (value === undefined) delete globalThis[name];
      else globalThis[name] = value;
    }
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
    assert.equal(catalog.resolve('steam.get_app_reviews', origin).tier, 'T1b');
  } finally {
    if (previous === undefined) delete globalThis.FsbRecipeIndex;
    else globalThis.FsbRecipeIndex = previous;
  }
});

test('Steam reviews use the public Web API and replay the returned cursor in both tiers', async () => {
  const { compilePageReadCandidate } = await compiler;
  const { pageReadCohortCases } = await cohortGuide;
  const catalog = require('../extension/utils/capability-catalog.js');
  const { FsbConsentGate, invoke } = require('../extension/utils/capability-router.js');
  const { executeBoundPageRead } = require('../extension/utils/capability-fetch.js');
  const bundle = require('../extension/catalog/recipe-index.generated.js');
  const saved = {
    fetch: globalThis.fetch, chrome: globalThis.chrome, FsbRecipeIndex: globalThis.FsbRecipeIndex,
    FsbConsentPolicyStore: globalThis.FsbConsentPolicyStore
  };
  const slug = 'steam.get_app_reviews';
  const origin = 'https://store.steampowered.com';
  const endpoint = 'https://api.steampowered.com/IUserReviewsService/GetAppReviews/v1/';
  const ctx = { origin, tabId: 7, url: origin + '/app/620/' };
  const trusted = { trustedProvenance: 'bundled', tabOrigin: origin };
  const args = { appid: 620, language: ' Spanish ', filter: 'recent', num_per_page: 1 };
  const nextCursor = 'page+2/=?&';
  const row = {
    recommendationid: '9007199254740997', review: 'First fixture review', voted_up: true, votes_up: 5,
    weighted_vote_score: 0.75, author: { steamid: '76561197960265851', playtime_at_review: 110 },
    hardware: { cpu_name: 'unreturned hardware' }
  };
  const firstPage = { response: { query_summary: { num_reviews: 1, total_reviews: 8, total_positive: 6,
    total_negative: 2, review_score_desc: 'Mostly Positive' }, reviews: [row], cursor: nextCursor } };
  const secondPage = { response: { query_summary: { num_reviews: 1 }, reviews: [
    { ...row, recommendationid: '9007199254740998', review: 'Second fixture review', voted_up: false }
  ], cursor: 'end' } };
  const pages = new Map([['*', firstPage], [nextCursor, secondPage], ['end', { response: { query_summary: { num_reviews: 0 } } }]]);
  const requests = [];
  let tabUrl = ctx.url;
  let override;

  try {
    const migration = structuredClone(bundle.migration);
    globalThis.FsbRecipeIndex = { ...bundle, migration };
    require('../extension/catalog/handlers/steam.js');
    catalog.seedHeadHandlers();
    const entry = catalog.resolve(slug, origin);
    assert.equal(entry.tier, 'T1b');
    assert.equal(entry.legacyHandler.tier, 'T1a');
    const { recipe, legacyHandler: { handler } } = entry;
    const { sampleArgs } = pageReadCohortCases().find(item => item.slug === slug);
    assert.deepEqual((await compilePageReadCandidate(slug, handler, sampleArgs)).recipe, recipe);
    const consent = await FsbConsentGate.evaluate({ slug, origin, entry });
    assert.equal(consent.method, 'GET');
    assert.equal(consent.sideEffectClass, 'read');

    globalThis.chrome = { tabs: { get: async id => {
      assert.equal(id, ctx.tabId);
      return { id, url: tabUrl };
    } } };
    globalThis.fetch = async (url, init) => {
      const target = new URL(url);
      assert.equal(target.origin + target.pathname, endpoint);
      assert.deepEqual([...target.searchParams.keys()], ['input_json']);
      const input = JSON.parse(target.searchParams.get('input_json'));
      requests.push(input);
      assert.equal(init.method, 'GET');
      assert.equal(init.credentials, 'omit');
      assert.equal(init.redirect, 'manual');
      assert.equal(init.referrerPolicy, 'no-referrer');
      assert.equal(init.body, undefined);
      assert.deepEqual(init.headers, { Accept: 'application/json' });
      const fixture = override || { body: JSON.stringify(pages.get(input.cursor)) };
      const response = new Response(fixture.body, {
        status: fixture.status,
        headers: { 'Content-Type': 'application/json; charset=utf-8', ...fixture.headers }
      });
      Object.defineProperty(response, 'url', { value: fixture.finalUrl || url });
      if (fixture.moveTab) tabUrl = 'https://elsewhere.example/';
      return response;
    };

    const replay = async input => {
      const previous = await handler.handle(input, { ...ctx, executeBoundPageRead });
      const migrated = await invoke(slug, input, ctx);
      assert.deepEqual(migrated, { ...previous, tier: 'T1b' });
      return migrated;
    };
    const first = await replay(args);
    const second = await replay({ ...args, cursor: first.data.cursor });
    const end = await replay({ ...args, cursor: second.data.cursor });
    const requestFor = cursor => ({ appid: 620, languages: ['spanish'], filter: 1, num_per_page: 1, cursor,
      review_type: 0, purchase_type: 0 });
    assert.deepEqual(requests, ['*', nextCursor, 'end'].flatMap(cursor => [requestFor(cursor), requestFor(cursor)]));
    assert.deepEqual(first.data.summary, { total_reviews: 8, total_positive: 6, total_negative: 2,
      review_score_desc: 'Mostly Positive' });
    assert.equal(first.data.reviews[0].recommendationid, row.recommendationid);
    assert.equal(first.data.reviews[0].author.steamid, row.author.steamid);
    assert.equal(first.data.reviews[0].author.playtime_at_review, 110);
    assert.equal(first.data.reviews[0].author.num_games_owned, null);
    assert.equal(first.data.reviews[0].hardware, undefined);
    assert.equal(second.data.reviews[0].voted_up, false);
    assert.equal(second.data.summary.total_reviews, null);
    assert.deepEqual(end.data.reviews, []);
    assert.equal(end.data.cursor, '');
    const defaults = await invoke(slug, { appid: 620 }, ctx);
    assert.equal(defaults.success, true);
    assert.deepEqual(requests.at(-1), { ...requestFor('*'), filter: 0, languages: ['all'], num_per_page: 20 });
    await invoke(slug, { appid: 620, filter: 'updated', review_type: 'negative' }, ctx);
    assert.equal(requests.at(-1).filter, 2);
    assert.equal(requests.at(-1).review_type, 2);

    for (const [fixture, code] of [
      [{ body: 'denied', status: 429, headers: { 'Retry-After': '12' } }, 'RECIPE_RATE_LIMITED'],
      [{ status: 302, headers: { Location: 'https://elsewhere.example/' } }, 'RECIPE_DOM_FALLBACK_PENDING'],
      [{ body: '{}', finalUrl: endpoint + 'other/' }, 'RECIPE_DOM_FALLBACK_PENDING'],
      [{ body: '<html>Unexpected</html>', headers: { 'Content-Type': 'text/html' } }, 'RECIPE_DOM_FALLBACK_PENDING'],
      [{ body: '{"response":{}}' }, 'RECIPE_DOM_FALLBACK_PENDING'],
      [{ body: JSON.stringify({ response: { reviews: [{ ...row, author: { steamid: 9007199254740998 } }] } }) },
        'RECIPE_DOM_FALLBACK_PENDING'],
      [{ body: 'x'.repeat(handler.publicReviews.maxBytes + 1) }, 'RECIPE_RESPONSE_TOO_LARGE'],
      [{ body: JSON.stringify(firstPage), moveTab: true }, 'RECIPE_ORIGIN_MISMATCH']
    ]) {
      override = fixture;
      const failed = await invoke(slug, args, ctx);
      assert.equal(failed.code, code);
      if (code === 'RECIPE_RATE_LIMITED') assert.equal(failed.retryAfterMs, 12000);
      assert.equal(failed.data, undefined);
      assert.equal(failed.text, undefined);
      tabUrl = ctx.url;
    }
    override = undefined;

    const bound = interpretRecipe(recipe, args, trusted);
    assert.equal(bound.success, true);
    assert.equal(interpretRecipe({ ...recipe, authStrategy: 'same-origin-cookie' }, args, trusted).success, false);
    assert.equal(interpretRecipe({ ...recipe, endpoint: '/other' }, args, trusted).success, false);
    const count = requests.length;
    for (const badArgs of [{ appid: 4294967296 }, { appid: 620, cursor: 'fixture\n' }, { appid: 620, key: 'fixture' }]) {
      assert.equal(interpretRecipe(recipe, badArgs, trusted).success, false);
      assert.equal((await executeBoundPageRead({ ...bound.pageRead, args: badArgs }, ctx.tabId)).code, 'RECIPE_SCHEMA_INVALID');
    }
    assert.equal((await executeBoundPageRead({ ...bound.pageRead, url: 'https://elsewhere.example/' }, ctx.tabId)).code,
      'RECIPE_SCHEMA_INVALID');
    tabUrl = 'https://steamcommunity.com/';
    assert.equal((await executeBoundPageRead(bound.pageRead, ctx.tabId)).code, 'RECIPE_ORIGIN_MISMATCH');
    tabUrl = ctx.url;
    globalThis.FsbConsentPolicyStore = { readPolicies: async () => ({}), getConsentForOrigin: () => ({ mode: 'off' }) };
    assert.equal((await invoke(slug, args, ctx)).code, 'RECIPE_CONSENT_REQUIRED');
    assert.equal(requests.length, count);
    if (saved.FsbConsentPolicyStore === undefined) delete globalThis.FsbConsentPolicyStore;
    else globalThis.FsbConsentPolicyStore = saved.FsbConsentPolicyStore;

    migration.cohorts.find(cohort => cohort.id === 'steam-public-reviews').enabled = false;
    assert.equal(catalog.resolve('steam.get_featured', origin).tier, 'T1b');
    const rolledBack = await invoke(slug, args, ctx);
    assert.equal(rolledBack.tier, 'T1a');
    assert.deepEqual(rolledBack.data, first.data);
  } finally {
    for (const [name, value] of Object.entries(saved)) {
      if (value === undefined) delete globalThis[name];
      else globalThis[name] = value;
    }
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
          const failed = await replayPair(entry.recipe, legacyHandler, args, payload, origin, { invoke, ...http });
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
        const { legacy, migrated } = await decodedRawPair(slug, legacyHandler, args, origin, invoke, json(JSON.stringify(body)));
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
        origin, { invoke, body, ...http });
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
        { workspace_slug: 'fixture' }, origin, invoke,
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
  const pageUrl = page => origin + '/api/v2/services/definitions?page%5Bsize%5D=100&page%5Bnumber%5D=' + page;
  const fixedUrl = pageUrl(0);
  const trusted = { trustedProvenance: 'bundled', tabOrigin: origin };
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
    assert.deepEqual(entry.recipe.request, { query: { 'page[size]': '100', 'page[number]': '{{page_number}}' },
      header: { Accept: 'application/json' } });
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
        assert.equal(request.url, pageUrl(args.page_number || 0), JSON.stringify(args));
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
    const paging = async (args, payload) => {
      const { migrated: { data } } = await replay(args, payload);
      return [data.data.length, data.truncated, data.next_page_number];
    };
    assert.deepEqual(await paging({ query: 'web' }, { data: many }), [25, true, null]);
    assert.deepEqual(await paging({ query: 'web', page_size: 30 }, { data: many }), [30, false, null]);
    // Datadog has more definitions when a page comes back full. The match can be on a later one.
    const full = Array.from({ length: 100 }, (_, i) => definition('f' + i, 'fixture-' + i));
    assert.deepEqual(await paging({ query: 'web' }, { data: full }), [0, false, 1]);
    assert.deepEqual(await paging({ query: 'web', page_number: 1 }, { data: many.slice(0, 1) }), [1, false, null]);
    assert.deepEqual(await paging({ query: 'web', page_number: 4 }, { data: full }), [0, false, 5]);
    assert.deepEqual((await replay({ query: 'web' }, { data: [] })).migrated.data,
      { data: [], truncated: false, next_page_number: null });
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
      const failed = await replayPair(entry.recipe, legacyHandler, { query: 'web' }, payload, origin, { invoke, ...http });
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

test('TikTok profile recipes bind one same-origin document and project only the reviewed profile', async () => {
  const { compileHtmlReadCandidate } = await compiler;
  const { FsbConsentGate, invoke } = require('../extension/utils/capability-router.js');
  const catalog = require('../extension/utils/capability-catalog.js');
  const bundle = require('../extension/catalog/recipe-index.generated.js');
  const recipe = require('../catalog/recipes/cohorts/tiktok.get_user_profile.json');
  const handler = require('../catalog/handlers/tiktok.js')[recipe.id];
  const origin = recipe.origin;
  const profile = {
    user: {
      id: 'test-id', uniqueId: 'fixture.name', nickname: 'Fixture Name', signature: 'Fixture bio',
      verified: true, avatarMedium: 'https://avatar.example.test/fixture.jpg', isOrganization: 1,
      secUid: 'public-opaque-id', bioLink: { link: 'https://bio.example.test/' }, createTime: '42',
      unprojected: 'fixture-unprojected'
    },
    stats: { followerCount: 16, followingCount: 2, heart: 3000000000, heartCount: 1, videoCount: 3 }
  };
  const document = detail => '<script id="__UNIVERSAL_DATA_FOR_REHYDRATION__" type="application/json">'
    + JSON.stringify({ __DEFAULT_SCOPE__: { 'webapp.user-detail': detail, other: 'fixture-unprojected' } })
    + '</script>';
  const html = document({ statusCode: 0, userInfo: profile });
  const headers = { 'Content-Type': 'text/html' };
  const args = { username: '@@/fixture.name/' };
  const opts = { trustedProvenance: 'bundled', tabOrigin: origin };
  assert.deepEqual((await compileHtmlReadCandidate(recipe.id, handler)).recipe, recipe);
  const globals = {
    FsbRecipeIndex: globalThis.FsbRecipeIndex, FsbServiceDenylist: globalThis.FsbServiceDenylist, chrome: globalThis.chrome
  };
  try {
    const migration = structuredClone(bundle.migration);
    globalThis.FsbRecipeIndex = { ...bundle, migration };
    catalog.seedHeadHandlers();
    const entry = catalog.resolve(recipe.id, origin);
    assert.equal(entry.tier, 'T1b');
    assert.deepEqual(entry.recipe, recipe);
    const legacy = entry.legacyHandler.handler;
    const consent = await FsbConsentGate.evaluate({ slug: recipe.id, origin, entry });
    assert.equal(consent.method, 'GET');
    assert.equal(consent.sideEffectClass, 'read');

    const read = await replayPair(recipe, legacy, args, null, origin, { invoke, body: html, headers });
    assert.equal(read.request.url, origin + '/@fixture.name');
    assert.equal(read.request.redirect, 'manual');
    assert.deepEqual(read.request.headers, { accept: 'text/html' });
    assert.equal(read.migrated.tier, 'T1b');
    assert.equal(read.migrated.text, undefined);
    assert.deepEqual(read.migrated.data, {
      user: {
        id: 'test-id', unique_id: 'fixture.name', nickname: 'Fixture Name', signature: 'Fixture bio',
        verified: true, avatar_url: 'https://avatar.example.test/fixture.jpg', private_account: false,
        is_organization: true, sec_uid: 'public-opaque-id', bio_link: 'https://bio.example.test/', create_time: 42
      },
      stats: { follower_count: 16, following_count: 2, heart_count: 3000000000, video_count: 3, digg_count: 0, friend_count: 0 }
    });
    const sparse = await replayPair(recipe, legacy, { username: ' fixture &é ' }, null, origin, {
      body: document({ userInfo: { user: { id: 'minimal' } } }), headers
    });
    assert.equal(sparse.request.url, origin + '/@fixture%20%26%C3%A9');
    assert.equal(sparse.migrated.data.user.nickname, '');
    assert.equal(sparse.migrated.data.stats.follower_count, 0);
    assert.equal(sparse.migrated.data.user.verified, false);

    for (const [status, body, code] of [
      [200, '<html>Sign in</html>', 'RECIPE_DOM_FALLBACK_PENDING'],
      [200, '<script id="__UNIVERSAL_DATA_FOR_REHYDRATION__">Definitely not JSON</script>', 'RECIPE_DOM_FALLBACK_PENDING'],
      [200, document({ statusCode: 10221, userInfo: profile }), 'RECIPE_DOM_FALLBACK_PENDING'],
      [200, document({ userInfo: { user: { id: 'fixture', signature: ['unprojected'] } } }), 'RECIPE_DOM_FALLBACK_PENDING'],
      [200, html + ' '.repeat(4 * 1024 * 1024), 'RECIPE_RESPONSE_TOO_LARGE'],
      [302, html, 'RECIPE_LOGGED_OUT'],
      [403, html, 'RECIPE_FORBIDDEN']
    ]) {
      const failed = await replayPair(recipe, legacy, args, null, origin, { status, body, headers });
      assert.equal(failed.migrated.code || classifyRecipeBroken(failed.migrated, recipe).code, code);
      assert.equal(failed.migrated.data, undefined);
      assert.equal(failed.migrated.text, undefined);
    }

    assert.equal(interpretRecipe(recipe, args, { ...opts, trustedProvenance: 'learned' }).success, false);
    assert.equal(interpretRecipe(recipe, args, { ...opts, tabOrigin: 'https://www.tiktok.com.example.test' }).success, false);
    assert.equal(interpretRecipe({ ...recipe, endpoint: '/api/user/detail/' }, args, opts).success, false);
    assert.equal(interpretRecipe({ ...recipe, request: { ...recipe.request, query: { unrelated: 'fixture' } } }, args, opts).success, false);
    assert.equal(interpretRecipe(recipe, { username: '@@//' }, opts).success, false);

    let injected = 0;
    globalThis.chrome = {
      tabs: { get: async () => ({ id: 7, url: 'https://www.tiktok.com.example.test/' }) },
      scripting: { executeScript: async () => { injected++; } }
    };
    const bound = interpretRecipe(recipe, args, opts);
    assert.equal(bound.success, true);
    assert.equal((await executeBoundSpec(bound.spec, 7)).code, 'RECIPE_ORIGIN_MISMATCH');
    globalThis.FsbServiceDenylist = { isDenied: candidate => ({ denied: candidate === origin }) };
    assert.equal((await invoke(recipe.id, args, { origin, tabId: 7 })).code, 'RECIPE_CONSENT_BLOCKED');
    assert.equal(injected, 0);

    migration.cohorts.find(cohort => cohort.id === 'tiktok-profile-document').enabled = false;
    const rollback = catalog.resolve(recipe.id, origin);
    assert.equal(rollback.tier, 'T1a');
    assert.equal(rollback.handler, legacy);
  } finally {
    for (const [name, value] of Object.entries(globals)) {
      if (value === undefined) delete globalThis[name];
      else globalThis[name] = value;
    }
  }
});

test('Coinbase fixed reads preserve the selected session, projections, and rollback', async () => {
  const { compileGraphqlReadCandidate, sampleReadArguments } = await compiler;
  const { coinbaseCohortCases } = await cohortGuide;
  const catalog = require('../extension/utils/capability-catalog.js');
  const { invoke, FsbConsentGate } = require('../extension/utils/capability-router.js');
  const origin = 'https://www.coinbase.com';
  const asset = {
    uuid: 'fixture-asset', name: 'Fixture asset', symbol: 'DEMO', slug: 'fixture-slug',
    unitPriceScale: '3', imageUrl: 'https://example.test/asset.png', marketCap: '50.12',
    latestPrice: { price: '1.00', timestamp: 'fixture-time', quoteCurrency: 'USD' },
    categories: [{ uuid: 'fixture-category', slug: 'fixture-category' }],
    networks: [{ displayName: 'Fixture network', chainId: 100 }, { contractAddress: null }],
    extraVendorField: 'excluded'
  };
  const viewer = {
    userProperties: { uuid: 'fixture-user', name: 'Fixture User', email: 'coinbase@example.test',
      country: { code: 'US' }, extraVendorField: 'excluded' },
    portfolios: [{ uuid: 'fixture-portfolio', name: 'Fixture Portfolio', type: 'DEFAULT', extraVendorField: 'excluded' }]
  };
  const fixtures = {
    GetAssetBySlug: [{ assetBySlug: asset }, { assetBySlug: {} }],
    GetAssetBySymbol: [{ assetBySymbol: asset }, { assetBySymbol: {} }],
    GetAssetByUuid: [{ assetByUuid: asset }, { assetByUuid: {} }],
    GetAssetCategories: [{ assetByUuid: asset }, { assetByUuid: { categories: [] } }],
    GetAssetNetworks: [{ assetByUuid: asset }, { assetByUuid: { networks: [] } }],
    GetAssetPrice: [{ assetByUuid: asset }, { assetByUuid: {} }],
    GetCurrentUser: [{ viewer }, { viewer: { userProperties: {} } }],
    ListPortfolios: [{ viewer }, { viewer: { portfolios: [] } }],
    ListPriceAlerts: [
      { viewer: { priceAlerts: { edges: [{ node: { uuid: 'fixture-alert', targetPrice: '1.25',
        direction: 'ABOVE', asset, extraVendorField: 'excluded' } }], totalCount: 56,
        pageInfo: { hasNextPage: true, endCursor: 'excluded-cursor' } } } },
      { viewer: { priceAlerts: { edges: [] } } }
    ],
    ListWatchlists: [
      { viewer: { watchlists: { edges: [{ node: { uuid: 'fixture-watchlist', name: 'Fixture watchlist',
        description: 'Fixture description', items: [{ uuid: 'fixture-item', type: 'ASSET', createdAt: 'fixture-time' }],
        extraVendorField: 'excluded' } }] } } },
      { viewer: { watchlists: { edges: [] } } }
    ]
  };
  function comparisonData(args) {
    return Object.fromEntries(args.uuids.map((uuid, index) => [
      'a' + index, { ...asset, uuid, latestPrice: {
        ...asset.latestPrice, price: String(10 + index), quoteCurrency: args.quote_currency || 'USD'
      } }
    ]));
  }
  const prior = globalThis.FsbRecipeIndex;
  try {
    catalog.seedHeadHandlers();
    const index = require('../extension/catalog/recipe-index.generated.js');
    globalThis.FsbRecipeIndex = index;
    for (const { slug, handler, options } of coinbaseCohortCases()) {
      const entry = catalog.resolve(slug, origin);
      assert.equal(entry.tier, 'T1b', slug);
      assert.equal(entry.postRead, true, slug);
      assert.equal(entry.legacyHandler.tier, 'T1a', slug);
      assert.deepEqual((await compileGraphqlReadCandidate(slug, handler, options)).recipe, entry.recipe);
      const { operationName } = handler.queryContract;
      const comparison = operationName === 'CompareAssetPrices';
      const argsList = comparison ? [
        { uuids: ['asset-one'] },
        { uuids: ['asset-one', 'asset-two'], quote_currency: 'EUR' },
        { uuids: Array.from({ length: 10 }, (_, i) => 'asset-' + i), quote_currency: 'GBP' }
      ] : sampleReadArguments(handler.params, options);
      for (const args of argsList) {
        for (const data of comparison ? [comparisonData(args)] : fixtures[operationName]) {
          const { request, migrated } = await replayPair(entry.recipe, handler, args, { data, errors: [] }, origin, { invoke });
          assert.equal(migrated.tier, 'T1b', slug);
          assert.equal(migrated.text, undefined);
          assert.doesNotMatch(JSON.stringify(migrated.data), /extraVendorField|excluded/);
          assert.equal(request.redirect, 'manual');
          const body = JSON.parse(request.body);
          assert.equal(body.operationName, operationName);
          if (comparison) {
            assert.match(body.query, /\$quoteCurrency: TickerSymbol!/);
            assert.match(body.query, /\$uuid0: Uuid!/);
            assert.equal(body.variables.quoteCurrency, args.quote_currency || 'USD');
            for (let i = 0; i < 10; i++) {
              assert.match(body.query, new RegExp('@include\\(if: \\$include' + i + '\\)'));
              assert.equal(body.variables['include' + i], i < args.uuids.length);
              assert.equal(body.variables['uuid' + i], args.uuids[i] ?? args.uuids[0]);
            }
            assert.deepEqual(migrated.data.assets.map(row => row.uuid), args.uuids);
            assert.deepEqual(migrated.data.assets.map(row => row.latest_price.price), args.uuids.map((_, i) => String(10 + i)));
          } else if (handler.params.properties.quote_currency) {
            assert.equal(body.variables.quoteCurrency, args.quote_currency || 'USD');
          } else if (operationName === 'ListPriceAlerts') {
            assert.deepEqual(body.variables, { first: args.limit ?? 50 });
            assert.deepEqual(migrated.data, data.viewer.priceAlerts.edges.length ? {
              alerts: [{ uuid: 'fixture-alert', target_price: '1.25', direction: 'ABOVE',
                asset_name: asset.name, asset_symbol: asset.symbol }],
              total_count: 56
            } : { alerts: [], total_count: 0 });
          } else if (['GetCurrentUser', 'ListPortfolios', 'ListWatchlists'].includes(operationName)) {
            assert.deepEqual(body.variables, {}, 'viewer uses the selected browser session');
            if (operationName === 'ListWatchlists') {
              assert.deepEqual(migrated.data, {
                watchlists: data.viewer.watchlists.edges.length ? [{
                  uuid: 'fixture-watchlist', name: 'Fixture watchlist', description: 'Fixture description',
                  items: [{ uuid: 'fixture-item', type: 'ASSET', created_at: 'fixture-time' }]
                }] : []
              });
            }
          }
        }
      }
      const args = argsList[0];
      const fixture = comparison ? comparisonData(args) : fixtures[operationName][0];
      const comparisonErrors = comparison ? [
        { data: { a0: { ...fixture.a0, uuid: 'other-asset' } } },
        { data: { a0: { ...fixture.a0, latestPrice: { ...fixture.a0.latestPrice, quoteCurrency: 'JPY' } } } },
        { data: { a0: { ...fixture.a0, latestPrice: null } } },
        { data: { ...fixture, a1: fixture.a0 } }
      ] : [];
      for (const payload of [
        { data: fixture, errors: [{ message: 'fixture error' }] },
        { data: fixture, errors: { message: 'fixture malformed error' } },
        { data: { success: false, extraVendorField: 'excluded' } },
        { data: {} },
        ...comparisonErrors
      ]) {
        const { legacy, migrated } = await replayPair(entry.recipe, handler, args, payload, origin, { invoke });
        assert.equal(migrated.code, legacy.code, slug);
        assert.equal(migrated.reason, legacy.reason, slug);
        assert.equal(migrated.data, undefined);
        assert.equal(migrated.text, undefined);
      }
    }

    const entry = catalog.resolve('coinbase.list_portfolios', origin);
    const consent = await FsbConsentGate.evaluate({ origin, slug: entry.recipe.id, method: 'POST', entry });
    assert.equal(consent.decision, 'allow');
    assert.equal(consent.sideEffectClass, 'read');
    const options = { trustedProvenance: 'bundled', tabOrigin: origin };
    assert.equal(interpretRecipe(entry.recipe, { portfolio_id: 'fixture-other-account' }, options).success, false);
    assert.equal(interpretRecipe(entry.recipe, {}, { ...options, tabOrigin: 'https://api.coinbase.com' }).success, false);
    for (const mutate of [
      recipe => { recipe.request.graphql.query = 'mutation ListPortfolios { fixture }'; },
      recipe => { recipe.request.graphql.query += '\nquery Other { viewer { id } }'; },
      recipe => { recipe.request.graphql.variables = { accountId: 'fixture-other-account' }; },
      recipe => { recipe.request.header['CB-CLIENT'] = 'NotCoinbaseWeb'; },
      recipe => { recipe.endpoint += '/other'; }
    ]) {
      const altered = structuredClone(entry.recipe);
      mutate(altered);
      assert.equal(catalog.isReviewedPostRead(altered), false);
      assert.equal(interpretRecipe(altered, {}, options).success, false);
    }
    for (const [status, code] of [
      [302, 'RECIPE_LOGGED_OUT'], [401, 'RECIPE_LOGGED_OUT'], [403, 'RECIPE_FORBIDDEN'], [429, 'RECIPE_RATE_LIMITED']
    ]) {
      const { migrated } = await replayPair(entry.recipe, entry.legacyHandler.handler, {}, { data: { viewer } },
        origin, { invoke, status });
      assert.equal(migrated.code, code);
      assert.equal(migrated.data, undefined);
    }
    const comparisonEntry = catalog.resolve('coinbase.compare_asset_prices', origin);
    const tamperedComparison = structuredClone(comparisonEntry.recipe);
    tamperedComparison.request.graphql.variables = { uuid0: 'unreviewed-selection' };
    assert.equal(catalog.isReviewedPostRead(tamperedComparison), false);
    assert.equal(interpretRecipe(tamperedComparison, { uuids: ['asset-one'] }, options).success, false);
    assert.equal(interpretRecipe(comparisonEntry.recipe, { uuids: [] }, options).success, false);
    assert.equal(interpretRecipe(comparisonEntry.recipe, { uuids: Array(11).fill('asset-one') }, options).success, false);
    const migration = structuredClone(index.migration);
    migration.cohorts.find(cohort => cohort.id === 'coinbase-reads').enabled = false;
    globalThis.FsbRecipeIndex = { ...index, migration };
    for (const { slug } of coinbaseCohortCases()) assert.equal(catalog.resolve(slug, origin).tier, 'T1a', slug);
    const compareArgs = { uuids: ['asset-two', 'asset-one'], quote_currency: 'EUR' };
    const fallback = await replayPair(comparisonEntry.recipe, comparisonEntry.legacyHandler.handler, compareArgs,
      { data: comparisonData(compareArgs) }, origin, { invoke, rollback: true });
    assert.equal(fallback.migrated.tier, 'T1a');
    assert.deepEqual(fallback.migrated.data.assets.map(row => row.uuid), compareArgs.uuids);
  } finally {
    if (prior === undefined) delete globalThis.FsbRecipeIndex;
    else globalThis.FsbRecipeIndex = prior;
  }
});

test('YNAB current-user read matches the legacy requests and projection through the packaged router', async () => {
  const { compileReadCandidate } = await compiler;
  const { ynabCohortCase } = await cohortGuide;
  const { slug, handler, options, payloads } = ynabCohortCase();
  const catalog = require('../extension/utils/capability-catalog.js');
  const { invoke } = require('../extension/utils/capability-router.js');
  const prior = {
    FsbRecipeIndex: globalThis.FsbRecipeIndex,
    FsbConsentPolicyStore: globalThis.FsbConsentPolicyStore,
    FsbCapabilityFetch: globalThis.FsbCapabilityFetch
  };
  const origin = handler.origin;
  const bundle = require('../extension/catalog/recipe-index.generated.js');
  const migration = structuredClone(bundle.migration);
  try {
    globalThis.FsbRecipeIndex = { ...bundle, migration };
    catalog.seedHeadHandlers();
    const entry = catalog.resolve(slug, origin);
    assert.equal(entry.tier, 'T1b');
    assert.equal(entry.legacyHandler.handler, handler);
    assert.deepEqual((await compileReadCandidate(slug, handler, options)).recipe, entry.recipe);
    for (const payload of payloads) {
      const { migrated, request } = await replayPair(entry.recipe, handler, {}, payload, origin, { invoke });
      assert.equal(request.headers['x-session-token'], 'fixture-ynab-session');
      assert.equal(request.headers['x-ynab-device-id'], '00000000-0000-4000-8000-000000000007');
      assert.equal(request.headers['x-ynab-device-app-version'], '1.2.3');
      assert.deepEqual(migrated.data.user, {
        id: payload.id ?? '', first_name: payload.first_name ?? '', email: payload.email ?? ''
      });
      assert.doesNotMatch(JSON.stringify(migrated), /fixture-ynab-session|unreturned/);
    }
    const { request } = await replayPair(entry.recipe, handler, {}, payloads[0], origin, {
      bootstrapBody: '<meta name="session-token" content="fixture-ynab-session">', invoke
    });
    assert.equal(request.headers['x-ynab-device-app-version'], undefined);
    for (const payload of [{ error: { detail: 'unreturned' } }, { errors: [] }, { success: false }]) {
      const { legacy, migrated } = await replayPair(entry.recipe, handler, {}, payload);
      assert.equal(legacy.success, false);
      assert.equal(migrated.success, false);
      assert.equal(migrated.data, undefined);
    }
    const httpErrors = [[401, 'RECIPE_LOGGED_OUT'], [403, 'RECIPE_FORBIDDEN'],
      [429, 'RECIPE_RATE_LIMITED'], [500, 'RECIPE_HTTP_5XX']];
    for (const [status, code] of httpErrors) {
      const { legacy, migrated } = await replayPair(entry.recipe, handler, {}, payloads[0], origin, { status, invoke });
      assert.equal(legacy.success, false);
      assert.equal(migrated.success, false);
      assert.equal(migrated.code, code);
      assert.equal(migrated.status, status);
      assert.equal(migrated.data, undefined);
    }

    let networkCalls = 0;
    globalThis.FsbCapabilityFetch = { executeBoundSpec: async () => { networkCalls++; } };
    globalThis.FsbConsentPolicyStore = {
      readPolicies: async () => ({}),
      getConsentForOrigin: () => ({ mode: 'off' })
    };
    const denied = await invoke(slug, {}, { origin, tabId: 7 });
    assert.equal(denied.code, 'RECIPE_CONSENT_REQUIRED');
    assert.equal(networkCalls, 0);

    migration.cohorts.find(cohort => cohort.id === 'ynab-read').enabled = false;
    const restored = catalog.resolve(slug, origin);
    assert.equal(restored.tier, 'T1a');
    assert.equal(restored.handler, handler);
  } finally {
    for (const [name, value] of Object.entries(prior)) {
      if (value === undefined) delete globalThis[name];
      else globalThis[name] = value;
    }
  }
});

test('YNAB keeps the session carrier in the selected tab and rejects altered scope', async () => {
  await compiler;
  const recipe = require('../catalog/recipes/cohorts/ynab.get_current_user.json');
  const { spec } = interpretRecipe(recipe, {}, { trustedProvenance: 'bundled', tabOrigin: recipe.origin });
  const dashboard = dashboardFixtures.ynab;
  const page = recipe.origin + dashboard.path;
  const original = { location: globalThis.location, fetch: globalThis.fetch };
  const cases = [
    { url: 'https://api.ynab.com/v1/user', calls: 0, failure: 'origin' },
    { url: recipe.origin + '/api/v1/catalog', method: 'POST', calls: 0, failure: 'origin' },
    { url: spec.url + '?user=other', calls: 0, failure: 'origin' },
    { activePage: recipe.origin + '/api/v2/user', calls: 0, failure: 'origin' },
    { activePage: page + '?select=other', calls: 0, failure: 'origin' },
    { pinnedPage: recipe.origin + '/different-tab', calls: 0, failure: 'origin' },
    { bootstrap: '<meta name="session-token" data-content="fixture-ynab-session">', calls: 1, failure: 'auth' },
    { bootstrap: '<meta name="session-token" content="broken token">', calls: 1, failure: 'auth' },
    { navigateAt: 1, calls: 1, failure: 'origin' },
    { navigateAt: 2, calls: 2, failure: 'origin' },
    { navigateOnRead: true, calls: 2, failure: 'origin' },
    { redirectAt: 1, calls: 1, redirected: true },
    { redirectAt: 2, calls: 2, redirected: true },
    { payload: '{"id":"\\u0066ixture-ynab-session"}', calls: 2, failure: 'network' }
  ];
  try {
    for (const row of cases) {
      const activePage = row.activePage || page;
      globalThis.location = { origin: recipe.origin, href: activePage };
      let calls = 0;
      globalThis.fetch = async (url, init) => {
        calls++;
        assert.equal(url, calls === 1 ? page : spec.url);
        assert.equal(init.method, 'GET');
        assert.equal(init.mode, 'same-origin');
        assert.equal(init.credentials, 'include');
        assert.equal(init.redirect, 'manual');
        const otherPlan = recipe.origin + '/abcdef01-2345-6789-abcd-ef0123456789/budget';
        if (calls === row.navigateAt) globalThis.location.href = otherPlan;
        if (calls === 2 && row.navigateOnRead) {
          return {
            status: 200, ok: true, url,
            text: async () => {
              globalThis.location.href = otherPlan;
              return '{"id":"fixture-user"}';
            }
          };
        }
        const status = calls === row.redirectAt ? 302 : 200;
        const body = calls === 1 ? row.bootstrap ?? dashboard.html : row.payload || '{}';
        const response = new Response(body, { status, headers: {
          Location: 'https://elsewhere.example/', 'Retry-After': 'fixture-ynab-session'
        } });
        Object.defineProperty(response, 'url', { value: url });
        return response;
      };
      const outcome = await capabilityFetchInPage({
        ...spec, dashboardPageUrl: row.pinnedPage || activePage, dashboardTabId: 7,
        url: row.url || spec.url, method: row.method || spec.method
      });
      assert.equal(calls, row.calls);
      assert.equal(outcome.failureKind, row.failure);
      if (row.redirected) assert.equal(outcome.redirected, true);
      assert.doesNotMatch(JSON.stringify(outcome), /fixture-ynab-session|elsewhere\.example/);
    }
  } finally {
    for (const [name, value] of Object.entries(original)) {
      if (value === undefined) delete globalThis[name];
      else globalThis[name] = value;
    }
  }
});

test('Datadog metric inventory keeps the legacy time window and local prefix filter', async () => {
  const catalog = require('../extension/utils/capability-catalog.js');
  const { invoke } = require('../extension/utils/capability-router.js');
  const slug = 'datadog.list_metrics';
  const origin = 'https://app.datadoghq.com';
  const originalIndex = globalThis.FsbRecipeIndex;
  const now = Date.now;
  try {
    Date.now = () => 1700003600123;
    globalThis.FsbRecipeIndex = require('../extension/catalog/recipe-index.generated.js');
    catalog.seedHeadHandlers();
    const entry = catalog.resolve(slug, origin);
    assert.equal(entry.tier, 'T1b');
    assert.ok(entry.legacyHandler);
    const payload = { from: '1700000000', metrics: ['system.cpu', 'system.memory', 'app.latency'] };
    for (const [args, timestamp, metrics] of [
      [{ query: 'system.*' }, 1700000000, ['system.cpu', 'system.memory']],
      [{ query: 'app.', from: 1699999999 }, 1699999999, ['app.latency']],
      [{ query: '*', from: 0 }, 1700000000, payload.metrics],
      [{ query: 'SYSTEM.' }, 1700000000, []]
    ]) {
      const { migrated, request } = await replayPair(entry.recipe, entry.legacyHandler.handler, args, payload, origin, { invoke });
      assert.equal(request.url, origin + '/api/v1/metrics?from=' + timestamp);
      assert.equal(request.credentials, 'include');
      assert.equal(request.redirect, 'manual');
      assert.deepEqual(migrated.data.metrics, metrics);
    }
    const denied = await replayPair(entry.recipe, entry.legacyHandler.handler, { query: 'system.' },
      { errors: ['fixture forbidden'] }, origin, { invoke, status: 403 });
    assert.equal(denied.migrated.code, 'RECIPE_FORBIDDEN');
    const extraSelector = { ...entry.recipe, request: { ...entry.recipe.request, query: { from: '{{from?}}', host: 'fixture' } } };
    assert.equal(interpretRecipe(extraSelector, { query: 'system.' },
      { trustedProvenance: 'bundled', tabOrigin: origin }).success, false);
  } finally {
    Date.now = now;
    if (originalIndex === undefined) delete globalThis.FsbRecipeIndex;
    else globalThis.FsbRecipeIndex = originalIndex;
  }
});

test('Datadog dashboard searches filter the returned page without sending filters upstream', async () => {
  await compiler;
  const catalog = require('../extension/utils/capability-catalog.js');
  const { invoke } = require('../extension/utils/capability-router.js');
  const origin = 'https://app.datadoghq.com';
  const basic = 'datadog.search_dashboards';
  const advanced = 'datadog.search_dashboards_advanced';
  const bundle = require('../extension/catalog/recipe-index.generated.js');
  const previous = globalThis.FsbRecipeIndex;
  const author = 'fixture@example.test';
  const dashboards = [
    { id: 'title', title: 'WEB traffic', author_handle: author },
    { id: 'description', description: 'Web status', author_handle: 'other@example.test' },
    { id: 'billing', title: 'Billing', author_handle: author },
    null,
    ...Array.from({ length: 26 }, (_, index) => ({ id: 'extra-' + index, title: 'Web fixture' }))
  ];
  const payload = { dashboards, meta: { source: 'fixture' } };
  try {
    const migration = structuredClone(bundle.migration);
    globalThis.FsbRecipeIndex = { ...bundle, migration };
    catalog.seedHeadHandlers();
    const replay = (slug, args, data = payload, http) => {
      const { recipe, legacyHandler } = catalog.resolve(slug, origin);
      return replayPair(recipe, legacyHandler.handler, args, data, origin, { invoke, ...http });
    };
    for (const [slug, args, matches] of [
      [basic, { query: 'wEb', limit: 2 }, dashboards.slice(0, 2)],
      [basic, { query: 'Billing' }, [dashboards[2]]],
      [advanced, { query: 'web', author_handle: author }, [dashboards[0]]],
      [advanced, { author_handle: author }, [dashboards[0], dashboards[2]]],
      [advanced, { author_handle: author.toUpperCase() }, []],
      [advanced, {}, [...dashboards.slice(0, 3), ...dashboards.slice(4, 26)]]
    ]) {
      const { request, migrated } = await replay(slug, args);
      assert.equal(migrated.tier, 'T1b', slug);
      assert.equal(request.url, origin + '/api/v1/dashboard?count=100&start=0', slug);
      assert.equal(request.method, 'GET', slug);
      const truncated = matches.length === (args.limit || 25);
      assert.deepEqual(migrated.data, { ...payload, dashboards: matches, truncated, next_start: null }, slug);
    }
    const empty = await replay(advanced, {}, { meta: payload.meta });
    assert.deepEqual(empty.migrated.data, { dashboards: [], meta: payload.meta, truncated: false, next_start: null });
    // Datadog returns at most 100 dashboards at a time, so a match can be further on.
    const full = Array.from({ length: 100 }, (_, index) => ({ id: 'full-' + index, title: 'Fixture ' + index }));
    for (const slug of [basic, advanced]) {
      const first = await replay(slug, { query: 'web' }, { dashboards: full });
      assert.deepEqual(first.migrated.data, { dashboards: [], truncated: false, next_start: 100 }, slug);
      const second = await replay(slug, { query: 'web', start: 100 }, { dashboards: [dashboards[0]] });
      assert.equal(second.request.url, origin + '/api/v1/dashboard?count=100&start=100', slug);
      assert.deepEqual(second.migrated.data, { dashboards: [dashboards[0]], truncated: false, next_start: null }, slug);
    }
    const denied = await replay(advanced, { author_handle: author }, { errors: ['Fixture permission denied'] }, { status: 403 });
    assert.equal(denied.migrated.code, 'RECIPE_FORBIDDEN');
    const invalid = await replay(basic, { query: 'web' }, { dashboards, errors: ['Fixture failure'] });
    assert.equal(invalid.migrated.success, false);
    assert.equal(invalid.migrated.data, undefined);
    const { recipe, legacyHandler } = catalog.resolve(advanced, origin);
    migration.cohorts.find(cohort => cohort.operations.includes(advanced)).enabled = false;
    const { migrated } = await replayPair(recipe, legacyHandler.handler, { author_handle: author, limit: 1 }, payload,
      origin, { invoke, rollback: true });
    assert.equal(migrated.tier, 'T1a');
    assert.deepEqual(migrated.data, { ...payload, dashboards: [dashboards[0]], truncated: true, next_start: null });
  } finally {
    if (previous === undefined) delete globalThis.FsbRecipeIndex;
    else globalThis.FsbRecipeIndex = previous;
  }
});

test('Asana workspace users say when the list was cut and replay an offset only for a whole page', async () => {
  const catalog = require('../extension/utils/capability-catalog.js');
  const { invoke } = require('../extension/utils/capability-router.js');
  const slug = 'asana.list_users_for_workspace';
  const origin = 'https://app.asana.com';
  const prior = globalThis.FsbRecipeIndex;
  try {
    globalThis.FsbRecipeIndex = require('../extension/catalog/recipe-index.generated.js');
    catalog.seedHeadHandlers();
    const entry = catalog.resolve(slug, origin);
    assert.equal(entry.tier, 'T1b');
    assert.ok(entry.legacyHandler);
    const handler = entry.legacyHandler.handler;
    const args = { workspace_gid: 'fixture/workspace' };
    const users = Array.from({ length: 22 }, (_, gid) => ({ gid: String(gid), name: 'Fixture ' + gid }));
    const cursor = 'fixture+/=';
    const payload = { data: users, next_page: { offset: cursor } };
    for (const [input, count] of [[args, 20], [{ ...args, limit: 1 }, 1]]) {
      const first = await replayPair(entry.recipe, handler, input, payload, origin, { invoke });
      const url = new URL(first.request.url);
      assert.equal(url.pathname, '/api/1.0/workspaces/fixture%2Fworkspace/users');
      assert.deepEqual([...url.searchParams], [['opt_fields', 'name,email']]);
      // The cursor points past Asana's whole reply. Following it after a cut would skip the users in between.
      assert.deepEqual(first.migrated.data, { data: users.slice(0, count), total: 22, truncated: true, next_page: null });
    }
    const whole = await replayPair(entry.recipe, handler, { ...args, limit: 22 }, payload, origin, { invoke });
    assert.deepEqual(whole.migrated.data, { ...payload, total: 22, truncated: false });
    const second = await replayPair(entry.recipe, handler, { ...args, offset: whole.migrated.data.next_page.offset },
      { data: [users[21]], next_page: null }, origin, { invoke });
    assert.equal(new URL(second.request.url).searchParams.get('offset'), cursor);
    assert.deepEqual(second.migrated.data, { data: [users[21]], next_page: null, total: 1, truncated: false });
    // Asana documents at most 2000 users for this endpoint, so one call can return them all.
    const everyone = Array.from({ length: 2000 }, (_, gid) => ({ gid: String(gid), name: 'Fixture ' + gid }));
    const all = await replayPair(entry.recipe, handler, { ...args, limit: 2000 }, { data: everyone }, origin, { invoke });
    assert.equal(all.migrated.data.data.length, 2000);
    assert.equal(all.migrated.data.truncated, false);
    assert.equal(interpretRecipe(entry.recipe, { ...args, limit: 2001 },
      { trustedProvenance: 'bundled', tabOrigin: origin }).success, false);
    const forbidden = await replayPair(entry.recipe, handler, args, { errors: [{ message: 'fixture' }] },
      origin, { invoke, status: 403 });
    assert.equal(forbidden.migrated.code, 'RECIPE_FORBIDDEN');
    const invalid = await replayPair(entry.recipe, handler, args, { data: users, errors: [{ message: 'fixture' }] }, origin, { invoke });
    assert.equal(invalid.migrated.success, false);
    assert.equal(invalid.migrated.data, undefined);
    assert.equal(interpretRecipe(entry.recipe, args, {
      trustedProvenance: 'bundled', tabOrigin: 'https://example.test'
    }).success, false);
  } finally {
    if (prior === undefined) delete globalThis.FsbRecipeIndex;
    else globalThis.FsbRecipeIndex = prior;
  }
});

test('packaged Vercel lists pass the returned timestamp to until and keep existing filters', async () => {
  const catalog = require('../extension/utils/capability-catalog.js');
  const { invoke } = require('../extension/utils/capability-router.js');
  const bundled = require('../extension/catalog/recipe-index.generated.js');
  const previous = globalThis.FsbRecipeIndex;
  const origin = 'https://vercel.com';
  const migration = structuredClone(bundled.migration);
  const cursor = 1700000000123;
  const from = '1600000000000';
  const pagination = { count: 1, next: cursor, prev: null };
  const repo = 'fixture & docs';
  const firstDeployment = { uid: 'dpl-current', name: repo, state: 'READY' };
  const secondDeployment = { uid: 'dpl-earlier', name: repo, state: 'READY' };
  const project = {
    id: 'prj-current', name: repo, framework: 'nextjs', live: true,
    link: { type: 'github', org: 'fixture', repo: 'docs' },
    latestDeployments: [{ id: 'dpl-current', url: 'fixture.vercel.app', readyState: 'READY' }],
    targets: { production: { id: 'dpl-current', readyState: 'READY' }, preview: null }
  };
  const rawProject = {
    ...project,
    env: [{ key: 'API_KEY', value: 'fixture-private-value' }],
    protectionBypass: { 'fixture-private-bypass': {} },
    link: { ...project.link, deployHooks: [{ url: 'fixture-private-hook' }] },
    latestDeployments: [{ ...project.latestDeployments[0], oidcTokenClaims: { sub: 'fixture-private-claim' } }],
    targets: { ...project.targets, production: { ...project.targets.production, meta: { extra: 'fixture-private-meta' } } }
  };
  const cases = [
    ['vercel.list_deployments', '/api/v6/deployments', 'deployments',
      { project: repo, target: 'production', state: 'READY' },
      { projectId: repo, target: 'production', state: 'READY' },
      firstDeployment, firstDeployment, secondDeployment],
    ['vercel.list_projects', '/api/v9/projects', 'projects',
      { search: repo }, { search: repo }, rawProject, project, {
        id: 'prj-earlier', name: 'Older project',
        link: { type: 'bitbucket', name: 'Fixture', owner: 'workspace', slug: 'fixture', workspaceUuid: 'workspace-id' }
      }]
  ];
  try {
    globalThis.FsbRecipeIndex = { ...bundled, migration };
    catalog.seedHeadHandlers();
    for (const [slug, path, collection, filters, query, rawItem, item, olderItem] of cases) {
      const { recipe, legacyHandler, tier } = catalog.resolve(slug, origin);
      assert.equal(tier, 'T1b', slug);
      const args = { ...filters, limit: 1, from };
      const payload = { [collection]: [rawItem], pagination };
      const expected = { [collection]: [item], pagination };
      const first = await replayPair(recipe, legacyHandler.handler, args, payload, origin, { invoke });
      assert.equal(first.migrated.tier, 'T1b');
      assert.equal(new URL(first.request.url).pathname, path);
      assert.deepEqual(Object.fromEntries(new URL(first.request.url).searchParams), { ...query, limit: '1', from });
      assert.deepEqual(first.migrated.data, expected);
      assert.doesNotMatch(JSON.stringify(first.migrated), /fixture-private-/);

      // A browser reports an apostrophe in a query as %27. That is the same address, not a redirect.
      const [filter] = Object.keys(filters);
      const quoted = await replayPair(recipe, legacyHandler.handler, { ...args, [filter]: "bob's app" }, payload, origin, { invoke });
      assert.match(quoted.request.url, /=bob%27s/);
      assert.equal(quoted.migrated.tier, 'T1b', JSON.stringify(quoted.migrated));
      assert.deepEqual(quoted.migrated.data, expected);

      const nextArgs = { ...args, until: first.migrated.data.pagination.next };
      const secondPayload = { [collection]: [olderItem], pagination: { count: 1, next: null, prev: cursor } };
      const second = await replayPair(recipe, legacyHandler.handler, nextArgs, secondPayload, origin, { invoke });
      assert.deepEqual(Object.fromEntries(new URL(second.request.url).searchParams), {
        ...query, limit: '1', from, until: String(cursor)
      });
      assert.deepEqual(second.migrated.data, secondPayload);

      const options = { trustedProvenance: 'bundled', tabOrigin: origin };
      for (const until of [-1, 1.5, 'not-a-timestamp', Number.MAX_SAFE_INTEGER + 1]) {
        assert.equal(interpretRecipe(recipe, { ...args, until }, options).success, false);
      }
      const denied = await replayPair(recipe, legacyHandler.handler, args, { error: { code: 'forbidden' } },
        origin, { invoke, status: 403 });
      assert.equal(denied.migrated.code, 'RECIPE_FORBIDDEN');
    }

    migration.cohorts.find(cohort => cohort.id === 'vercel-reads').enabled = false;
    for (const [slug, , collection, filters, , rawItem, item] of cases) {
      const recipe = bundled.recipes.find(row => row.id === slug);
      const { handler, tier } = catalog.resolve(slug, origin);
      assert.equal(tier, 'T1a', slug);
      const result = await replayPair(recipe, handler,
        { ...filters, until: cursor }, { [collection]: [rawItem], pagination }, origin, { invoke, rollback: true });
      assert.equal(result.migrated.tier, 'T1a');
      assert.equal(new URL(result.request.url).searchParams.get('until'), String(cursor));
      assert.deepEqual(result.migrated.data, { [collection]: [item], pagination });
      assert.doesNotMatch(JSON.stringify(result.migrated), /fixture-private-/);
    }
  } finally {
    if (previous === undefined) delete globalThis.FsbRecipeIndex;
    else globalThis.FsbRecipeIndex = previous;
  }
});

test('packaged Vercel profile preserves both profile envelopes and returns only profile metadata', async () => {
  const catalog = require('../extension/utils/capability-catalog.js');
  const { invoke } = require('../extension/utils/capability-router.js');
  const bundled = require('../extension/catalog/recipe-index.generated.js');
  const previous = globalThis.FsbRecipeIndex;
  const origin = 'https://vercel.com';
  const slug = 'vercel.get_user';
  const migration = structuredClone(bundled.migration);
  const profile = { uid: 'fixture-user', username: 'fixture', email: 'fixture@example.invalid', name: null, billing: { plan: 'pro' } };
  const raw = { ...profile, token: 'fixture-private-token', billing: { ...profile.billing, extra: 'fixture-private-billing' } };
  try {
    globalThis.FsbRecipeIndex = { ...bundled, migration };
    catalog.seedHeadHandlers();
    const { recipe, legacyHandler, tier } = catalog.resolve(slug, origin);
    assert.equal(tier, 'T1b');
    const wrapped = { user: raw, extra: 'fixture-private-envelope' };
    for (const [payload, expected] of [[raw, profile], [wrapped, { user: profile }]]) {
      const { migrated, request } = await replayPair(recipe, legacyHandler.handler, {}, payload, origin, { invoke });
      assert.equal(migrated.tier, 'T1b');
      assert.equal(request.url, origin + '/api/www/user');
      assert.deepEqual(migrated.data, expected);
      assert.doesNotMatch(JSON.stringify(migrated), /fixture-private-/);
    }
    for (const payload of [{ user: null }, { user: { username: '' } }, { user: profile, error: { code: 'invalid' } }]) {
      const { migrated } = await replayPair(recipe, legacyHandler.handler, {}, payload, origin, { invoke });
      assert.equal(migrated.success, false);
      assert.equal(migrated.data, undefined);
    }
    const options = { trustedProvenance: 'bundled', tabOrigin: origin };
    assert.equal(interpretRecipe(recipe, {}, { ...options, tabOrigin: 'https://example.test' }).success, false);
    assert.equal(interpretRecipe({ ...recipe, endpoint: '/api/v2/user' }, {}, options).success, false);
    const altered = { ...recipe, request: { ...recipe.request, query: { slug: 'another-team' } } };
    assert.equal(interpretRecipe(altered, {}, options).success, false);

    migration.cohorts.find(cohort => cohort.id === 'vercel-reads').enabled = false;
    const { migrated } = await replayPair(recipe, legacyHandler.handler, {}, wrapped, origin, { invoke, rollback: true });
    assert.equal(migrated.tier, 'T1a');
    assert.deepEqual(migrated.data, { user: profile });
    assert.doesNotMatch(JSON.stringify(migrated), /fixture-private-/);
  } finally {
    if (previous === undefined) delete globalThis.FsbRecipeIndex;
    else globalThis.FsbRecipeIndex = previous;
  }
});

const figmaOrigin = 'https://www.figma.com';
const figmaUser = '9007199254740992';
const figmaOtherUser = '9007199254740993';
const figmaPage = figmaOrigin + '/files/team/100/design';
const figmaSelectedPage = figmaPage + '?fuid=' + figmaUser;

async function replayFigmaAccountRead(slug, args, options = {}) {
  const { invoke } = require('../extension/utils/capability-router.js');
  const saved = { chrome: globalThis.chrome, location: globalThis.location, document: globalThis.document, fetch: globalThis.fetch };
  const tabId = 7;
  const tabUrl = options.tabUrl || figmaSelectedPage;
  const requests = [];
  const injections = [];
  const preference = JSON.stringify({ fileBrowserUserId: options.preference ?? figmaOtherUser, unused: 'fixture-private-preference' });
  const profileCookie = JSON.stringify(options.plain ? preference : Buffer.from(preference, 'utf8').toString('base64'));
  const script = 'window.INITIAL_OPTIONS = {"fuid":' + figmaUser + '};';
  try {
    globalThis.location = new URL(options.pageUrl || tabUrl);
    globalThis.document = {
      cookie: '__Host-figma.authn-state=' + (options.signedOut ? '0' : '1') + '; recent_user_data=' + encodeURIComponent(profileCookie),
      querySelectorAll(selector) {
        assert.equal(selector, 'script:not([src])');
        return (options.scripts ?? [script]).map(textContent => ({ textContent }));
      }
    };
    globalThis.chrome = {
      tabs: { get: async id => ({ id, url: tabUrl }) },
      scripting: { executeScript: async ({ world, target, func, args: scriptArgs }) => {
        const pageArgs = structuredClone(scriptArgs);
        injections.push({ world, target, request: pageArgs[0] });
        return [{ result: await func(...pageArgs) }];
      } }
    };
    globalThis.fetch = async (url, init) => {
      requests.push({ url, init });
      if (options.navigateDuringRead) globalThis.location = new URL(options.navigateDuringRead);
      const response = new Response(options.body ?? JSON.stringify(options.payload), {
        status: options.status ?? 200, headers: { 'Content-Type': 'application/json', ...options.headers }
      });
      Object.defineProperty(response, 'url', { value: options.finalUrl || url });
      return response;
    };
    const result = await invoke(slug, args, { tabId, origin: figmaOrigin, url: tabUrl });
    return { result, requests, injections };
  } finally {
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) delete globalThis[key];
      else globalThis[key] = value;
    }
  }
}

test('Figma account recipes and fallback use the selected tab for all five reads', async () => {
  await compiler;
  const catalog = require('../extension/utils/capability-catalog.js');
  const bundled = require('../extension/catalog/recipe-index.generated.js');
  require('../extension/catalog/handlers/figma.js');
  const previous = globalThis.FsbRecipeIndex;
  const migration = structuredClone(bundled.migration);
  const cohort = migration.cohorts.find(row => row.id === 'figma-reads');
  const user = { id: figmaUser, name: 'Selected', email: 'selected@example.invalid', img_url: 'https://example.invalid/profile',
    handle: 'selected', created_at: '' };
  const team = { id: '100', name: 'Design', description: null, img_url: null, created_at: '', editors: 3, is_paid: true };
  const file = { key: 'file-key', name: 'Design', editor_type: 'design', team_id: '100', folder_id: '200',
    creator_id: figmaUser, created_at: '', updated_at: '', link_access: '', description: null, thumbnail_url: null,
    trashed_at: null, url: 'https://www.figma.com/design/file-key' };
  const recent = { id: 'recent', file_key: 'file-key', file_name: 'Design', page_name: 'Page 1', url: '', accessed_at: '', thumbnail_url: null };
  const cases = [
    ['get_current_user', {}, '/api/session/state', {},
      { users: [{ id: figmaOtherUser, email: 'other@example.invalid' }, { ...user, token: 'fixture-private-token' }] }, { user }],
    ['list_teams', {}, '/api/session/state', {}, { teams: [team] }, { teams: [team] }],
    ['get_team_info', { team_id: '100' }, '/api/user/state', { team_id: '100' },
      { teams: [{ id: '101', name: 'Different team' }, { ...team, editors: '3' }] }, { team }],
    ['list_files', { folder_id: '200' }, '/api/folders/200/files', {},
      { files: [{ ...file, editor_type: undefined, url: undefined, edit_url: file.url }] }, { files: [file] }],
    ['list_recent_files', {}, '/api/recent_prototypes', { is_global: 'true', include_repo: 'true' },
      { recent_prototypes: [{ id: recent.id, fig_file: { key: file.key, name: file.name }, name: 'Page 1' }] }, { recent_files: [recent] }]
  ];
  try {
    globalThis.FsbRecipeIndex = { ...bundled, migration };
    catalog.seedHeadHandlers();
    for (const enabled of [true, false]) {
      cohort.enabled = enabled;
      const tier = enabled ? 'T1b' : 'T1a';
      for (const [action, args, path, filters, meta, expected] of cases) {
        const slug = 'figma.' + action;
        assert.equal(catalog.resolve(slug, figmaOrigin).tier, tier, slug);
        const tabUrl = figmaSelectedPage + '&node-id=123';
        const { result, requests, injections } = await replayFigmaAccountRead(slug, args, {
          tabUrl, payload: { meta: { ...meta, fuid: figmaUser, extra: 'fixture-private-metadata' } }
        });
        assert.equal(result.tier, tier, JSON.stringify(result));
        assert.deepEqual(result.data, expected, slug);
        assert.doesNotMatch(JSON.stringify(result), /fixture-private-|other@example/);
        assert.deepEqual(injections, [{
          world: 'ISOLATED', target: { tabId: 7 },
          request: { origin: figmaOrigin, namespace: 'figma', action, args, tabUrl: figmaSelectedPage }
        }]);
        assert.equal(requests.length, 1, slug);
        const { url, init } = requests[0];
        const target = new URL(url);
        assert.equal(target.origin, figmaOrigin);
        assert.equal(target.pathname, path);
        assert.deepEqual(Object.fromEntries(target.searchParams), { ...filters, fuid: figmaUser });
        assert.deepEqual(init.headers, { Accept: 'application/json' });
        assert.equal(init.method, 'GET');
        assert.equal(init.credentials, 'include');
        assert.equal(init.mode, 'same-origin');
        assert.equal(init.redirect, 'manual');
        assert.equal(init.body, undefined);
      }
    }
  } finally {
    if (previous === undefined) delete globalThis.FsbRecipeIndex;
    else globalThis.FsbRecipeIndex = previous;
  }
});

test('Figma account reads fail closed on conflicting account or resource evidence', async () => {
  await compiler;
  const catalog = require('../extension/utils/capability-catalog.js');
  const bundled = require('../extension/catalog/recipe-index.generated.js');
  require('../extension/catalog/handlers/figma.js');
  const previous = globalThis.FsbRecipeIndex;
  const slug = 'figma.get_current_user';
  const payload = { meta: { users: [{ id: figmaUser, name: 'Selected' }] } };
  try {
    globalThis.FsbRecipeIndex = bundled;
    catalog.seedHeadHandlers();
    for (const plain of [false, true]) {
      const { result, requests } = await replayFigmaAccountRead(slug, {}, {
        tabUrl: figmaPage, preference: figmaUser, plain, payload
      });
      assert.equal(result.data.user.id, figmaUser);
      assert.equal(requests.length, 1);
    }
    const noRequest = [
      ['missing tab state', { scripts: [] }],
      ['conflicting script values', { scripts: ['INITIAL_OPTIONS = {"fuid":"' + figmaOtherUser + '","other":{"fuid":"' + figmaUser + '"}};'] }],
      ['conflicting explicit account', { tabUrl: figmaPage + '?fuid=' + figmaOtherUser }],
      ['duplicate explicit account', { tabUrl: figmaSelectedPage + '&fuid=' + figmaUser }],
      ['conflicting browser preference', { tabUrl: figmaPage }],
      ['navigation before the injection', { pageUrl: figmaPage + '/other?fuid=' + figmaUser }],
      ['different live origin', { pageUrl: 'https://example.invalid/' }],
      ['signed-out tab', { signedOut: true }]
    ];
    for (const [label, options] of noRequest) {
      const { result, requests } = await replayFigmaAccountRead(slug, {}, { ...options, payload });
      assert.equal(result.success, false, label);
      assert.equal(requests.length, 0, label);
    }
    const invalidFolder = await replayFigmaAccountRead('figma.list_files', { folder_id: '../session/state' }, { payload });
    assert.equal(invalidFolder.result.code, 'RECIPE_SCHEMA_INVALID');
    assert.equal(invalidFolder.requests.length, 0);

    const responses = [
      [slug, {}, { payload: { meta: { users: [{ id: figmaOtherUser }] } } }, 'figma-requested-resource-missing'],
      [slug, {}, { payload: { meta: { users: [{ id: Number(figmaOtherUser) }] } } }, 'figma-requested-resource-missing'],
      [slug, {}, { payload: { meta: { ...payload.meta, fuid: figmaOtherUser } } }, 'figma-response-account-mismatch'],
      ['figma.get_team_info', { team_id: '100' }, { payload: { meta: { teams: [{ id: '101' }] } } }, 'figma-requested-resource-missing'],
      ['figma.list_teams', {}, { payload: { meta: { teams: [{ id: '101' }], users: [{ id: figmaOtherUser }] } } }, 'figma-response-account-mismatch'],
      [slug, {}, { payload, navigateDuringRead: figmaPage + '?fuid=' + figmaOtherUser }, 'figma-tab-account-changed'],
      [slug, {}, { payload, finalUrl: figmaOrigin + '/api/user/state' }, 'figma-http-error'],
      [slug, {}, { body: 'x'.repeat(4 * 1024 * 1024 + 1) }, 'figma-response-too-large'],
      [slug, {}, { payload: { error: true }, status: 403 }, 'http-403']
    ];
    for (const [op, args, options, reason] of responses) {
      const { result, requests } = await replayFigmaAccountRead(op, args, options);
      assert.equal(requests.length, 1, reason);
      assert.equal(result.success, false, reason);
      assert.equal(result.data, undefined, reason);
      assert.equal(result.reason, reason);
    }
    const throttled = await replayFigmaAccountRead(slug, {}, {
      payload: { error: true }, status: 429, headers: { 'Retry-After': '2' }
    });
    assert.equal(throttled.result.code, 'RECIPE_RATE_LIMITED');
    assert.equal(throttled.result.retryAfterMs, 2000);
    const { recipe } = catalog.resolve(slug, figmaOrigin);
    const options = { trustedProvenance: 'bundled', tabOrigin: figmaOrigin };
    assert.equal(interpretRecipe(recipe, { fuid: figmaOtherUser }, options).success, false);
    assert.equal(interpretRecipe(recipe, {}, { ...options, tabOrigin: 'https://example.invalid' }).success, false);
    const mutation = { ...recipe, id: 'figma.create_file', pageRead: { namespace: 'figma', action: 'create_file' } };
    assert.equal(interpretRecipe(mutation, {}, options).success, false);
  } finally {
    if (previous === undefined) delete globalThis.FsbRecipeIndex;
    else globalThis.FsbRecipeIndex = previous;
  }
});
