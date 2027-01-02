'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');
const { createBoundReadPage } = require('../helpers/bound-read-harness.js');

const word = 'https://word.cloud.microsoft';
const site = 'https://fixture-my.sharepoint.com';
const graph = 'https://graph.microsoft.com/v1.0';
const lists = 'https://recent.svc.cloud.microsoft/ocs';
const euLists = 'https://eu.recent.svc.cloud.microsoft/ocs';
const tenantLookup = 'https://odc.officeapps.live.com/odc/v2.1/federationprovider?domain=';
const personal = '9188040d-6c67-4c5b-b112-36a304b66dad';
const app = '2821b473-fe24-4c86-ba16-62834d6e80c3';
const ada = { home: 'ada-oid.fixture-tenant', oid: 'ada-oid', tenant: 'fixture-tenant' };
const bob = { home: 'bob-oid.fixture-tenant', oid: 'bob-oid', tenant: 'fixture-tenant' };
const eve = { home: 'eve-oid.' + personal, oid: 'eve-oid', tenant: personal };
const download = site + '/personal/ada_fixture_example/_layouts/15/download.aspx?UniqueId=fixture&tempauth=fixture-download-key';
const secrets = ['ada-graph-key', 'bob-graph-key', 'ada-office-key', 'eve-graph-key', 'eve-office-key', 'fixture-download-key', 'fixture-spa-code'];
const configuration = build => `window.configuration={environmentName:"production",buildVersion:"${build}",affinityRing:"prod_50"},window.x=!1`;
const select = '$select=id,name,folder,file,size,lastModifiedDateTime,webUrl,parentReference,createdDateTime,description';

// What msal-browser stores in the page for these accounts.
function cache({ users = [ada], active = ada, scopes = ['User.Read', 'Files.ReadWrite', '.default'], office, life = 3600 } = {}) {
  const store = { 'msal.account.keys': users.map(user => user.oid) };
  const index = store['msal.token.keys.' + app] = { idToken: [], accessToken: [], refreshToken: [] };
  if (active) store[`msal.${app}.active-account-filters`] = { homeAccountId: active.home, localAccountId: active.oid, tenantId: active.tenant };
  for (const user of users) {
    const owned = { homeAccountId: user.home, environment: 'login.windows.net', realm: user.tenant };
    const claims = Buffer.from(JSON.stringify({ oid: user.oid, tid: user.tenant })).toString('base64url');
    const token = { ...owned, clientId: app, credentialType: 'AccessToken', tokenType: 'Bearer', expiresOn: String(Math.floor(Date.now() / 1000) + life) };
    const name = user.oid.slice(0, 3);
    store[user.oid] = { ...owned, localAccountId: user.oid };
    store[name + '-id'] = { ...owned, clientId: app, credentialType: 'IdToken', secret: 'e30.' + claims + '.fixture' };
    store[name + '-graph'] = { ...token, secret: name + '-graph-key', target: scopes.map(scope => 'https://graph.microsoft.com/' + scope).join(' ') };
    store[name + '-office'] = { ...token, secret: name + '-office-key',
      target: office || (user === eve ? 'service::officeapps.live.com::MBI_SSL_SHORT' : 'https://api.office.net/.default') };
    index.idToken.push(name + '-id');
    index.accessToken.push(name + '-graph', name + '-office');
  }
  return store;
}

// loaded is the address that the document was loaded with. Word can change the one in url later.
// shown and startup are the two elements in which Word's server can name an account. They are empty when it names none.
function open(respond, { url = word + '/', localStorage = cache(), shown, startup, scripts = [configuration('1.20261216.4.0')], loaded = url, type = 'navigate', referrer = '' } = {}) {
  const element = state => ({ textContent: state ? JSON.stringify({ version: 1, ...state }) : '' });
  const elements = { 'ahp-auth-bootstrap': element(shown), 'ahp-startup-context': element(startup) };
  const inline = scripts.map(textContent => ({ textContent, getAttribute: () => null }));
  return createBoundReadPage({ app: 'msword', url, localStorage, secrets, respond,
    document: { cookie: '', referrer, getElementById: id => elements[id] || null, querySelectorAll: selector => selector === 'script' ? inline : [] },
    isolatedGlobals: { performance: { getEntriesByType: kind => kind === 'navigation' ? [{ name: loaded, type }] : [] } } });
}

