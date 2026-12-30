'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');
const { createBoundReadPage } = require('../helpers/bound-read-harness.js');
const handlers = require('../../catalog/handlers/powerpoint.js');

const home = 'https://powerpoint.cloud.microsoft/en-us/';
const graph = 'https://graph.microsoft.com/v1.0';
const pageApp = '2821b473-fe24-4c86-ba16-62834d6e80c3';
const personalTenant = '9188040d-6c67-4c5b-b112-36a304b66dad';
const tokens = { graph: 'fixture-graph-token', office: 'fixture-office-token', ticket: 'fixture-personal-ticket', other: 'fixture-other-token' };
const scopes = {
  graph: 'openid profile https://graph.microsoft.com/User.Read https://graph.microsoft.com/Files.ReadWrite.All https://graph.microsoft.com/.default',
  office: 'https://api.office.net/user_impersonation https://api.office.net/.default',
  ticket: 'service::officeapps.live.com::MBI_SSL_SHORT'
};
const itemId = '0A1B2C3D4E5F6071!s0123456789abcdef';
const driveId = '0A1B2C3D4E5F6071';
const itemPath = '/items/' + itemId;
const documentTab = `https://powerpoint.cloud.microsoft/open/onedrive/?docId=0A1B2C3D4E5F6071%21s0123&driveId=${driveId}`;
const select = '%24select=id%2Cname%2Csize%2CwebUrl%2Cfile%2Cfolder%2CcreatedBy%2CcreatedDateTime%2ClastModifiedBy%2ClastModifiedDateTime';

// One page app with one or more accounts, in the shape msal-browser stores. grants: { tokenName: { target, expiresIn } }
function cache(accounts, active = accounts[0]) {
  const out = { 'msal.account.keys': [], ['msal.token.keys.' + pageApp]: { idToken: [], accessToken: [], refreshToken: [] } };
  const lists = out['msal.token.keys.' + pageApp];
  for (const { id, tenant, grants } of accounts) {
    const user = { homeAccountId: `${id}.${tenant}`, environment: 'login.windows.net', realm: tenant };
    const claims = Buffer.from(JSON.stringify({ oid: id, preferred_username: id + '@fixture.example' })).toString('base64url');
    out['msal.account.keys'].push('account-' + id);
    out['account-' + id] = { ...user, localAccountId: id };
    lists.idToken.push('id-' + id);
    out['id-' + id] = { ...user, clientId: pageApp, credentialType: 'IdToken', secret: 'e30.' + claims + '.fixture' };
    for (const [name, { target = scopes[name], expiresIn = 3600 }] of Object.entries(grants)) {
      lists.accessToken.push(`access-${id}-${name}`);
      out[`access-${id}-${name}`] = { ...user, clientId: pageApp, credentialType: 'AccessToken', tokenType: 'Bearer', secret: tokens[name],
        target, cachedAt: '1', expiresOn: String(Math.floor(Date.now() / 1000) + expiresIn) };
    }
  }
  if (active) {
    out[`msal.${pageApp}.active-account-filters`] = { homeAccountId: `${active.id}.${active.tenant}`, localAccountId: active.id, tenantId: active.tenant };
  }
  return out;
}

const work = { id: 'work-oid', tenant: 'fixture-tenant', grants: { graph: {}, office: {} } };
const personal = { id: 'personal-oid', tenant: personalTenant, grants: { graph: {}, ticket: {} } };

function open(options = {}) {
  return createBoundReadPage({ app: 'powerpoint', url: home, localStorage: cache([work]), secrets: Object.values(tokens), ...options });
}

function refused(outcome, code, reason, requests = 0) {
  assert.equal(outcome.result.success, false);
  assert.equal(outcome.result.code, code, JSON.stringify(outcome.result));
  if (reason) assert.equal(outcome.result.reason, reason);
  assert.equal(outcome.result.data, undefined);
  assert.equal(outcome.requests.length, requests);
}

