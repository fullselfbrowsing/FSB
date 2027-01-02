'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');
const { createBoundReadPage } = require('../helpers/bound-read-harness.js');

const graph = 'https://graph.microsoft.com';
const api = graph + '/v1.0';
const shell = 'https://excel.cloud.microsoft/open/onedrive/';
const start = 'https://excel.cloud.microsoft/en-us/';
// The app ID in the script that Excel serves. It covers work and personal accounts.
const app = '2821b473-fe24-4c86-ba16-62834d6e80c3';
const spaCode = 'fixture-spa-code';

const account = (letter, tenant, oid = letter.repeat(8) + '-1111-4111-8111-' + letter.repeat(12)) => ({
  oid, tenant, home: oid + '.' + tenant, name: letter + '@fixture.example', token: 'fixture-token-' + letter
});
const ada = account('a', '7d0c1c3e-2222-4222-8222-222222222222');
const ben = account('b', ada.tenant);
// A personal account has a fixed tenant, and its object ID ends in the ID that Graph returns.
const cleo = account('c', '9188040d-6c67-4c5b-b112-36a304b66dad', '00000000-0000-0000-1a2b-3c4d5e6f7a8b');

// The plain cache of msal-browser for one app.
function cache(users = [ada], { active, scope = 'User.Read Files.ReadWrite', seconds = 3600 } = {}) {
  const now = Math.floor(Date.now() / 1000);
  const store = {
    'msal.account.keys': users.map(owner => 'account-' + owner.oid),
    ['msal.token.keys.' + app]: { idToken: users.map(owner => 'id-' + owner.oid), accessToken: users.map(owner => 'access-' + owner.oid), refreshToken: [] }
  };
  for (const owner of users) {
    const owned = { homeAccountId: owner.home, environment: 'login.windows.net', realm: owner.tenant };
    const claims = Buffer.from(JSON.stringify({ oid: owner.oid, preferred_username: owner.name })).toString('base64url');
    store['account-' + owner.oid] = { ...owned, localAccountId: owner.oid, username: owner.name };
    store['id-' + owner.oid] = { ...owned, credentialType: 'IdToken', clientId: app, secret: 'e30.' + claims + '.fixture' };
    store['access-' + owner.oid] = { ...owned, credentialType: 'AccessToken', tokenType: 'Bearer', clientId: app, secret: owner.token,
      target: scope.split(' ').map(name => graph + '/' + name).join(' '), cachedAt: String(now - 60), expiresOn: String(now + seconds) };
  }
  if (active) store[`msal.${app}.active-account-filters`] = { homeAccountId: active.home, localAccountId: active.oid, tenantId: active.tenant };
  return store;
}

// Excel serves this element in every page and can fill it on the start page. The page of an open workbook is one
// static file for everyone, so the element is always empty there.
const bootstrap = state => `<script id="ahp-auth-bootstrap" type="application/json" data-version="1">${state ? JSON.stringify(state) : ''}</script>`;
const shownFor = owner => bootstrap({ version: 1, experience: 'authenticated',
  account: { homeAccountId: owner.home, loginHint: owner.name }, spaCode, spaCodeClientId: app });
// Excel can name the account in this second element instead. It ignores the case of these IDs.
const startupFor = (owner, tenant = owner.tenant) => bootstrap() + `<script id="ahp-startup-context" type="application/json" data-version="1">${JSON.stringify({
  version: 1, issuedAtMs: Date.now(), homeAccountId: owner.home.toUpperCase(), userId: owner.oid, tenantId: tenant.toUpperCase(),
  browserSessionId: ben.tenant, sessionId: ben.tenant, tenantCloud: null, locale: 'en-us' })}</script>`;

const driveId = 'b!fixture-Drive_01';
const itemId = '01FIXTUREITEM';
const address = `${shell}?docId=${itemId}&driveId=${encodeURIComponent(driveId)}`;
const file = `${api}/drives/${encodeURIComponent(driveId)}/items/${itemId}`;
const book = file + '/workbook';