// Answers the tenant lookup that precedes an Office list.
const listed = (fixture, tenant = {}) => ({ url }) => url.startsWith(tenantLookup) ? { json: tenant } : fixture;

const rawItem = {
  id: 'ITEM!1', name: 'Plan.docx', size: 1234, file: { mimeType: 'application/fixture' }, webUrl: 'https://fixture-my.sharepoint.com/personal/ada/Doc.aspx',
  createdDateTime: '2026-12-01T00:00:00Z', lastModifiedDateTime: '2026-12-02T00:00:00Z', description: 'Draft', eTag: 'internal',
  parentReference: { driveId: 'b!drive', id: 'PARENT!1', path: '/drive/root:/Work' }
};
const item = {
  id: 'ITEM!1', name: 'Plan.docx', size: 1234, is_folder: false, mime_type: 'application/fixture', web_url: rawItem.webUrl,
  created_at: '2026-12-01T00:00:00Z', last_modified_at: '2026-12-02T00:00:00Z', parent_path: '/drive/root:/Work', parent_id: 'PARENT!1', description: 'Draft'
};
const rawFolder = { id: 'FOLDER!1', name: 'Work', folder: { childCount: 2 } };
const folder = {
  id: 'FOLDER!1', name: 'Work', size: 0, is_folder: true, mime_type: '', web_url: '', created_at: '', last_modified_at: '',
  parent_path: '', parent_id: '', description: ''
};
const documentUrl = word + '/open/onedrive/?DocId=ITEM!1&driveId=b!drive&other=1';
const more = { '@odata.nextLink': graph + '/next' };