const deck = {
  id: itemId, name: 'Deck.pptx', size: 2048, webUrl: 'https://onedrive.example/deck',
  file: { mimeType: 'application/vnd.openxmlformats-officedocument.presentationml.presentation' },
  createdBy: { user: { displayName: 'Ada' } }, createdDateTime: '2026-11-01T08:00:00Z',
  lastModifiedBy: { user: { displayName: 'Grace' } }, lastModifiedDateTime: '2026-11-02T09:00:00Z'
};
const deckRow = {
  id: itemId, name: 'Deck.pptx', size: 2048, web_url: 'https://onedrive.example/deck',
  mime_type: 'application/vnd.openxmlformats-officedocument.presentationml.presentation', is_folder: false,
  created_by: 'Ada', created_at: '2026-11-01T08:00:00Z', modified_by: 'Grace', modified_at: '2026-11-02T09:00:00Z'
};
const folderRow = { id: 'folder-1', name: 'Talks', size: 0, web_url: '', mime_type: '', is_folder: true,
  created_by: 'Files app', created_at: '', modified_by: '', modified_at: '' };
const files = {
  value: [deck, { id: 'folder-1', name: 'Talks', folder: { childCount: 3 }, createdBy: { application: { displayName: 'Files app' } } }],
  '@odata.nextLink': graph + '/next'
};
const image = (name, width) => ({ url: 'https://thumbnails.example/' + name, width, height: width / 2 });

// path is the part after the drive. own marks the reads that never use the drive in the URL.
const graphReads = [
  { slug: 'get_current_user', own: true, path: '/me?%24select=displayName%2Cmail%2CuserPrincipalName%2Cid',
    json: { id: 'user-1', displayName: 'Ada', mail: 'ada@fixture.example', userPrincipalName: 'ada_upn@fixture.example' },
    data: { user: { id: 'user-1', display_name: 'Ada', email: 'ada@fixture.example' } } },
  { slug: 'get_drive', path: '?%24select=id%2Cname%2CdriveType%2Cquota',
    json: { id: driveId, name: 'OneDrive', driveType: 'business', quota: { total: 1000, used: 400, remaining: 600, state: 'normal' } },
    data: { drive: { id: driveId, name: 'OneDrive', drive_type: 'business', total_bytes: 1000, used_bytes: 400, remaining_bytes: 600, state: 'normal' } } },
  { slug: 'get_item', args: { item_id: itemId }, path: `${itemPath}?${select}`, json: deck, data: { item: deckRow } },
  { slug: 'list_children', path: `/root/children?%24top=20&${select}`, json: files, data: { items: [deckRow, folderRow], has_more: true } },
  { slug: 'list_children', args: { folder_id: 'folder/1?x', top: 200 }, path: `/items/folder%2F1%3Fx/children?%24top=200&${select}`,
    json: { value: [deck] }, data: { items: [deckRow], has_more: false } },
  { slug: 'search_files', own: true, args: { query: "Ada's Q4/plan" }, path: `/me/drive/root/search(q='Ada''s%20Q4%2Fplan')?%24top=10&${select}`,
    json: files, data: { items: [deckRow, folderRow], has_more: true } },
  { slug: 'get_thumbnails', args: { item_id: itemId }, path: itemPath + '/thumbnails',
    json: { value: [{ id: '0', small: image('s', 96), medium: image('m', 176), large: image('l', 800) }] },
    data: { thumbnails: [{ small: image('s', 96), medium: image('m', 176), large: image('l', 800) }] } },
  { slug: 'list_permissions', args: { item_id: itemId }, path: itemPath + '/permissions',
    json: { value: [
      { id: 'p1', roles: ['owner'], grantedTo: { user: { displayName: 'Ada', email: 'ada@fixture.example' } }, grantedToV2: { siteUser: { displayName: 'Other' } } },
      { id: 'p2', roles: ['read'], grantedToV2: { group: { displayName: 'Design', email: 'design@fixture.example' } } },
      { id: 'p3', roles: ['write'], shareId: 'fixture-share', link: { type: 'edit', scope: 'anonymous', webUrl: 'https://onedrive.example/s/1' } },
      { id: 'p4', roles: ['write'], grantedToV2: { user: { id: '5D', displayName: 'Robin' }, siteUser: { id: '1', displayName: 'Robin (site)', email: 'robin@fixture.example' } } },
      { id: 'p5', roles: ['read'], grantedToV2: { siteUser: { id: '2', displayName: 'Linus', email: 'linus@fixture.example' } } },
      { id: 'p6', roles: ['read'], grantedToV2: { siteGroup: { id: '3', displayName: 'Site Members', loginName: 'Site Members' } } }] },
    data: { permissions: [
      { id: 'p1', roles: ['owner'], granted_to: 'Ada', granted_to_email: 'ada@fixture.example', link_url: '', link_type: '', link_scope: '' },
      { id: 'p2', roles: ['read'], granted_to: 'Design', granted_to_email: 'design@fixture.example', link_url: '', link_type: '', link_scope: '' },
      { id: 'p3', roles: ['write'], granted_to: '', granted_to_email: '', link_url: 'https://onedrive.example/s/1', link_type: 'edit', link_scope: 'anonymous' },
      { id: 'p4', roles: ['write'], granted_to: 'Robin', granted_to_email: 'robin@fixture.example', link_url: '', link_type: '', link_scope: '' },
      { id: 'p5', roles: ['read'], granted_to: 'Linus', granted_to_email: 'linus@fixture.example', link_url: '', link_type: '', link_scope: '' },
      { id: 'p6', roles: ['read'], granted_to: 'Site Members', granted_to_email: '', link_url: '', link_type: '', link_scope: '' }],
    has_more: false } },
  { slug: 'list_versions', args: { item_id: itemId }, path: itemPath + '/versions',
    json: { value: [{ id: '2.0', size: 2048, lastModifiedDateTime: '2026-11-02T09:00:00Z', lastModifiedBy: { user: { displayName: 'Grace' } },
      '@microsoft.graph.downloadUrl': 'https://download.example/secret' }], '@odata.nextLink': graph + '/next' },
    data: { versions: [{ id: '2.0', modified_by: 'Grace', modified_at: '2026-11-02T09:00:00Z', size: 2048 }], has_more: true } }
];
const byItem = graphReads.filter(read => read.args && read.args.item_id);