const openPage = (respond, { url = address, html = bootstrap(), localStorage = cache(), isolatedGlobals } = {}) => createBoundReadPage({
  app: 'excel', url, html, localStorage, isolatedGlobals, secrets: [ada.token, ben.token, cleo.token, spaCode],
  respond: typeof respond === 'function' ? respond : () => ({ json: respond })
});
const urls = requests => requests.map(request => request.url);
const refused = async (page, slug, args, reason, requests = 0, code = 'RECIPE_DOM_FALLBACK_PENDING') => {
  const outcome = await page.invoke(slug, args);
  assert.equal(outcome.result.success, false, reason);
  assert.deepEqual([outcome.result.reason, outcome.result.code, outcome.requests.length], [reason, code, requests]);
  assert.equal(outcome.result.data, undefined);
  return outcome;
};

const range = { address: 'Budget!A1:B2', rowCount: 2, columnCount: 2, cellCount: 4, values: [['Rent', 1200], ['Food', 300]],
  formulas: [['Rent', '=600*2'], ['Food', 300]], text: [['Rent', '$1,200'], ['Food', '$300']], numberFormat: [['General', '$#,##0'], ['General', '$#,##0']] };
const rangeOut = { range: { address: range.address, row_count: 2, column_count: 2, values: range.values, formulas: range.formulas,
  text: range.text, number_format: range.numberFormat } };
const table = { id: '{6F1B}', name: 'Costs', showHeaders: false, showTotals: true, style: 'TableStyleMedium2' };
const tableOut = { id: '{6F1B}', name: 'Costs', show_headers: false, show_totals: true, style: 'TableStyleMedium2' };
const budget = "/worksheets('Budget')";

// Slug, arguments, URL, response body, result.
const reads = [
  ['excel.get_current_user', {}, api + '/me?$select=displayName,mail,userPrincipalName,id',
    { id: ada.oid, displayName: 'Ada Fixture', mail: 'ada.fixture@mail.example', userPrincipalName: ada.name },
    { user: { id: ada.oid, display_name: 'Ada Fixture', email: 'ada.fixture@mail.example' } }],
  ['excel.get_workbook_info', {}, file + '?$select=id,name', { id: itemId, name: 'Plan.xlsx' },
    { workbook: { drive_id: driveId, item_id: itemId, name: 'Plan.xlsx' } }],
  ['excel.list_worksheets', {}, book + '/worksheets',
    { value: [{ id: '{0001}', name: 'Budget', position: 0, visibility: 'Visible' }, { id: '{0002}', name: 'Notes', position: 1, visibility: 'Hidden' }] },
    { worksheets: [{ id: '{0001}', name: 'Budget', position: 0, visibility: 'Visible' }, { id: '{0002}', name: 'Notes', position: 1, visibility: 'Hidden' }] }],
  ['excel.get_range', { worksheet: 'Budget', address: 'A1:B2' }, `${book}${budget}/range(address='A1%3AB2')`, range, rangeOut],
  ['excel.get_used_range', { worksheet: 'Budget' }, `${book}${budget}/usedRange`, range, rangeOut],
  ['excel.list_tables', {}, book + '/tables', { value: [table] }, { tables: [tableOut] }],
  ['excel.list_tables', { worksheet: 'Budget' }, `${book}${budget}/tables`, { value: [table] }, { tables: [tableOut] }],
  ['excel.get_table_columns', { table: 'Costs' }, book + "/tables('Costs')/columns?$select=id,name,index&$top=100&$skip=0",
    { value: [{ id: '4', name: 'Item', index: 0 }, { id: '9', name: 'Amount', index: 1 }] },
    { columns: [{ id: '4', name: 'Item', index: 0 }, { id: '9', name: 'Amount', index: 1 }] }],
  ['excel.get_table_rows', { table: 'Costs' }, book + "/tables('Costs')/rows?$top=100&$skip=0",
    { value: [{ index: 0, values: [['Rent', 1200]] }, { index: 1, values: [['Food', 300]] }] },
    { rows: [{ index: 0, values: [['Rent', 1200]] }, { index: 1, values: [['Food', 300]] }] }],
  ['excel.list_charts', { worksheet: 'Budget' }, `${book}${budget}/charts`,
    { value: [{ id: '{00C1}', name: 'Chart 1', height: 216, width: 360, top: 15, left: 48.5 }] },
    { charts: [{ id: '{00C1}', name: 'Chart 1', height: 216, width: 360, top: 15, left: 48.5 }] }],
  ['excel.list_named_items', {}, book + '/names',
    { value: [{ name: 'Rate', type: 'Double', value: 0, visible: true }, { name: 'Total', type: 'Range', value: 'Budget!$B$3', visible: false }] },
    { named_items: [{ name: 'Rate', type: 'Double', value: '0', visible: true }, { name: 'Total', type: 'Range', value: 'Budget!$B$3', visible: false }] }]
];
const workbookReads = reads.slice(2);
const lists = workbookReads.filter(([, , , body]) => body.value);