const reads = [
  { slug: 'get_active_document', tab: { url: documentUrl }, sends: graph + '/drives/b!drive/items/ITEM!1?' + select, json: rawItem, data: { item, drive_id: 'b!drive' } },
  { slug: 'get_current_user', sends: graph + '/me?$select=id,displayName,mail,userPrincipalName',
    json: { id: 'ada-oid', displayName: 'Ada', mail: null, userPrincipalName: 'ada@fixture.example', businessPhones: ['internal'] },
    data: { user: { id: 'ada-oid', display_name: 'Ada', email: 'ada@fixture.example' } } },
  { slug: 'get_drive', sends: graph + '/me/drive',
    json: { id: 'b!drive', name: 'OneDrive', driveType: 'business', owner: { user: {} }, quota: { total: 10, used: 4, remaining: 6, state: 'normal', deleted: 1 } },
    data: { drive: { id: 'b!drive', name: 'OneDrive', drive_type: 'business', quota: { total: 10, used: 4, remaining: 6, state: 'normal' } } } },
  { slug: 'get_item', args: { item_id: 'ITEM!1' }, sends: graph + '/me/drive/items/ITEM!1?' + select, json: rawItem, data: { item } },
  { slug: 'list_children', sends: graph + '/me/drive/root/children?$top=20&' + select, json: { value: [rawItem, rawFolder] }, data: { items: [item, folder], has_more: false } },
  { slug: 'list_children', args: { item_id: 'FOLDER!1', top: 1, order_by: 'name asc&x' },
    sends: graph + '/me/drive/items/FOLDER!1/children?$top=1&' + select + '&$orderby=name%20asc%26x', json: { value: [rawItem], ...more }, data: { items: [item], has_more: true } },
  { slug: 'list_permissions', args: { item_id: 'ITEM!1' }, sends: graph + '/me/drive/items/ITEM!1/permissions',
    json: { value: [
      { id: 'p1', roles: ['owner'], grantedToV2: { user: { displayName: 'Ada' } }, grantedTo: { user: { displayName: 'Old' } } },
      { id: 'p2', roles: ['read'], link: { type: 'view', webUrl: 'https://fixture.example/link' }, shareId: 'internal',
        grantedToIdentitiesV2: [{ user: { displayName: 'Bob' } }, { group: { displayName: 'Team' } }] },
      { id: 'p3', roles: ['write'], grantedTo: { user: { displayName: 'Cy' } } },
      { id: 'p4', roles: ['read'], grantedToV2: { siteGroup: { displayName: 'Site Members' } } },
      { id: 'p5', roles: ['read'], grantedToV2: { siteUser: { displayName: 'Dee' } } }
    ] },
    data: { permissions: [
      { id: 'p1', roles: ['owner'], link_url: '', link_type: '', granted_to: 'Ada' },
      { id: 'p2', roles: ['read'], link_url: 'https://fixture.example/link', link_type: 'view', granted_to: 'Bob, Team' },
      { id: 'p3', roles: ['write'], link_url: '', link_type: '', granted_to: 'Cy' },
      { id: 'p4', roles: ['read'], link_url: '', link_type: '', granted_to: 'Site Members' },
      { id: 'p5', roles: ['read'], link_url: '', link_type: '', granted_to: 'Dee' }
    ], has_more: false } },
  { slug: 'list_versions', args: { item_id: 'ITEM!1' }, sends: graph + '/me/drive/items/ITEM!1/versions',
    json: { value: [{ id: '2.0', lastModifiedDateTime: '2026-12-02T00:00:00Z', size: 12, lastModifiedBy: {} }] },
    data: { versions: [{ id: '2.0', last_modified_at: '2026-12-02T00:00:00Z', size: 12 }], has_more: false } },
  { slug: 'search_files', args: { query: "Ada's plan/1", top: 5 }, sends: graph + "/me/drive/root/search(q='Ada''s%20plan%2F1')?$top=5",
    json: { value: [rawItem], ...more }, data: { items: [item], has_more: true } },
  { slug: 'list_recent_documents', args: { limit: 2 }, office: true, sends: lists + '/v2/recent/docs?apps=Word&show=2&sort=Date&rs=en',
    json: { response_code: 0, documents: { items: [
      { title: 'Plan', extension: 'docx', url: 'https://fixture.example/storage/plan', web_url: 'https://fixture.example/plan', file_size: 5, resource_id: 'internal', onedrive_info: { drive_id: 'b!drive', item_id: 'ITEM!1' },
        creation_info: { timestamp: '2026-12-01T00:00:00Z' }, modification_info: { timestamp: '2026-12-02T00:00:00Z' } },
      { title: 'Notes.docx', extension: 'docx', url: 'https://fixture.example/notes' }
    ] } },
    data: { items: [
      { ...folder, id: 'ITEM!1', name: 'Plan.docx', is_folder: false, size: 5, web_url: 'https://fixture.example/plan', created_at: '2026-12-01T00:00:00Z', last_modified_at: '2026-12-02T00:00:00Z' },
      { ...folder, id: '', name: 'Notes.docx', is_folder: false, web_url: 'https://fixture.example/notes' }
    ], has_more: true } },
  { slug: 'list_shared_with_me', args: { top: 1 }, office: true, sends: lists + '/docs/v2.0/sharedwithme?apps=Word,Excel,PowerPoint,OneNote,Visio,Pdf&show=1&rs=en',
    json: { shared_documents: [
      { FileName: 'Shared.docx', DocumentUrl: 'https://fixture.example/raw', WebUrl: 'https://fixture.example/shared', ItemId: 'ITEM!2', DriveId: 'b!other',
        FileSizeInBytes: 4321, CreatedDate: '2026-12-01T00:00:00Z', LastModifiedDate: '2026-12-02T00:00:00Z' },
      { FileName: 'Second.docx', DocumentUrl: 'https://fixture.example/second' }
    ] },
    data: { items: [{ ...folder, id: 'ITEM!2', name: 'Shared.docx', is_folder: false, size: 4321, web_url: 'https://fixture.example/shared',
      created_at: '2026-12-01T00:00:00Z', last_modified_at: '2026-12-02T00:00:00Z' }], has_more: true } }
];