for (const { slug, own, args = {}, path, json, data } of graphReads) {
  test(`${slug} ${JSON.stringify(args)} asks Graph from the page`, async () => {
    const routes = own ? [[home, path], [documentTab, path]] : [[home, '/me/drive' + path], [documentTab, `/drives/${driveId}${path}`],
      [`${home}?DRIVEID=b!Lib%2Frary&driveId=second`, '/drives/b!Lib%2Frary' + path]];
    for (const [url, route] of routes) {
      const answer = url.includes('DRIVEID') && slug === 'get_drive' ? { ...json, id: 'b!Lib/rary' } : json;
      const page = open({ url, respond: () => ({ json: answer }) });
      const { result, requests } = url === home ? await page.checkGuards('powerpoint.' + slug, args) : await page.invoke('powerpoint.' + slug, args);
      assert.deepEqual(requests, [{ source: 'page', url: graph + route, method: 'GET', body: null, credentials: 'omit', mode: 'cors', redirect: 'manual',
        headers: { Accept: 'application/json', Authorization: 'Bearer ' + tokens.graph } }]);
      assert.deepEqual(result.data, slug === 'get_drive' ? { drive: { ...data.drive, id: answer.id } } : data);
    }
  });
}

test('Graph reads use only the active account and a token that may read files', async () => {
  const other = { id: 'other-oid', tenant: 'other-tenant', grants: { other: { target: scopes.graph } } };
  const invoke = (localStorage, slug = 'get_item', args = { item_id: itemId }) =>
    open({ localStorage, respond: () => ({ json: slug === 'get_item' ? deck : { id: 'user-1' } }) }).invoke('powerpoint.' + slug, args);
  const switched = await invoke(cache([work, other], other));
  assert.equal(switched.requests[0].headers.Authorization, 'Bearer ' + tokens.other);
  const plain = await invoke(cache([{ ...work, grants: { graph: { target: 'https://graph.microsoft.com/.default' } } }]));
  assert.equal(plain.result.success, true);
  // Another app on the origin with an account of its own does not count.
  const elsewhere = JSON.parse(JSON.stringify(cache([other])).replaceAll(pageApp, 'another-app'));
  const beside = await invoke({ ...elsewhere, ...cache([work]), 'msal.account.keys': ['account-work-oid', 'account-other-oid'] });
  assert.equal(beside.requests[0].headers.Authorization, 'Bearer ' + tokens.graph);
  refused(await invoke(cache([work, other], null)), 'RECIPE_DOM_FALLBACK_PENDING', 'microsoft-account-ambiguous');
  refused(await invoke({}), 'RECIPE_LOGGED_OUT', 'microsoft-signed-out');
  refused(await invoke(cache([{ ...work, grants: { graph: { expiresIn: 30 } } }])), 'RECIPE_DOM_FALLBACK_PENDING', 'microsoft-token-expired');
  const profileOnly = cache([{ ...work, grants: { graph: { target: 'https://graph.microsoft.com/User.Read' } } }]);
  refused(await invoke(profileOnly), 'RECIPE_DOM_FALLBACK_PENDING', 'microsoft-token-missing');
  assert.equal((await invoke(profileOnly, 'get_current_user', {})).result.success, true);
  const filesOnly = cache([{ ...work, grants: { graph: { target: 'https://graph.microsoft.com/Files.ReadWrite.All' } } }]);
  refused(await invoke(filesOnly, 'get_current_user', {}), 'RECIPE_DOM_FALLBACK_PENDING', 'microsoft-token-missing');
});