const workbookRoutes = (...paths) => ['/shares/*/driveItem', ...paths.map(path => '/drives/*/items/*' + path)];
const declared = {
  'excel.get_current_user': ['/me'],
  'excel.get_workbook_info': workbookRoutes(''),
  'excel.list_worksheets': workbookRoutes('/workbook/worksheets'),
  'excel.get_range': workbookRoutes("/workbook/worksheets('*')/range(address='*')", "/workbook/worksheets('*')/range(address='*')/usedRange"),
  'excel.get_used_range': workbookRoutes("/workbook/worksheets('*')/usedRange"),
  'excel.list_tables': workbookRoutes("/workbook/worksheets('*')/tables", '/workbook/tables'),
  'excel.get_table_columns': workbookRoutes("/workbook/tables('*')/columns"),
  'excel.get_table_rows': workbookRoutes("/workbook/tables('*')/rows"),
  'excel.list_charts': workbookRoutes("/workbook/worksheets('*')/charts"),
  'excel.list_named_items': workbookRoutes('/workbook/names')
};

test('each read declares only the routes it uses', () => {
  const bound = Object.entries(openPage({}).handlers).filter(([, handler]) => handler.boundRead);
  assert.deepEqual(Object.fromEntries(bound.map(([slug, handler]) => [slug, handler.boundRead.requests])),
    Object.fromEntries(Object.entries(declared).map(([slug, paths]) => [slug, paths.map(path => ({ method: 'GET', origin: graph, path: '/v1.0' + path }))])));
});

for (const [slug, args, url, body, expected] of reads) {
  test(`${slug} ${JSON.stringify(args)} sends one Graph request as the account of the page`, async () => {
    const page = openPage({ '@odata.context': 'context', ...body });
    const { result, requests } = await page.checkGuards(slug, args);
    assert.deepEqual(result.data, expected);
    assert.deepEqual(requests, [{ source: 'page', url, method: 'GET', body: null, credentials: 'omit', mode: 'cors', redirect: 'manual',
      headers: { Accept: 'application/json', Authorization: 'Bearer ' + ada.token } }]);
    await refused(openPage({ error: { code: 'ItemNotFound', message: 'x' } }), slug, args, 'excel-graph-response-shape', 1);
    for (const status of [404, 410]) {
      await refused(openPage(() => ({ status })), slug, args, 'excel-resource-not-found', 1, 'RECIPE_HTTP_NOT_FOUND');
    }
  });
}

test('the page of a workbook reads as the active account', async () => {
  for (const [slug, args, , body, expected] of reads) {
    for (const owner of [ada, ben]) {
      const own = value => JSON.parse(JSON.stringify(value).replaceAll(ada.oid, owner.oid));
      const { result, requests } = await openPage(own(body), { localStorage: cache([ben, ada], { active: owner }) }).invoke(slug, args);
      assert.deepEqual(result.data, own(expected));
      assert.equal(requests[0].headers.Authorization, 'Bearer ' + owner.token);
    }
    await refused(openPage(body, { localStorage: cache([ben, ada]) }), slug, args, 'microsoft-account-ambiguous');
    await refused(openPage(body, { localStorage: {} }), slug, args, 'microsoft-signed-out', 0, 'RECIPE_LOGGED_OUT');
    await refused(openPage(body, { localStorage: cache([ada], { seconds: 30 }) }), slug, args, 'microsoft-token-expired');
  }
});