for (const read of reads) {
  test(`msword.${read.slug} ${JSON.stringify(read.args || {})}`, async () => {
    const page = open(listed({ json: read.json }), read.tab);
    const { result, requests } = await page.checkGuards('msword.' + read.slug, read.args);
    assert.deepEqual(result.data, read.data);
    const sent = (url, headers) => ({ method: 'GET', url, credentials: 'omit', headers: { Accept: 'application/json', ...headers } });
    const office = { 'X-Office-Platform': 'Web', 'X-Office-Version': '1.20261216.4.0' };
    assert.deepEqual(requests.map(({ method, url, credentials, headers }) => ({ method, url, credentials, headers })), read.office ? [
      sent(tenantLookup + 'fixture-tenant', { ...office, 'X-Office-Application': '160', 'Enlightened-Hrd-Client': '1' }),
      sent(read.sends, { ...office, 'X-Office-Application': '184', Authorization: 'Bearer ada-office-key' })
    ] : [sent(read.sends, { Authorization: 'Bearer ada-graph-key' })]);
  });
}

const officeLists = [['list_recent_documents', '/v2/recent/docs?apps=Word&show=10&sort=Date&rs=en', items => ({ documents: { items } }), 'title', 'web_url'],
  ['list_shared_with_me', '/docs/v2.0/sharedwithme?apps=Word,Excel,PowerPoint,OneNote,Visio,Pdf&show=10&rs=en', items => ({ shared_documents: items }), 'FileName', 'WebUrl']];

test('An Office list goes to the host that Word uses for the account', async () => {
  for (const [slug, path, list] of officeLists) {
    const read = (respond, options) => open(respond, options).invoke('msword.' + slug);
    for (const [tenant, host] of [[{ json: { configProviderName: 'eudb.microsoftonline.com' } }, euLists], [{ json: { configProviderName: 'noneudb.microsoftonline.com' } }, lists],
      [{ json: { environment: 'Global' } }, lists], [{ status: 503 }, euLists], [{ status: 410 }, euLists]]) {
      const { result, requests } = await read(({ url }) => url.startsWith(tenantLookup) ? tenant : { json: list([]) });
      assert.equal(result.success, true);
      assert.deepEqual(requests.map(request => request.url), [tenantLookup + 'fixture-tenant', host + path]);
    }
    const own = await read(() => ({ json: list([]) }), { localStorage: cache({ users: [ada, eve], active: eve }) });
    assert.deepEqual(own.requests.map(({ url, headers }) => [url, headers.Authorization]), [[lists + path, 't=eve-office-key']]);
    for (const scripts of [[], [configuration('unknown')]]) {
      const { requests } = await read(listed({ json: list([]) }), { scripts });
      assert.deepEqual(requests.map(request => request.headers['X-Office-Version']), ['16.0.8516.1000', '16.0.8516.1000']);
    }
  }
});

test('An Office list keeps every row that names a document', async () => {
  for (const [slug, , list, name, address] of officeLists) {
    const read = async (rows, args) => (await open(listed({ json: list(rows) })).invoke('msword.' + slug, args)).result;
    const mixed = await read([{ [name]: 'Named.docx' }, { [address]: 'https://fixture.example/a' }, {}]);
    assert.deepEqual(mixed.data.items.map(({ name, web_url }) => [name, web_url]), [['Named.docx', ''], ['', 'https://fixture.example/a']]);
    assert.equal(mixed.data.has_more, false);
    const many = Array.from({ length: 11 }, (_, index) => ({ [name]: index + '.docx' }));
    const cut = await read(many);
    assert.equal(cut.data.items.length, 10);
    assert.equal(cut.data.has_more, true);
    assert.equal((await read(many.slice(0, 3), { [slug === 'list_shared_with_me' ? 'top' : 'limit']: 3 })).data.has_more, true);
  }
  const search = await open(() => ({ json: { value: [] } })).invoke('msword.search_files', { query: 'x' });
  assert.equal(search.requests[0].url, graph + "/me/drive/root/search(q='x')?$top=10");
});