test('a read stops when the page was rendered for another account', async () => {
  const account = id => ({ '#ahp-auth-bootstrap': [{ textContent: JSON.stringify({ version: 1, experience: 'authenticated',
    account: { homeAccountId: id, loginHint: 'fixture' } }) }] });
  // The server fills this element on its own, with the other one left empty.
  const startup = (homeAccountId, tenantId) => ({ '#ahp-auth-bootstrap': [{ textContent: '' }],
    '#ahp-startup-context': [{ textContent: JSON.stringify({ version: 1, issuedAtMs: 1, homeAccountId, userId: 'fixture', tenantId }) }] });
  for (const [slug, json] of [['get_current_user', { id: 'user-1' }], ['list_recent', { documents: { items: [] } }]]) {
    const invoke = elements => open({ elements, respond: () => ({ json }) }).invoke('powerpoint.' + slug, {});
    assert.equal((await invoke(account('work-oid.fixture-tenant'))).result.success, true);
    assert.equal((await invoke(startup('Work-OID.Fixture-Tenant', 'Fixture-Tenant'))).result.success, true);
    for (const elements of [account('other-oid.other-tenant'), startup('other-oid.fixture-tenant', 'fixture-tenant'),
      startup('work-oid.fixture-tenant', 'other-tenant')]) {
      refused(await invoke(elements), 'RECIPE_DOM_FALLBACK_PENDING', 'powerpoint-account-mismatch');
    }
  }
});

