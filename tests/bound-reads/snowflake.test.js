'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');
const { createBoundReadPage } = require('../helpers/bound-read-harness.js');

const server = 'https://apps-api.c1.us-west-2.aws.app.snowflake.com';
const queryId = '01c1f2a3-0000-4b5c-8d6e-0123456789ab';
// Snowsight keeps a name outside ASCII as one character per UTF-8 byte.
const username = 'FIXTURE_AD\u00c3\u0081';
const contextKey = username + '::https://ab12345.us-west-2.snowflakecomputing.com';
const otherKey = 'FIXTURE_BOB::https://zz99999.us-east-1.snowflakecomputing.com';
// Every request names the tab's account, because the cookie can name another signed-in account.
const contextHeaders = {
  Accept: 'application/json', 'X-Snowflake-Context': contextKey,
  'X-Snowflake-Context-Encoded': '1#FIXTURE_AD%C3%81%3A%3Ahttps%3A%2F%2Fab12345.us-west-2.snowflakecomputing.com'
};
const chunkUrl = index => `${server}/v1/queries/${queryId}/chunks/${index}`;

// Only a record whose user name needed decoding has decodedUsername.
const times = { expiresAt: Date.now() + 3600000, updated: Date.now() };
const selected = { ...times, username, decodedUsername: 'FIXTURE_AD\u00c1', url: 'https://ab12345.us-west-2.snowflakecomputing.com',
  snowflakeOrgName: 'ACMEORG', accountAlias: 'ANALYTICS', region: 'us-west-2', account: 'AB12345', appServerUrl: server };
const other = { ...times, username: 'FIXTURE_BOB', url: 'https://zz99999.us-east-1.snowflakecomputing.com', snowflakeOrgName: 'OTHERORG',
  accountAlias: 'BILLING', region: 'us-east-1', account: 'ZZ99999', appServerUrl: 'https://apps-api.c1.us-east-1.aws.app.snowflake.com' };

function signedIn(options = {}) {
  return createBoundReadPage({
    app: 'snowflake',
    url: 'https://app.snowflake.com/acmeorg/analytics/#/homepage',
    ...options,
    // The first record belongs to another signed-in account.
    localStorage: { loggedInAccounts: { [otherKey]: other, [contextKey]: { ...selected, ...options.account } }, ...options.localStorage },
    sessionStorage: { snowflakeContext: contextKey, currentrole: 'SYSADMIN', csrfToken: { fixture: 'fixture-csrf' }, ...options.sessionStorage },
    secrets: ['FIXTURE_AD', 'FIXTURE_BOB', 'fixture-csrf', 'apps-api']
  });
}

function answer(columns, rows, result) {
  return { queryId, status: { summary: 'SUCCESS' }, result: {
    resultColumnMetadata: columns.map(name => ({ name, base: name === 'created_on' ? 'TIMESTAMP_LTZ' : 'TEXT' })),
    firstChunkData: JSON.stringify(rows), firstChunkRowCount: rows.length, chunkFileCount: 1, chunkFileMetadatas: [{ rowCount: rows.length }], ...result
  } };
}
const errorAnswer = { queryId, status: { summary: 'ERROR', errorCode: '002043', errorMessage: 'does not exist or not authorized' }, result: null };
const runningAnswer = { queryId, status: { summary: 'RUNNING' }, result: null };
const statementOf = request => JSON.parse(request.body).sqlText;

// Column orders and the share rows follow the vendor's SHOW reference pages. The route sends timestamps as epoch
// seconds, and the web client also accepts written dates, which pass unchanged.
const databaseColumns = ['created_on', 'name', 'is_default', 'is_current', 'origin', 'owner', 'comment', 'options', 'retention_time', 'kind',
  'owner_role_type'];
const databaseRows = [['1767352145.678', 'SALES', 'N', 'Y', '', 'SYSADMIN', 'orders', '', '1', 'STANDARD', 'ROLE'],
  ['2026-02-02 03:04:05.678 -0800', 'My-App', 'N', 'N', 'ORG.APP', '', null, '', '1', 'APPLICATION', '']];