async function refuses(page, slug, args, reason, sent) {
  const { result, requests } = await page.invoke('msword.' + slug, args);
  assert.equal(result.success, false);
  assert.equal(result.reason, reason, JSON.stringify(result));
  assert.equal(result.data, undefined);
  if (sent !== undefined) assert.equal(requests.length, sent);
  return result;
}

test('A file is read from its download address without the token', async () => {
  const file = { ...rawItem, size: 5, '@microsoft.graph.downloadUrl': download };
  const respondWith = (json, body) => ({ url }) => url.startsWith(graph) ? { json } : body;
  const page = open(respondWith(file, { text: 'caf\u00e9' }));
  const { result, requests } = await page.checkGuards('msword.get_file_content', { item_id: 'ITEM!1' });
  assert.deepEqual(result.data, { content: 'caf\u00e9', size: 5 });
  assert.deepEqual(requests.map(({ url, credentials, headers }) => ({ url, credentials, headers })), [
    { url: graph + '/me/drive/items/ITEM!1', credentials: 'omit', headers: { Accept: 'application/json', Authorization: 'Bearer ada-graph-key' } },
    { url: download, credentials: 'omit', headers: { Accept: 'text/plain, */*' } }
  ]);
  // The size is the one of the stored file, which can start with a byte order mark.
  const marked = await open(respondWith(file, { text: Buffer.from('efbbbf6162', 'hex') })).invoke('msword.get_file_content', { item_id: 'ITEM!1' });
  assert.deepEqual(marked.result.data, { content: 'ab', size: 5 });
  // The tab can be the site that serves the file. Its cookies still stay out.
  const sameSite = await open(respondWith(file, { text: 'x' }), { url: site + '/personal/ada' }).invoke('msword.get_file_content', { item_id: 'ITEM!1' });
  assert.equal(sameSite.requests[1].credentials, 'omit');
  for (const address of ['https://my.microsoftpersonalcontent.com/personal/abc/_layouts/15/download.aspx?tempauth=fixture-download-key',
    'https://abc-xy1.files.1drv.com/y4mfixture-download-key/Plan.txt?download']) {
    const personal = await open(respondWith({ ...file, '@microsoft.graph.downloadUrl': address }, { text: 'x' })).invoke('msword.get_file_content', { item_id: 'ITEM!1' });
    assert.equal(personal.requests[1].url, address);
    assert.equal(personal.result.data.content, 'x');
  }
  for (const [json, body, reason, sent] of [
    [{ ...file, '@microsoft.graph.downloadUrl': 'https://files.example/fixture-download-key' }, null, 'unreviewed-request', 1],
    [{ ...file, '@microsoft.graph.downloadUrl': site + '/personal/ada_fixture_example/Documents/Plan.txt?tempauth=fixture-download-key' }, null, 'unreviewed-request', 1],
    [{ ...file, '@microsoft.graph.downloadUrl': undefined }, null, 'msword-download-url-unavailable', 1],
    [{ ...rawFolder, id: 'ITEM!1' }, null, 'msword-item-is-not-a-file', 1],
    [{ ...file, id: 'ITEM!2' }, null, 'msword-item-mismatch', 1],
    [file, { text: 'PK\u0003\u0004\u0000' }, 'msword-file-is-not-utf8-text', 2],
    [file, { text: Buffer.from('636166e9', 'hex') }, 'msword-file-is-not-utf8-text', 2],
    [file, { status: 410 }, 'msword-item-not-found', 2]
  ]) await refuses(open(respondWith(json, body)), 'get_file_content', { item_id: 'ITEM!1' }, reason, sent);
  const denied = await open(respondWith(file, { status: 403 })).invoke('msword.get_file_content', { item_id: 'ITEM!1' });
  assert.equal(denied.result.success, false);
  assert.equal(denied.result.data, undefined);
});