test('a signedOut page counts only until PowerPoint signs in', async () => {
  const site = new URL(home).origin;
  const signedOut = { textContent: JSON.stringify({ version: 1, experience: 'signedOut' }) };
  // The page changes its address after it loads. Chrome keeps the loaded one in the navigation entry.
  const start = (loaded, { type = 'navigate', referrer = '', ...options } = {}) => open({ ...options,
    document: { cookie: '', referrer, getElementById: id => id === 'ahp-auth-bootstrap' ? signedOut : null, querySelectorAll: () => [] },
    isolatedGlobals: { performance: { getEntriesByType: kind => kind === 'navigation' ? [{ name: new URL(loaded, site).href, type }] : [] } },
    respond: () => ({ json: { id: 'user-1', documents: { items: [] } } }) });
  const back = { referrer: site + '/auth.html' };
  for (const slug of ['powerpoint.get_current_user', 'powerpoint.list_recent']) {
    // The cache holds an account in every case, because another tab can sign in and a sign-out can leave it there.
    for (const [loaded, options] of [['/'], ['/en-us'], ['/en-us/#main'], ['/sr-latn-rs/?wdOrigin=x'], ['/en-us/', { url: documentTab + '&prompt=none' }],
      ['/en-us/', { ...back, type: 'reload' }], ['/en-us/', { referrer: 'https://login.example/auth.html' }]]) {
      refused(await start(loaded, options).invoke(slug), 'RECIPE_LOGGED_OUT', 'powerpoint-signed-out');
    }
    // Its own sign-in returns through /auth.html to an address without a trace.
    for (const [loaded, options] of [['/en-us/?login_hint=ada%40fixture.example'], ['/?wdOrigin=x&adpLoginHint=y'], ['/en-us/?prompt=none'], ['/?state=x'],
      ['/en-us/#state=x'], ['/en-us/#code=y&state=x'], [documentTab], ['/open'], ['/en-us/', back]]) {
      assert.equal((await start(loaded, options).invoke(slug)).result.success, true, slug + ' loaded as ' + loaded);
      refused(await start(loaded, { ...options, localStorage: {} }).invoke(slug), 'RECIPE_LOGGED_OUT', 'microsoft-signed-out');
    }
  }
});

test('Graph reads refuse blank arguments, missing files and answers that do not fit', async () => {
  const page = json => open({ url: documentTab, respond: () => ({ json }) });
  const broken = [{}, { value: null }, { error: { code: 'generalException' } }, []];
  for (const { slug, args } of byItem) {
    refused(await page({}).invoke('powerpoint.' + slug, { item_id: ' ' }), 'RECIPE_SCHEMA_INVALID');
    refused(await page({}).invoke('powerpoint.' + slug, { item_id: '..' }), 'RECIPE_SCHEMA_INVALID', 'unreviewed-request');
    for (const status of [404, 410]) {
      refused(await open({ respond: () => ({ status }) }).invoke('powerpoint.' + slug, args), 'RECIPE_HTTP_NOT_FOUND', 'powerpoint-item-not-found', 1);
    }
    refused(await open({ respond: () => ({ status: 403 }) }).invoke('powerpoint.' + slug, args), 'RECIPE_FORBIDDEN', undefined, 1);
  }
  refused(await page({}).invoke('powerpoint.search_files', { query: ' ' }), 'RECIPE_SCHEMA_INVALID');
  for (const { slug, args } of graphReads) {
    for (const json of broken) refused(await page(json).invoke('powerpoint.' + slug, args), 'RECIPE_DOM_FALLBACK_PENDING', undefined, 1);
  }
  const root = await page(files).invoke('powerpoint.list_children', { folder_id: ' ' });
  assert.ok(root.requests[0].url.startsWith(`${graph}/drives/${driveId}/root/children?`));
});

test('an item or drive must carry the ID that was asked for', async () => {
  const item = id => open({ respond: () => ({ json: { ...deck, id } }) }).invoke('powerpoint.get_item', { item_id: itemId });
  // Personal IDs can lose their leading zeros and change case.
  assert.equal((await item(itemId.toLowerCase().slice(1))).result.data.item.name, 'Deck.pptx');
  for (const id of ['0A1B2C3D4E5F6071!s999', undefined]) refused(await item(id), 'RECIPE_DOM_FALLBACK_PENDING', 'powerpoint-item-mismatch', 1);
  const drive = open({ url: documentTab, respond: () => ({ json: { id: 'another-drive', name: 'OneDrive' } }) });
  refused(await drive.invoke('powerpoint.get_drive', {}), 'RECIPE_DOM_FALLBACK_PENDING', 'powerpoint-item-mismatch', 1);
});