test('the account on the start page must be the active account', async () => {
  const [slug, args, , body, expected] = reads[0];
  const open = (html, active = ada) => openPage(body, { url: start, html, localStorage: cache([ben, ada], { active }) });
  for (const html of [shownFor(ada), startupFor(ada), bootstrap(), '<main></main>']) {
    const { result, requests } = await open(html).invoke(slug, args);
    assert.deepEqual(result.data, expected);
    assert.equal(requests[0].headers.Authorization, 'Bearer ' + ada.token);
  }
  // Another tab made the other account active after this page loaded.
  for (const html of [shownFor(ada), startupFor(ada)]) await refused(open(html, ben), slug, args, 'excel-account-mismatch');
  // As a guest in another tenant, the same person is another user.
  await refused(open(startupFor(ada, cleo.tenant)), slug, args, 'excel-account-mismatch');
});

test('a signedOut page counts only where Excel obeys it', async () => {
  const [slug, args, , body, expected] = reads[0];
  // The page changes its address after it loads. Chrome keeps the loaded one in the navigation entry.
  const open = (loaded, options) => openPage(body, { url: start, html: bootstrap({ version: 1, experience: 'signedOut' }), ...options,
    isolatedGlobals: { performance: { getEntriesByType: type => type === 'navigation' ? [{ name: new URL(loaded, start).href }] : [] } } });
  for (const loaded of ['/', '/en-us', '/en-us/#main', '/sr-latn-rs/?wdOrigin=fixture']) {
    await refused(open(loaded, { url: new URL('/en-us/browse?prompt=none', start).href }), slug, args, 'excel-signed-out', 0, 'RECIPE_LOGGED_OUT');
  }
  for (const loaded of [address, '/browse', '/en-us/browse', '/en-us/?login_hint=ada%40fixture.example', '/?adpLoginHint=opaque', '/en-us/?prompt=none',
    '/en-us/?state=fixture', '/en-us/#code=fixture&state=fixture']) {
    assert.deepEqual((await open(loaded).invoke(slug, args)).result.data, expected, loaded);
    await refused(open(loaded, { localStorage: {} }), slug, args, 'microsoft-signed-out', 0, 'RECIPE_LOGGED_OUT');
  }
});

test('each route needs a token with a permission that Graph documents for it', async () => {
  const accepts = async (scope, [slug, args, , body]) => {
    const { result } = await openPage(body, { localStorage: cache([ada], { scope }) }).invoke(slug, args);
    assert.ok(result.success || result.reason === 'microsoft-token-missing', JSON.stringify(result));
    return result.success;
  };
  const [user, info] = reads;
  for (const [scope, forUser, forInfo, forCells, forAllTables = forCells] of [
    ['User.Read', true, false, false], ['User.ReadWrite', true, false, false], ['User.Read.All', true, false, false],
    ['User.ReadWrite.All', true, false, false], ['Files.Read', false, true, false, true], ['Files.Read.All', false, true, false],
    ['Sites.Read.All', false, true, false], ['Files.ReadWrite', false, true, true], ['Files.ReadWrite.All', false, true, false],
    ['Sites.ReadWrite.All', false, true, false], ['Mail.Read', false, false, false]
  ]) {
    assert.deepEqual([await accepts(scope, user), await accepts(scope, info)], [forUser, forInfo], scope);
    for (const read of workbookReads) {
      const isAllTables = read[0] === 'excel.list_tables' && !read[1].worksheet;
      assert.equal(await accepts(scope, read), isAllTables ? forAllTables : forCells, scope + ' ' + read[0]);
    }
  }
});