test('The open document comes from the tab address', async () => {
  const shared = site + '/:w:/g/personal/ada/abc?e=1';
  const page = open(() => ({ json: rawItem }), { url: shared });
  const { result, requests } = await page.checkGuards('msword.get_active_document');
  assert.deepEqual(result.data, { item, drive_id: 'b!drive' });
  assert.deepEqual(requests.map(({ url, headers }) => ({ url, headers })), [{
    url: graph + '/shares/u!' + Buffer.from(shared).toString('base64url') + '/driveItem?' + select,
    headers: { Accept: 'application/json', Authorization: 'Bearer ada-graph-key' }
  }]);
  for (const url of [word + '/', word + '/open/onedrive/?docId=ITEM!1', word + '/open/onedrive/?docId=..%2Fme&driveId=b!drive', site + '/personal/ada']) {
    await refuses(open(() => ({ json: rawItem }), { url }), 'get_active_document', {}, 'msword-document-context-unavailable', 0);
  }
  for (const json of [{ ...rawItem, webUrl: 'https://other.sharepoint.com/Doc.aspx' }, { ...rawItem, parentReference: {} }]) {
    await refuses(open(() => ({ json }), { url: shared }), 'get_active_document', {}, 'msword-document-mismatch', 1);
  }
  await refuses(open(() => ({ json: { ...rawItem, id: 'ITEM!2' } }), { url: documentUrl }), 'get_active_document', {}, 'msword-item-mismatch', 1);
  // A read-only permission is enough for a file but not for a sharing address.
  const readOnly = { localStorage: cache({ scopes: ['Files.Read'] }) };
  await refuses(open(() => ({ json: rawItem }), { ...readOnly, url: shared }), 'get_active_document', {}, 'microsoft-token-missing', 0);
  assert.equal((await open(() => ({ json: rawItem }), { ...readOnly, url: documentUrl }).invoke('msword.get_active_document')).result.success, true);
});

test('Reads use the account that the tab shows', async () => {
  const both = { users: [ada, bob] };
  const user = { json: { id: 'bob-oid', displayName: 'Bob', mail: 'bob@fixture.example' } };
  const authenticated = who => ({ experience: 'authenticated', account: { homeAccountId: who.home, loginHint: 'hint' }, spaCode: 'fixture-spa-code', spaCodeClientId: app });
  // Word ignores the case of these IDs.
  const startup = (who, tenant = who.tenant) => ({ issuedAtMs: 1, homeAccountId: who.home.toUpperCase(), userId: who.oid, tenantId: tenant.toUpperCase() });
  for (const named of [{ shown: authenticated(bob) }, { startup: startup(bob) }]) {
    const second = await open(() => user, { localStorage: cache({ ...both, active: bob }), ...named }).invoke('msword.get_current_user');
    assert.equal(second.requests[0].headers.Authorization, 'Bearer bob-graph-key');
    assert.equal(second.result.data.user.email, 'bob@fixture.example');
  }
  // Another tab made Ada active after this page had loaded for Bob. As a guest in another tenant, Ada is another user.
  for (const named of [{ shown: authenticated(bob) }, { startup: startup(bob) }, { startup: startup(ada, 'other-tenant') }]) {
    for (const slug of ['get_current_user', 'get_drive', 'list_recent_documents']) {
      const page = open(() => user, { localStorage: cache(both), ...named });
      assert.equal((await refuses(page, slug, {}, 'msword-account-mismatch', 0)).code, 'RECIPE_DOM_FALLBACK_PENDING');
    }
  }
  for (const [options, reason, code] of [
    [{ localStorage: cache({ ...both, active: null }) }, 'microsoft-account-ambiguous', 'RECIPE_DOM_FALLBACK_PENDING'],
    [{ shown: { experience: 'signedOut' } }, 'msword-signed-out', 'RECIPE_LOGGED_OUT'],
    [{ localStorage: {} }, 'microsoft-signed-out', 'RECIPE_LOGGED_OUT'],
    [{ localStorage: cache({ life: 5 }) }, 'microsoft-token-expired', 'RECIPE_DOM_FALLBACK_PENDING'],
    [{ localStorage: cache({ scopes: ['Mail.Read'] }) }, 'microsoft-token-missing', 'RECIPE_DOM_FALLBACK_PENDING']
  ]) {
    for (const slug of ['get_current_user', 'get_drive']) assert.equal((await refuses(open(() => user, options), slug, {}, reason, 0)).code, code);
  }
  const filesOnly = { localStorage: cache({ scopes: ['Files.Read'] }) };
  await refuses(open(() => user, filesOnly), 'get_current_user', {}, 'microsoft-token-missing', 0);
  // Each kind of account has its own token for the Office lists.
  for (const [options, reason] of [[{ users: [eve], active: eve, office: 'https://api.office.net/.default' }, 'microsoft-token-missing'],
    [{ users: [eve], active: eve, life: 5 }, 'microsoft-token-expired'], [{ life: 5 }, 'microsoft-token-expired'], [{ office: 'https://api.office.net/Other' }, 'microsoft-token-missing']]) {
    for (const [slug] of officeLists) await refuses(open(() => user, { localStorage: cache(options) }), slug, {}, reason, 0);
  }
});