const databases = [
  { name: 'SALES', owner: 'SYSADMIN', kind: 'STANDARD', created_on: '2026-01-02T11:09:05.678Z', comment: 'orders' },
  { name: 'My-App', owner: '', kind: 'APPLICATION', created_on: '2026-02-02 03:04:05.678 -0800', comment: '' }];

const shows = [{
  slug: 'snowflake.browse_data', args: {}, sql: 'SHOW DATABASES LIMIT 10000',
  columns: databaseColumns, rows: databaseRows, expected: { databases }
}, {
  slug: 'snowflake.search_data', args: { query: 'sal' }, sql: "SHOW DATABASES LIKE '%sal%' LIMIT 10000",
  columns: databaseColumns, rows: databaseRows.slice(0, 1), expected: { databases: databases.slice(0, 1) }
}, {
  slug: 'snowflake.list_schemas', args: { database: 'SALES' }, sql: 'SHOW SCHEMAS IN DATABASE "SALES" LIMIT 10000',
  columns: ['created_on', 'name', 'is_default', 'is_current', 'database_name', 'owner', 'comment', 'options', 'retention_time'],
  rows: [['1767312000.000', 'PUBLIC', 'N', 'Y', 'SALES', 'SYSADMIN', 'default', '', '1']],
  expected: { schemas: [{ name: 'PUBLIC', database_name: 'SALES', owner: 'SYSADMIN', created_on: '2026-01-02T00:00:00.000Z', comment: 'default' }] }
}, {
  slug: 'snowflake.list_tables', args: { database: 'SALES', schema: 'PUBLIC', pattern: 'ord%' },
  sql: 'SHOW TABLES LIKE \'ord%\' IN SCHEMA "SALES"."PUBLIC" LIMIT 10000',
  columns: ['created_on', 'name', 'database_name', 'schema_name', 'kind', 'comment', 'cluster_by', 'rows', 'bytes', 'owner', 'retention_time'],
  rows: [['1767312000.000', 'ORDERS', 'SALES', 'PUBLIC', 'TABLE', '1700000000', 'LINEAR(ID)', '42', '1024', 'SYSADMIN', '1'],
    ['1767398400.000', 'ORDERS_EXT', 'SALES', 'PUBLIC', 'TABLE', '', '', null, null, 'LOADER', '1']],
  expected: { tables: [
    { name: 'ORDERS', database_name: 'SALES', schema_name: 'PUBLIC', kind: 'TABLE', owner: 'SYSADMIN', rows: '42',
      created_on: '2026-01-02T00:00:00.000Z', comment: '1700000000' },
    { name: 'ORDERS_EXT', database_name: 'SALES', schema_name: 'PUBLIC', kind: 'TABLE', owner: 'LOADER', rows: '',
      created_on: '2026-01-03T00:00:00.000Z', comment: '' }] }
}, {
  slug: 'snowflake.list_warehouses', args: {}, sql: 'SHOW WAREHOUSES',
  columns: ['name', 'state', 'type', 'size', 'min_cluster_count', 'max_cluster_count', 'started_clusters', 'running', 'queued', 'is_default',
    'is_current', 'auto_suspend', 'auto_resume', 'available', 'provisioning', 'quiescing', 'other', 'created_on', 'resumed_on', 'updated_on',
    'owner', 'comment'],
  rows: [['LOAD_WH', 'STARTED', 'STANDARD', 'X-Small', '1', '3', '2', '4', '5', 'Y', 'N', '600', 'true', '100', '0', '0', '0', '2026-01-02',
    '2026-01-03', '2026-01-04', 'SYSADMIN', 'loads']],
  expected: { warehouses: [{ name: 'LOAD_WH', state: 'STARTED', type: 'STANDARD', size: 'X-Small', auto_suspend: '600', auto_resume: 'true',
    owner: 'SYSADMIN', running: '4', queued: '5' }] }
}, {
  slug: 'snowflake.list_shared_objects', args: {}, sql: 'SHOW SHARES LIMIT 10000',
  columns: ['created_on', 'kind', 'owner_account', 'name', 'database_name', 'to', 'owner', 'comment', 'listing_global_name'],
  rows: [['1767312000.000', 'OUTBOUND', 'ORG.ACCOUNT', 'SALES_S', 'SALES_DB', 'XY12345', 'ACCOUNTADMIN', 'partners', '']],
  expected: { shares: [{ name: 'SALES_S', kind: 'OUTBOUND', databaseName: 'SALES_DB', ownerAccount: 'ORG.ACCOUNT',
    created_on: '2026-01-02T00:00:00.000Z', comment: 'partners' }] }
}];
const [browse, , schemas, tables] = shows;
const chunkRead = ['snowflake.get_query', { queryId, chunkIndex: 2 }];