const regionUrl = 'https://odc.officeapps.live.com/odc/v2.1/federationprovider?domain=fixture-tenant';
const office = { Accept: 'application/json', 'X-Office-Platform': 'Web', 'X-Office-Version': '16.0.8516.1000' };
const apps = 'apps=Word%2CExcel%2CPowerPoint%2COneNote%2CVisio%2CPdf';
const recentRow = {
  title: 'Deck', extension: '.pptx', app: 'PowerPoint', file_size: 2048, web_url: 'https://onedrive.example/deck', url: 'https://onedrive.example/raw',
  time_stamp: '2026-11-03T10:00:00Z', mru_id: 'mru-1', onedrive_info: { drive_id: driveId, item_id: itemId, drive_type: 'business' },
  creation_info: { timestamp: '2026-11-01T08:00:00Z', user_info: { display_name: 'Ada', upn: 'ada@fixture.example' } },
  modification_info: { timestamp: '2026-11-02T09:00:00Z', user_info: { display_name: 'Grace' } }
};
const sharedRow = {
  ItemId: itemId, DriveId: driveId, FileName: 'Deck.pptx', FileExtension: 'pptx', FileSizeInBytes: 2048, WebUrl: 'https://onedrive.example/deck',
  DocumentUrl: 'https://onedrive.example/raw', CreatedByUserName: 'Ada', CreatedDate: '2026-11-01T08:00:00Z',
  LastModifiedDate: '2026-11-02T09:00:00Z', SharedByUserName: 'Linus', SharedDate: '2026-11-03T10:00:00Z', MruId: 'mru-1'
};
const fileLists = [
  { slug: 'list_recent', path: '/ocs/v2/recent/docs?', sort: '&sort=Date', row: recentRow, wrap: items => ({ documents: { items } }),
    data: { ...deckRow, mime_type: '' }, bare: { title: 'Notes.docx', extension: 'docx', url: 'https://onedrive.example/notes' } },
  { slug: 'list_shared_with_me', path: '/ocs/docs/v2.0/sharedwithme?', sort: '', row: sharedRow, wrap: rows => ({ shared_documents: rows }),
    data: { ...deckRow, mime_type: '', modified_by: '', shared_by: 'Linus' }, bare: { FileName: 'Notes.docx', DocumentUrl: 'https://onedrive.example/notes' } }
];