test('A signed-out start counts only until Word signs in', async () => {
  const user = { json: { id: 'ada-oid', displayName: 'Ada', mail: 'ada@fixture.example' } };
  const start = options => open(() => user, { shown: { experience: 'signedOut' }, ...options });
  const back = { referrer: word + '/auth.html' };
  // The cache holds an account in every case, because another tab can sign in and a sign-out can leave it there.
  for (const options of [{ url: word + '/en-us' }, { url: word + '/sr-cyrl-rs/' }, { url: word + '/?wdOrigin=x' }, { url: word + '/?landingSignOut=1' },
    { ...back, type: 'reload' }, { referrer: 'https://login.example/auth.html' }]) {
    await refuses(start(options), 'get_current_user', {}, 'msword-signed-out', 0);
  }
  // Word removes the names and the answer from the address when it signs in.
  for (const loaded of [word + '/?login_hint=x', word + '/en-us?wdOrigin=x&adpLoginHint=y', word + '/en-us?prompt=none', word + '/#code=fixture-spa-code&state=x', word + '/?state=x', documentUrl, word + '/open']) {
    for (const url of [loaded.split('#')[0], word + '/']) {
      assert.equal((await start({ url, loaded }).invoke('msword.get_current_user')).result.success, true, url + ' loaded as ' + loaded);
    }
  }
  // Its own sign-in returns through /auth.html to an address without a trace.
  assert.equal((await start({ ...back, url: word + '/en-us/?wdOrigin=x' }).invoke('msword.get_current_user')).result.success, true);
  await refuses(start({ ...back, localStorage: {} }), 'get_current_user', {}, 'microsoft-signed-out', 0);
});

test('Arguments are checked before a request', async () => {
  const page = open(() => ({ json: rawItem }));
  for (const [slug, args] of [['get_item', {}], ['get_item', { item_id: '' }], ['get_item', { item_id: '../me' }], ['list_children', { item_id: 'a/b' }],
    ['get_file_content', { item_id: 'a b' }], ['list_versions', { item_id: 'x?y' }], ['list_permissions', { item_id: '.' }], ['list_children', { top: 201 }],
    ['search_files', { query: '' }], ['list_recent_documents', { limit: 0 }], ['list_shared_with_me', { top: 51 }]]) {
    for (const tier of ['T1a', 'T1b']) {
      const { result, requests } = await page.run('msword.' + slug, args, { tier });
      assert.equal(result.code, 'RECIPE_SCHEMA_INVALID', slug + ' ' + JSON.stringify(args));
      assert.equal(requests.length, 0);
    }
  }
});