for (const show of shows) {
  test(`${show.slug} runs its SHOW statement for the account and role of the tab`, async () => {
    const page = signedIn({ respond: () => ({ json: answer(show.columns, show.rows) }) });
    const { result, requests } = await page.checkGuards(show.slug, show.args);
    assert.deepEqual(result.data, { ...show.expected, truncated: false });
    assert.equal(requests.length, 1);
    const [request] = requests;
    assert.deepEqual([request.source, request.method, request.url, request.credentials, request.mode, request.redirect],
      ['page', 'POST', server + '/v1/queries', 'include', 'cors', 'manual']);
    assert.deepEqual(request.headers, { ...contextHeaders, 'Content-Type': 'application/json' });
    assert.deepEqual(JSON.parse(request.body), { sqlText: show.sql, executionContext: { role: 'SYSADMIN' }, deadlineInMs: 12000 });
  });
}

test('snowflake.get_query reads one chunk of a stored result', async () => {
  // The server joins the rows with commas and leaves the enclosing brackets out.
  const page = signedIn({ respond: () => ({ text: '["2","b"],\n["3",null]' }) });
  const { result, requests } = await page.checkGuards(...chunkRead);
  assert.deepEqual(result.data, { rows: [['2', 'b'], ['3', null]], rowCount: 2 });
  assert.deepEqual(requests.map(request => [request.method, request.url, request.body, request.credentials]),
    [['GET', chunkUrl(2), null, 'include']]);
  assert.deepEqual(requests[0].headers, contextHeaders);

  const empty = await signedIn({ respond: () => ({ text: '' }) }).invoke(...chunkRead);
  assert.deepEqual(empty.result.data, { rows: [], rowCount: 0 });
  for (const [fixture, reason] of [[{ status: 404 }, 'snowflake-result-not-found'], [{ status: 410 }, 'snowflake-result-not-found'],
    [{ json: { error: 'expired' } }, 'snowflake-response-shape'], [{ text: '[["2","b"]]' }, 'snowflake-response-shape']]) {
    const { result } = await signedIn({ respond: () => fixture }).invoke(...chunkRead);
    assert.deepEqual([result.success, result.reason], [false, reason], JSON.stringify(fixture));
  }
});