test('the current user must be the account of the token', async () => {
  const [slug, args] = reads[0];
  for (const id of [ben.oid, '', undefined]) await refused(openPage({ id, displayName: 'Ben' }), slug, args, 'excel-account-mismatch', 1);
  // This read needs no open workbook.
  const personal = openPage({ id: '1a2b3c4d5e6f7a8b', displayName: 'Cleo', mail: null, userPrincipalName: cleo.name }, { url: start,
    html: shownFor(cleo), localStorage: cache([cleo]) });
  const { result } = await personal.invoke(slug, args);
  assert.deepEqual(result.data, { user: { id: '1a2b3c4d5e6f7a8b', display_name: 'Cleo', email: cleo.name } });
});

test('the other reads need the workbook in the address', async () => {
  for (const [slug, args, , body] of reads.slice(1)) {
    for (const url of [start, `${shell}?docId=${itemId}`, `${shell}?driveId=drive`]) {
      await refused(openPage(body, { url }), slug, args, 'excel-workbook-not-open');
    }
  }
});

test('workbook information must describe the requested file', async () => {
  const [slug] = reads[1];
  await refused(openPage({ id: '01OTHERITEM', name: 'Other.xlsx' }), slug, {}, 'excel-workbook-mismatch', 1);
  await refused(openPage({ name: 'Other.xlsx' }), slug, {}, 'excel-workbook-mismatch', 1);
  await refused(openPage({ id: itemId }), slug, {}, 'excel-graph-response-shape', 1);
  // OneDrive can return its IDs in another case.
  const { result } = await openPage({ id: itemId.toLowerCase(), name: 'Plan.xlsx' }).invoke(slug, {});
  assert.deepEqual(result.data.workbook, { drive_id: driveId, item_id: itemId, name: 'Plan.xlsx' });
  // The IDs come from the address, so they cannot add parts to the path.
  const odd = await openPage({ id: 'a/b?', name: 'Plan.xlsx' }, { url: `${shell}?docId=a%2Fb%3F&driveId=c%2Fd%23` }).invoke(slug, {});
  assert.deepEqual(urls(odd.requests), [api + '/drives/c%2Fd%23/items/a%2Fb%3F?$select=id,name']);
});

test('arguments are encoded, and blank ones are refused before any request', async () => {
  const name = "Q1/Q2 d'\u00e9t\u00e9 #1?";
  const encoded = "Q1%2FQ2%20d''%C3%A9t%C3%A9%20%231%3F";
  for (const [slug, args, url, body, expected] of reads.filter(read => Object.keys(read[1]).length)) {
    const key = args.worksheet ? 'worksheet' : 'table';
    const { result, requests } = await openPage(body).invoke(slug, { ...args, [key]: name });
    assert.deepEqual(result.data, expected);
    assert.deepEqual(urls(requests), [url.replace(`'${args[key]}'`, `'${encoded}'`)]);
    if (slug === 'excel.list_tables') continue;
    for (const field of Object.keys(args)) {
      for (const value of ['', '  ']) {
        await refused(openPage(body), slug, { ...args, [field]: value }, 'invalid-excel-arguments', 0, 'RECIPE_SCHEMA_INVALID');
      }
      const { [field]: _dropped, ...rest } = args;
      for (const tier of ['T1a', 'T1b']) assert.equal((await openPage(body).run(slug, rest, { tier })).result.code, 'RECIPE_SCHEMA_INVALID');
    }
  }
  // A blank worksheet filter lists the tables of the whole workbook.
  assert.deepEqual(urls((await openPage({ value: [] }).run('excel.list_tables', { worksheet: '' })).requests), [book + '/tables']);
});

test('malformed cells and entries are refused', async () => {
  for (const [slug, args, , body] of workbookReads) {
    const broken = body.value
      ? [{}, { value: null }, { value: [null] }, { value: [...body.value, {}] }]
      : [{ ...body, address: undefined }, { ...body, rowCount: 3 }, ...['values', 'formulas', 'text', 'numberFormat'].flatMap(key =>
        [{ ...body, [key]: undefined }, { ...body, [key]: body[key].slice(1) }])];
    for (const json of broken) await refused(openPage(json), slug, args, 'excel-graph-response-shape', 1);
    for (const text of ['[]', 'null', '"text"']) await refused(openPage(() => ({ text })), slug, args, 'excel-graph-response-shape', 1);
  }
  await refused(openPage({ value: [{ index: 0 }] }), 'excel.get_table_rows', { table: 'Costs' }, 'excel-graph-response-shape', 1);
});