test('Unusable responses are refused', async () => {
  const id = { item_id: 'ITEM!1' };
  // The service has answered like this when it had no recent documents.
  const emptyReply = { response_code: 1, delta_token: 'x', diagnostics_data: { http_status_code: 200 } };
  const upper = await open(() => ({ json: { ...rawItem, id: 'item!1' } })).invoke('msword.get_item', id);
  assert.equal(upper.result.data.item.id, 'item!1');
  for (const [slug, args, json, reason = 'msword-response-shape-mismatch'] of [
    ['get_item', id, { ...rawItem, id: 'ITEM!2' }, 'msword-item-mismatch'],
    ['get_item', id, { ...rawItem, error: { code: 'itemNotFound' } }],
    ['get_item', id, []],
    ['get_drive', {}, { name: 'OneDrive' }],
    ['get_current_user', {}, { displayName: 'Ada' }],
    ['list_children', {}, {}],
    ['list_children', {}, { value: [rawItem, null] }],
    ['list_versions', id, { value: [{ size: 1 }] }],
    ['list_permissions', id, { value: {} }],
    ['search_files', { query: 'x' }, { error: { code: 'invalidRequest' }, value: [] }],
    ['list_recent_documents', {}, { response_code: 1, delta_token: 'x' }],
    ['list_recent_documents', {}, { ...emptyReply, response_code: 0 }],
    ['list_recent_documents', {}, { ...emptyReply, diagnostics_data: { http_status_code: 429 } }],
    ['list_recent_documents', {}, { ...emptyReply, error_data: { retry_after_ms: 1000 } }],
    ['list_recent_documents', {}, { response_code: 12, error_data: { message: 'Unauthorized' }, documents: { items: [] } }],
    ['list_recent_documents', {}, { documents: { items: [{ title: '', extension: 'docx' }] } }],
    ['list_shared_with_me', {}, {}],
    ['list_shared_with_me', {}, emptyReply],
    ['list_shared_with_me', {}, { shared_documents: [{ ItemId: 'ITEM!2' }] }]
  ]) await refuses(open(listed({ json })), slug, args, reason, slug === 'list_recent_documents' || slug === 'list_shared_with_me' ? 2 : 1);
  for (const [slug, args, list] of [['list_children', {}, { value: [] }], ['list_recent_documents', {}, { documents: { items: [] } }], ['list_recent_documents', {}, emptyReply], ['list_shared_with_me', {}, { shared_documents: [] }]]) {
    assert.deepEqual((await open(listed({ json: list })).invoke('msword.' + slug, args)).result.data, { items: [], has_more: false });
  }
  for (const status of [404, 410]) {
    for (const slug of ['get_item', 'list_children', 'list_versions', 'list_permissions', 'get_file_content']) {
      await refuses(open(() => ({ status })), slug, id, 'msword-item-not-found', 1);
    }
  }
  for (const [slug] of officeLists) {
    await refuses(open(listed({ status: 400 })), slug, {}, 'msword-office-list-refused', 2);
    await refuses(open(listed({ status: 404 })), slug, {}, 'http-404', 2);
  }
});

test('Only Word and SharePoint tabs can start a read', async () => {
  const onSite = await open(() => ({ json: rawItem }), { url: site + '/personal/ada' }).invoke('msword.get_item', { item_id: 'ITEM!1' });
  assert.equal(onSite.result.success, true);
  for (const [slug, url] of [['get_drive', 'https://fixture.sharepoint.com.example/'], ['get_drive', 'https://a.b.sharepoint.com/'], ['list_recent_documents', site + '/'], ['list_shared_with_me', site + '/']]) {
    const { result, requests } = await open(() => ({ json: {} }), { url }).invoke('msword.' + slug, {});
    assert.equal(result.code, 'RECIPE_ORIGIN_MISMATCH');
    assert.equal(requests.length, 0);
  }
});