test('the read needs a signed-in account that the tab shows', async () => {
  const cases = [
    ['no account list', { localStorage: { loggedInAccounts: 'null' } }, 'RECIPE_LOGGED_OUT', 'snowflake-signed-out'],
    ['no selected account', { sessionStorage: { snowflakeContext: '' } }, 'RECIPE_LOGGED_OUT', 'snowflake-signed-out'],
    ['selected account without a record', { sessionStorage: { snowflakeContext: 'NOBODY::https://x' } }, 'RECIPE_LOGGED_OUT', 'snowflake-signed-out'],
    ['expired sign-in', { account: { expiresAt: Date.now() - 1000 } }, 'RECIPE_LOGGED_OUT', 'snowflake-signed-out'],
    ['signed out', { account: { expiresAt: 0 } }, 'RECIPE_LOGGED_OUT', 'snowflake-signed-out'],
    ['another account in the address', { url: 'https://app.snowflake.com/otherorg/billing/#/homepage' }, 'RECIPE_DOM_FALLBACK_PENDING',
      'snowflake-account-mismatch'],
    ['another account of the same organization', { url: 'https://app.snowflake.com/acmeorg/billing/#/homepage' }, 'RECIPE_DOM_FALLBACK_PENDING',
      'snowflake-account-mismatch'],
    ['another account of the same region', { url: 'https://app.snowflake.com/us-west-2/zz99999/' }, 'RECIPE_DOM_FALLBACK_PENDING',
      'snowflake-account-mismatch'],
    ['no account in the address', { url: 'https://app.snowflake.com/' }, 'RECIPE_DOM_FALLBACK_PENDING', 'snowflake-account-mismatch'],
    ['server on another domain', { account: { appServerUrl: 'https://apps-api.example.com' } }, 'RECIPE_SCHEMA_INVALID', 'unreviewed-request'],
    ['server outside the app domain', { account: { appServerUrl: 'https://apps-api.snowflake.com' } }, 'RECIPE_SCHEMA_INVALID',
      'unreviewed-request'],
    ['record without a server', { account: { appServerUrl: undefined } }, 'RECIPE_SCHEMA_INVALID', 'unreviewed-request']
  ];
  for (const [name, options, code, reason] of cases) {
    for (const [slug, args] of [[browse.slug, {}], chunkRead]) {
      const { result, requests } = await signedIn(options).invoke(slug, args);
      assert.deepEqual([result.success, result.code, result.reason], [false, code, reason], name);
      assert.deepEqual(requests, [], name);
    }
  }
});

test('the address can name the account by region and locator, and the tab can select any signed-in account', async () => {
  const respond = () => ({ json: answer(browse.columns, browse.rows) });
  const locator = await signedIn({ respond, url: 'https://app.snowflake.com/us-west-2/ab12345/#/data' }).invoke(browse.slug);
  assert.equal(locator.result.success, true);
  const second = await signedIn({ respond, url: 'https://app.snowflake.com/otherorg/billing/', sessionStorage: { snowflakeContext: otherKey } })
    .invoke(browse.slug);
  const { url, headers } = second.requests[0];
  assert.deepEqual([url, headers['X-Snowflake-Context'], headers['X-Snowflake-Context-Encoded']],
    [other.appServerUrl + '/v1/queries', otherKey, '1#FIXTURE_BOB%3A%3Ahttps%3A%2F%2Fzz99999.us-east-1.snowflakecomputing.com']);
});

test('the statement runs with the roles that the tab has active', async () => {
  for (const [sessionStorage, executionContext] of [
    [{ currentrole: 'ACCOUNTADMIN', currentsecondaryroles: 'ALL' }, { role: 'ACCOUNTADMIN', secondaryRoles: 'ALL' }],
    [{ currentrole: 'null' }, {}], [{ currentrole: '' }, {}]
  ]) {
    const { requests } = await signedIn({ sessionStorage, respond: () => ({ json: answer(browse.columns, []) }) }).invoke(browse.slug);
    assert.deepEqual(JSON.parse(requests[0].body).executionContext, executionContext);
  }
});

test('names and patterns stay inside their quotes', async () => {
  const cases = [
    ['snowflake.search_data', { query: "o'brien" }, "SHOW DATABASES LIKE '%o''brien%' LIMIT 10000"],
    ['snowflake.search_data', { query: "x\\' OR" }, "SHOW DATABASES LIKE '%x\\\\'' OR%' LIMIT 10000"],
    ['snowflake.search_data', { query: 'SALES%' }, "SHOW DATABASES LIKE 'SALES%' LIMIT 10000"],
    [schemas.slug, { database: 'My-"DB' }, 'SHOW SCHEMAS IN DATABASE "My-""DB" LIMIT 10000'],
    [tables.slug, { database: 'A.B', schema: 'C D' }, 'SHOW TABLES IN SCHEMA "A.B"."C D" LIMIT 10000'],
    [tables.slug, { database: 'A', schema: 'B', pattern: "'; DROP" }, 'SHOW TABLES LIKE \'\'\'; DROP\' IN SCHEMA "A"."B" LIMIT 10000']
  ];
  for (const [slug, args, sql] of cases) {
    const { requests } = await signedIn({ respond: () => ({ json: errorAnswer }) }).invoke(slug, args);
    assert.deepEqual(requests.map(statementOf), [sql]);
  }
});