test('an address of whole columns returns its used part', async () => {
  const whole = { address: 'Budget!A:B', rowCount: 1048576, columnCount: 2, values: null, formulas: null, text: null, numberFormat: null };
  const url = `${book}${budget}/range(address='A%3AB')`;
  const args = { worksheet: 'Budget', address: 'A:B' };
  const { result, requests } = await openPage(request => ({ json: request.url === url ? whole : range })).invoke('excel.get_range', args);
  assert.deepEqual(urls(requests), [url, url + '/usedRange']);
  assert.deepEqual(result.data, rangeOut);
  await refused(openPage(whole), 'excel.get_range', args, 'excel-graph-response-shape', 2);
  // Excel has no used part to return when all cells are empty.
  const later = status => openPage(request => request.url === url ? { json: whole } : { status });
  const empty = await later(404).invoke('excel.get_range', args);
  assert.deepEqual(empty.result.data, { range: { address: 'Budget!A:B', row_count: 0, column_count: 0, values: [], formulas: [], text: [], number_format: [] } });
  assert.equal((await later(403).invoke('excel.get_range', args)).result.success, false);
});

test('rows and columns continue until a short batch', async () => {
  const cases = [
    ['excel.get_table_rows', 'rows', "/tables('Costs')/rows?", index => ({ index, values: [[index]] })],
    ['excel.get_table_columns', 'columns', "/tables('Costs')/columns?$select=id,name,index&", index => ({ id: String(index), name: 'C' + index, index })]
  ];
  for (const [slug, key, path, entry] of cases) {
    const batch = (from, count) => Array.from({ length: Math.max(0, count) }, (_value, offset) => entry(from + offset));
    const serve = total => request => {
      const query = new URL(request.url).searchParams;
      const skip = Number(query.get('$skip'));
      return { json: { value: batch(skip, Math.min(Number(query.get('$top')) || total, total - skip)) } };
    };
    const read = respond => openPage(respond).invoke(slug, { table: 'Costs' });
    const at = skip => `${book}${path}$top=100&$skip=${skip}`;
    for (const [total, skips] of [[0, [0]], [99, [0]], [100, [0, 100]], [250, [0, 100, 200]]]) {
      const { result, requests } = await read(serve(total));
      assert.deepEqual(urls(requests), skips.map(at));
      assert.deepEqual(result.data, { [key]: batch(0, total) });
    }
    // Graph marks a cut-off list with a link, whatever the size of the batch.
    const linked = await read(request => ({ json: request.url === at(0)
      ? { value: batch(0, 5), '@odata.nextLink': at(5) } : { value: batch(5, 2) } }));
    assert.deepEqual([urls(linked.requests), linked.result.data], [[at(0), at(5)], { [key]: batch(0, 7) }]);
    const long = await read(serve(30000));
    assert.equal(long.requests.length, 21);
    assert.deepEqual(long.result.data, { [key]: batch(0, 2100), truncated: true });
    for (const later of [{ json: {} }, { json: { value: [{}] } }, { status: 404 }]) {
      const page = openPage(request => request.url === at(0) ? { json: { value: batch(0, 100) } } : later);
      await refused(page, slug, { table: 'Costs' }, ...(later.status
        ? ['excel-resource-not-found', 2, 'RECIPE_HTTP_NOT_FOUND'] : ['excel-graph-response-shape', 2]));
    }
  }
});