for (const { slug, path, sort, row, wrap, data, bare } of fileLists) {
  const respond = (region, answer) => request => request.url.startsWith('https://odc.') ? region : answer;

  test(`${slug} asks the start page's service on the host for the account`, async () => {
    assert.deepEqual(handlers['powerpoint.' + slug].boundRead.requests.map(request => request.origin),
      ['https://odc.officeapps.live.com', 'https://recent.svc.cloud.microsoft', 'https://eu.recent.svc.cloud.microsoft']);
    const hosts = [
      [work, {}, 'https://recent.svc.cloud.microsoft'],
      [work, { configProviderName: 'nonEUDB.microsoftonline.com' }, 'https://recent.svc.cloud.microsoft'],
      [work, { configProviderName: 'eudb.microsoftonline.com' }, 'https://eu.recent.svc.cloud.microsoft'],
      [personal, null, 'https://recent.svc.cloud.microsoft']
    ];
    for (const [account, region, host] of hosts) {
      const page = open({ localStorage: cache([account]), respond: respond({ json: region }, { json: wrap([row]) }) });
      const { result, requests } = await page.checkGuards('powerpoint.' + slug);
      assert.deepEqual(result.data, { items: [data], has_more: false });
      const shared = { source: 'page', method: 'GET', body: null, credentials: 'omit', mode: 'cors', redirect: 'manual' };
      assert.deepEqual(requests, [
        ...(region ? [{ ...shared, url: regionUrl, headers: { ...office, 'X-Office-Application': '160', 'Enlightened-Hrd-Client': '1' } }] : []),
        { ...shared, url: `${host}${path}${apps}&show=11${sort}&rs=en`, headers: { ...office, 'X-Office-Application': '186',
          Authorization: account === personal ? 't=' + tokens.ticket : 'Bearer ' + tokens.office } }]);
    }
  });

  test(`${slug} says when the list goes on and refuses what it cannot trust`, async () => {
    const invoke = (region, answer, args = {}, localStorage = cache([work])) =>
      open({ localStorage, respond: respond(region, answer) }).invoke('powerpoint.' + slug, args);
    const global = { json: {} };
    const page = await invoke(global, { json: wrap([bare, row, row]) }, { top: 2 });
    assert.match(page.requests[1].url, /&show=3&/);
    assert.equal(page.result.data.has_more, true);
    assert.deepEqual(page.result.data.items.map(item => [item.name, item.web_url]),
      [['Notes.docx', 'https://onedrive.example/notes'], ['Deck.pptx', 'https://onedrive.example/deck']]);
    assert.deepEqual((await invoke(global, { json: wrap([]) })).result.data, { items: [], has_more: false });
    // The start page also accepts a file without a title. Its extension alone is not a name.
    const untitled = await invoke(global, { json: wrap([{ ...row, title: undefined, FileName: undefined }]) });
    assert.deepEqual(untitled.result.data.items, [{ ...data, name: '' }]);

    for (const region of [{ status: 410 }, { text: 'busy' }, { json: [] }]) {
      refused(await invoke(region, { json: wrap([row]) }), 'RECIPE_DOM_FALLBACK_PENDING', 'powerpoint-tenant-region-unknown', 1);
    }
    // The recent-file service leaves the list out when the account has no files. No other reply without one is trusted.
    const none = { response_code: 1, delta_token: 'fixture-delta', diagnostics_data: { http_status_code: 200 } };
    if (slug === 'list_recent') { assert.deepEqual((await invoke(global, { json: none })).result.data, { items: [], has_more: false }); }
    const listless = [{ ...none, response_code: 0 }, { ...none, delta_token: '' }, { ...none, diagnostics_data: { http_status_code: 429 } },
      { ...none, error_data: { retry_after_ms: 1000 } }, { response_code: 1, delta_token: 'x' }, ...(slug === 'list_recent' ? [] : [none])];
    for (const json of [{}, { error: 'denied' }, wrap([null]), wrap([{}]), wrap([{ extension: 'pptx', FileExtension: 'pptx' }]), wrap({}), ...listless]) {
      refused(await invoke(global, { json }), 'RECIPE_DOM_FALLBACK_PENDING', undefined, 2);
    }
    refused(await invoke(global, { status: 401 }), 'RECIPE_LOGGED_OUT', undefined, 2);

    const other = { id: 'other-oid', tenant: 'other-tenant', grants: { other: { target: scopes.office } } };
    const switched = await invoke(global, { json: wrap([row]) }, {}, cache([work, other], other));
    assert.match(switched.requests[0].url, /\?domain=other-tenant$/);
    assert.equal(switched.requests[1].headers.Authorization, 'Bearer ' + tokens.other);
    refused(await invoke(global, {}, {}, {}), 'RECIPE_LOGGED_OUT', 'microsoft-signed-out');
    refused(await invoke(global, {}, {}, cache([{ ...work, grants: { graph: {} } }])), 'RECIPE_DOM_FALLBACK_PENDING', 'microsoft-token-missing');
    refused(await invoke(global, {}, {}, cache([{ ...work, grants: { office: { expiresIn: 30 } } }])),
      'RECIPE_DOM_FALLBACK_PENDING', 'microsoft-token-expired');
    // The page never sends a personal account's bearer token to this service.
    refused(await invoke(global, {}, {}, cache([{ ...personal, grants: { ticket: { expiresIn: 30 }, office: {} } }])),
      'RECIPE_DOM_FALLBACK_PENDING', 'microsoft-token-expired');
    refused(await invoke(global, {}, {}, cache([{ ...personal, grants: { graph: {}, office: {} } }])),
      'RECIPE_DOM_FALLBACK_PENDING', 'microsoft-token-missing');
    const both = await invoke(global, { json: wrap([row]) }, {}, cache([{ ...personal, grants: { office: {}, ticket: {} } }]));
    assert.deepEqual(both.requests.map(request => request.headers.Authorization), ['t=' + tokens.ticket]);
    // An unreadable token for something else does not hide the one this read needs.
    const unreadable = cache([work]);
    delete unreadable['access-work-oid-graph'].secret;
    assert.equal((await invoke(global, { json: wrap([row]) }, {}, unreadable)).result.success, true);
  });
}