test('a refused name is tried once more in the form that Snowflake stores', async () => {
  for (const refusal of [{ json: errorAnswer }, { status: 422, json: errorAnswer }]) {
    const respond = request => statementOf(request).includes('"SALES"."PUBLIC"') ? { json: answer(tables.columns, tables.rows) } : refusal;
    const found = await signedIn({ respond }).invoke(tables.slug, { database: 'sales', schema: 'Public' });
    assert.deepEqual(found.requests.map(statementOf),
      ['SHOW TABLES IN SCHEMA "sales"."Public" LIMIT 10000', 'SHOW TABLES IN SCHEMA "SALES"."PUBLIC" LIMIT 10000']);
    assert.equal(found.result.data.tables[0].name, 'ORDERS');

    const spaced = await signedIn({ respond: () => refusal }).invoke(tables.slug, { database: ' SALES ', schema: 'My-Schema ' });
    assert.deepEqual(spaced.requests.map(statementOf),
      ['SHOW TABLES IN SCHEMA " SALES "."My-Schema " LIMIT 10000', 'SHOW TABLES IN SCHEMA "SALES"."My-Schema" LIMIT 10000']);

    const missing = await signedIn({ respond: () => refusal }).invoke(schemas.slug, { database: 'nowhere' });
    assert.equal(missing.requests.length, 2);
    assert.deepEqual([missing.result.success, missing.result.reason], [false, 'snowflake-object-not-found-or-denied']);

    const denied = await signedIn({ respond: () => refusal }).invoke(browse.slug);
    assert.deepEqual([denied.requests.length, denied.result.reason], [1, 'snowflake-statement-refused']);
  }
  const failed = await signedIn({ respond: () => ({ status: 503 }) }).invoke(schemas.slug, { database: 'sales' });
  assert.equal(failed.requests.length, 1);
});

test('a list includes every chunk of the result', async () => {
  const names = rows => rows.map(name => ['2026-01-02', name, 'N', 'N', '', '', '', '', '1', 'STANDARD', 'ROLE']);
  const chunks = [names(['A', 'B']), names(['C', 'D']), names(['E'])];
  const text = rows => JSON.stringify(rows).slice(1, -1);
  const respond = first => request => request.method === 'POST'
    ? { json: answer(browse.columns, first, { chunkFileCount: 3, chunkFileMetadatas: chunks.map(rows => ({ rowCount: rows.length })) }) }
    : { text: text(chunks[Number(request.url.split('/').pop())]) };
  for (const [first, reread] of [[chunks[0], [1, 2]], [chunks[0].slice(0, 1), [0, 1, 2]], [[], [0, 1, 2]]]) {
    const { result, requests } = await signedIn({ respond: respond(first) }).invoke(browse.slug);
    assert.deepEqual(result.data.databases.map(row => row.name), ['A', 'B', 'C', 'D', 'E']);
    assert.deepEqual(requests.slice(1).map(request => [request.method, request.url]), reread.map(index => ['GET', chunkUrl(index)]));
  }
  for (const [fixture, reason] of [[{ status: 410 }, 'snowflake-result-not-found'], [{ text: text(chunks[0]) }, 'snowflake-response-shape']]) {
    const broken = request => request.url === chunkUrl(2) ? fixture : respond(chunks[0])(request);
    const { result } = await signedIn({ respond: broken }).invoke(browse.slug);
    assert.deepEqual([result.success, result.reason], [false, reason]);
  }
  // 10,000 rows with comments are larger than the 4 MB that a page read accepts by default.
  const full = Array.from({ length: 10000 }, (_, index) => ['1767312000.000', 'DB' + index, 'N', 'N', '', '', 'c'.repeat(500), '', '1', '', '']);
  const { data } = (await signedIn({ respond: () => ({ json: answer(browse.columns, full) }) }).invoke(browse.slug)).result;
  assert.deepEqual([data.databases.length, data.truncated], [10000, true]);
});