test('a table with wide rows returns the part that fits into a result', async () => {
  // A result can have 4 MB, and each of these letters takes two bytes.
  const rows = (from, letters) => Array.from({ length: 100 }, (_value, offset) => ({ index: from + offset, values: [['\u00e9'.repeat(letters)]] }));
  const read = lettersAt => openPage(request => {
    const skip = Number(new URL(request.url).searchParams.get('$skip'));
    return { json: { value: rows(skip, lettersAt(skip)) } };
  }).invoke('excel.get_table_rows', { table: 'Costs' });
  const many = await read(() => 2500);
  assert.equal(many.requests.length, 9);
  assert.deepEqual(many.result.data, { rows: Array.from({ length: 8 }, (_value, batch) => rows(batch * 100, 2500)).flat(), truncated: true });
  // One batch can be too large on its own.
  const jump = await read(skip => skip ? 25000 : 1);
  assert.deepEqual([jump.requests.length, jump.result.data], [2, { rows: rows(0, 1), truncated: true }]);
});

test('a slow read answers before the MCP server stops waiting', async () => {
  const waits = 30000; // CAPABILITY_INVOKE_TIMEOUT_MS in mcp/src/tools/capabilities.ts
  // Every response takes "each" milliseconds on the clock of the page.
  const slow = async (slug, args, each, respond, options) => {
    let now = Date.now();
    const begin = now;
    let timer;
    const page = openPage(request => {
      now += Math.min(each, timer.limit);
      if (each > timer.limit) {
        timer.stop();
        throw new TypeError('aborted');
      }
      return respond(request);
    }, { ...options, isolatedGlobals: { Date: { now: () => now }, setTimeout: (stop, limit) => { timer = { stop, limit }; } } });
    const outcome = await page.run(slug, args);
    assert.ok(now - begin < waits, `${slug} took ${now - begin} ms`);
    return outcome;
  };
  const batch = request => ({ json: { value: Array.from({ length: 100 }, (_value, offset) => {
    const index = Number(new URL(request.url).searchParams.get('$skip')) + offset;
    return { index, id: String(index), name: 'C' + index, values: [[index]] };
  }) } });
  for (const [slug, key] of [['excel.get_table_rows', 'rows'], ['excel.get_table_columns', 'columns']]) {
    const { result, requests } = await slow(slug, { table: 'Costs' }, 2300, batch);
    assert.deepEqual([result.data[key].length, result.data.truncated, requests.length], [1000, true, 11]);
    assert.deepEqual(result.data[key].map(entry => entry.index), Array.from({ length: 1000 }, (_value, index) => index));
  }
  for (const [slug, args, , body, expected] of reads) {
    assert.deepEqual((await slow(slug, args, 20000, () => ({ json: body }))).result.data, expected);
    const hung = await slow(slug, args, Infinity, () => ({ json: body }));
    assert.deepEqual([hung.result.code, hung.result.data, hung.requests.length], ['RECIPE_TIMEOUT', undefined, 1]);
  }
  const shared = { id: 'item-2', name: 'Plan.xlsx', parentReference: { driveId: 'drive-2' }, value: [] };
  const site = await slow('excel.list_worksheets', {}, 20000, () => ({ json: shared }), { url: 'https://fixture-team.sharepoint.com/:x:/r/Plan.xlsx' });
  assert.deepEqual([site.result.code, site.requests.length], ['RECIPE_TIMEOUT', 2]);
});

test('a list that Graph cut off says so', async () => {
  for (const [slug, args, , body, expected] of lists.filter(([slug]) => !slug.startsWith('excel.get_table'))) {
    const { result, requests } = await openPage({ ...body, '@odata.nextLink': api + '/next' }).invoke(slug, args);
    assert.deepEqual(result.data, { ...expected, truncated: true });
    assert.equal(requests.length, 1);
  }
});

test('a personal account gets a clear refusal where Graph does not support it', async () => {
  const personal = respond => openPage(respond, { localStorage: cache([cleo]) });
  const workOnly = (slug, args) => slug === 'excel.get_used_range' || (slug === 'excel.list_tables' && !args.worksheet);
  for (const [slug, args, , body, expected] of workbookReads) {
    const isWorkOnly = workOnly(slug, args);
    // Graph answers 401 for a workbook in a personal OneDrive, which does not mean that the user is signed out.
    await refused(personal(() => ({ status: 401 })), slug, args, 'excel-personal-workbook-unsupported', isWorkOnly ? 0 : 1);
    if (!isWorkOnly) assert.deepEqual((await personal(body).invoke(slug, args)).result.data, expected);
    const work = await openPage(() => ({ status: 401 })).invoke(slug, args);
    assert.equal(work.result.code, 'RECIPE_LOGGED_OUT');
  }
  const info = await personal(() => ({ status: 401 })).invoke('excel.get_workbook_info', {});
  assert.equal(info.result.code, 'RECIPE_LOGGED_OUT');
});

test('SharePoint names the workbook by its sharing address', async () => {
  const url = 'https://fixture-team.sharepoint.com/:x:/r/sites/plan/Shared%20Documents/Plan.xlsx?d=w1&csf=1&web=1&e=\u00fc~~~???';
  // This address needs every character that base64 and base64url spell differently.
  assert.match(Buffer.from(new URL(url).href).toString('base64'), /\+.*\/.*=$/);
  const share = `${api}/shares/u!${Buffer.from(new URL(url).href).toString('base64url')}/driveItem?$select=id,name,parentReference`;
  const shared = { id: 'item-2', name: 'Plan.xlsx', parentReference: { driveId: 'drive-2' } };
  const localStorage = cache([ben, ada], { active: ada });
  const site = (respond, more) => openPage(respond, { url, html: '<main></main>', localStorage, ...more });

  const info = await site(shared).checkGuards('excel.get_workbook_info');
  assert.deepEqual(urls(info.requests), [share]);
  assert.deepEqual(info.result.data, { workbook: { drive_id: 'drive-2', item_id: 'item-2', name: 'Plan.xlsx' } });

  for (const [slug, args, target, body, expected] of workbookReads) {
    const page = site(request => ({ json: request.url === share ? shared : body }));
    const { result, requests } = await page.checkGuards(slug, args);
    assert.deepEqual(urls(requests), [share, target.replace(file, api + '/drives/drive-2/items/item-2')]);
    assert.ok(requests.every(request => request.headers.Authorization === 'Bearer ' + ada.token && request.credentials === 'omit'));
    assert.deepEqual(result.data, expected);
    for (const json of [{ id: 'item-2' }, { id: 'item-2', parentReference: {} }, { parentReference: shared.parentReference }]) {
      await refused(site(json), slug, args, 'excel-graph-response-shape', 1);
    }
    await refused(site(() => ({ status: 404 })), slug, args, 'excel-resource-not-found', 1, 'RECIPE_HTTP_NOT_FOUND');
    await refused(site(shared, { url: 'https://fixture-team.sharepoint.com/:w:/r/sites/plan/Notes.docx' }), slug, args, 'excel-workbook-not-open');
  }
  // The sharing route accepts fewer permissions than the file route.
  await refused(site(shared, { localStorage: cache([ada], { scope: 'Files.Read.All' }) }), 'excel.get_workbook_info', {}, 'microsoft-token-missing');
  await refused(site(shared, { localStorage: cache([ada], { scope: 'Files.Read' }) }), 'excel.list_tables', {}, 'microsoft-token-missing');
  const user = await site({ id: ada.oid }).invoke('excel.get_current_user', {});
  assert.equal(user.result.success, true);
});

test('reads run only on Excel and SharePoint pages', () => {
  for (const handler of Object.values(openPage({}).handlers).filter(entry => entry.boundRead)) {
    const matches = handler.boundRead.matchesOrigin;
    for (const good of ['https://excel.cloud.microsoft', 'https://fixture-team.sharepoint.com']) assert.equal(matches(good), true, good);
    for (const bad of ['http://excel.cloud.microsoft', 'https://sharepoint.com', 'https://a.sharepoint.com.example.com', 'https://a.b.sharepoint.com',
      'https://word.cloud.microsoft', 'https://excel.cloud.microsoft.example.com']) assert.equal(matches(bad), false, bad);
  }
});