test('a statement that is still running is polled for a bounded time', async () => {
  // Polling pauses end at once. The request timeouts keep their length.
  const isolatedGlobals = { setTimeout: (callback, delay) => delay < 1000 ? setImmediate(callback) : setTimeout(callback, delay) };
  const poll = `${server}/v1/queries/${queryId}?includeFirstChunkData=true`;
  let answers;
  const respond = () => ({ json: answers.length > 1 ? answers.shift() : answers[0] });
  const page = signedIn({ isolatedGlobals, respond });
  const read = async list => {
    answers = [...list];
    return page.run(browse.slug, {}, { tier: 'T1b' });
  };
  const done = await read([runningAnswer, runningAnswer, answer(browse.columns, browse.rows)]);
  const polled = ['GET', poll, 'include', contextHeaders];
  assert.deepEqual(done.requests.slice(1).map(request => [request.method, request.url, request.credentials, request.headers]), [polled, polled]);
  assert.deepEqual(done.result.data.databases, databases);

  const stuck = await read([runningAnswer]);
  assert.deepEqual([stuck.requests.length, stuck.result.code, stuck.result.reason], [21, 'RECIPE_TIMEOUT', 'snowflake-query-still-running']);
  const swapped = await read([runningAnswer, { ...answer(browse.columns, browse.rows), queryId: queryId.replace('01', '02') }]);
  assert.deepEqual([swapped.result.success, swapped.result.reason], [false, 'snowflake-query-mismatch']);
  assert.equal((await read([runningAnswer, errorAnswer])).result.reason, 'snowflake-statement-refused');
});

test('an answer that does not hold the listed columns is refused', async () => {
  const good = answer(browse.columns, browse.rows);
  const cases = [
    answer(browse.columns.map(name => name === 'owner' ? 'owner_name' : name), browse.rows),
    answer(browse.columns, browse.rows.map(row => row.slice(0, -1))),
    { ...good, queryId: '../sessions' }, { ...good, status: { summary: 'UNKNOWN' } }, { ...good, result: null }, null, []
  ];
  for (const json of cases) {
    const { result } = await signedIn({ respond: () => ({ text: JSON.stringify(json) }) }).invoke(browse.slug);
    assert.deepEqual([result.success, result.reason], [false, 'snowflake-response-shape'], JSON.stringify(json).slice(0, 120));
  }
  // Snowflake can add columns, so the order does not matter.
  const reversed = answer([...browse.columns].reverse(), browse.rows.map(row => [...row].reverse()));
  assert.deepEqual((await signedIn({ respond: () => ({ json: reversed }) }).invoke(browse.slug)).result.data.databases, databases);
});

test('a lost query session does not retire the read', async () => {
  const { result } = await signedIn({ respond: () => ({ status: 410 }) }).invoke(browse.slug);
  assert.deepEqual([result.success, result.code, result.reason], [false, 'RECIPE_DOM_FALLBACK_PENDING', 'snowflake-query-session-lost']);
});

test('invalid arguments send nothing', async () => {
  for (const [slug, args] of [
    [schemas.slug, {}], [schemas.slug, { database: ' ' }], [tables.slug, { database: 'SALES' }], [tables.slug, { database: 'SALES', schema: ' ' }],
    ['snowflake.search_data', { query: ' ' }], ['snowflake.get_query', { queryId: 'latest', chunkIndex: 0 }],
    ['snowflake.get_query', { queryId: queryId + '/chunks/0?', chunkIndex: 0 }], ['snowflake.get_query', { queryId, chunkIndex: -1 }],
    ['snowflake.get_query', { queryId, chunkIndex: 1.5 }]
  ]) {
    // The two tiers describe an invalid argument in different words.
    for (const tier of ['T1b', 'T1a']) {
      const { result, requests } = await signedIn().run(slug, args, { tier });
      assert.deepEqual([result.success, result.code], [false, 'RECIPE_SCHEMA_INVALID'], tier + slug + JSON.stringify(args));
      assert.deepEqual(requests, []);
    }
  }
});
