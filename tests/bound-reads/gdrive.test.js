'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');
const { createBoundReadPage } = require('../helpers/bound-read-harness.js');

const home = 'https://drive.google.com/drive/my-drive';
const api = 'https://clients6.google.com/drive/v3';
const session = 'fixture-sapisid';
const key = 'AIzaSyD_InbmSFufIEps5UAt2NmB_3LvBH3Sz_8';
const fileFields = 'kind,id,name,mimeType,modifiedTime,createdTime,size,parents,trashed,starred,shared,webViewLink,iconLink,description,'
  + 'owners(displayName,emailAddress),lastModifyingUser(displayName,emailAddress)';
const listFields = `kind,nextPageToken,files(${fileFields})`;
const shared = { supportsAllDrives: 'true', includeItemsFromAllDrives: 'true' };
const ada = 'ada@fixture.example';
const ben = 'ben@fixture.example';

// Follows gapi.client.request in Google's public client library: undefined parameters are left out, a status outside
// 2xx rejects, and a failed connection rejects without a status. The harness records its requests.
function googleClient() {
  const settle = async sent => {
    const response = await sent.catch(() => null);
    if (!response) throw { status: null, result: { error: { code: -1, message: 'A network error occurred' } } };
    const body = await response.text();
    let result;
    try { result = JSON.parse(body); } catch { /* The library then has no result. */ }
    const answer = { status: response.status, result, body, headers: {} };
    if (response.status > 299) throw answer;
    return answer;
  };
  return {
    client: { request({ method, root, path, params, headers, authType }) {
      assert.equal(authType, '1p');
      const query = new URLSearchParams(Object.entries(params).filter(([, value]) => value !== undefined));
      const promise = settle(globalThis.fetch(root + path + '?' + query, { method, headers: { ...headers, Authorization: 'SAPISIDHASH ' + session } }));
      return { then: (done, failed) => promise.then(done, failed) };
    } }
  };
}

// The account record of Drive's bootstrap script: number, user ID, email, locale and a flag for a visitor.
const record = (number, email) => [number, 'user-' + email, email, 'en-US'];
const visitor = [null, null, null, 'en-US', 1];
const accountCheck = { method: 'GET', route: api + '/about', account: '0', query: { fields: 'kind,user(emailAddress)' } };

// account is the record in the page. accounts holds the emails that Google's sessions have by number at request time.
function drivePage({ account = record(0, ada), accounts = { 0: ada }, html, globals, respond, ...options } = {}) {
  const config = Array(36).fill(null).with(35, account);
  const bootstrap = [[...Array(9).fill(null), config]];
  return createBoundReadPage({ app: 'gdrive', url: home, cookies: 'NID=1; SAPISID=' + session, secrets: [session],
    html: html ?? `<script>_DRIVE_global = {};</script><script nonce="fixture">__initData = ${JSON.stringify(bootstrap)};</script>`,
    // Drive's own code has replaced the nested arrays of the global.
    globals: { gapi: googleClient(), __initData: [{ na: bootstrap[0] }], ...globals },
    respond: request => sent(request).query.fields === accountCheck.query.fields
      ? { json: { kind: 'drive#about', user: { emailAddress: accounts[request.headers['X-Goog-AuthUser']] } } } : respond?.(request),
    ...options });
}

function sent({ url, method, headers }) {
  const { origin, pathname, searchParams } = new URL(url);
  const { key: sentKey, ...query } = Object.fromEntries(searchParams);
  assert.equal(sentKey, key);
  return { method, route: origin + pathname, account: headers['X-Goog-AuthUser'], query };
}

const quota = { limit: '16106127360', usage: '2048', usageInDrive: '1024', usageInDriveTrash: '512' };
const storage_quota = { limit: '16106127360', usage: '2048', usage_in_drive: '1024', usage_in_drive_trash: '512' };
const file = { kind: 'drive#file', id: 'file_1-A', name: 'Fixture plan', mimeType: 'application/pdf', modifiedTime: '2026-12-01T10:00:00.000Z',
  createdTime: '2026-11-01T10:00:00.000Z', size: '2048', parents: ['folder_1'], trashed: false, starred: true, shared: true,
  webViewLink: 'https://drive.google.com/file/d/file_1-A/view', iconLink: 'https://icons.example/pdf.png', description: 'Draft',
  owners: [{ displayName: 'Ada Fixture', emailAddress: 'ada@fixture.example' }], lastModifyingUser: { displayName: 'Ben Fixture', emailAddress: 'ben@fixture.example' } };
const mappedFile = { id: 'file_1-A', name: 'Fixture plan', mime_type: 'application/pdf', modified_time: '2026-12-01T10:00:00.000Z',
  created_time: '2026-11-01T10:00:00.000Z', size: '2048', parents: ['folder_1'], trashed: false, starred: true, shared: true,
  web_view_link: 'https://drive.google.com/file/d/file_1-A/view', icon_link: 'https://icons.example/pdf.png', description: 'Draft',
  owners: [{ display_name: 'Ada Fixture', email: 'ada@fixture.example' }], last_modifying_user: { display_name: 'Ben Fixture', email: 'ben@fixture.example' } };
// Drive leaves out what an item does not have, as for a folder in a shared drive.
const folder = { kind: 'drive#file', id: 'folder_1', name: 'Fixture folder', mimeType: 'application/vnd.google-apps.folder' };
const mappedFolder = { id: 'folder_1', name: 'Fixture folder', mime_type: 'application/vnd.google-apps.folder', modified_time: '', created_time: '',
  size: '', parents: [], trashed: false, starred: false, shared: false, web_view_link: '', icon_link: '', description: null, owners: [],
  last_modifying_user: { display_name: '', email: '' } };
const fileList = { kind: 'drive#fileList', nextPageToken: 'next-files', files: [file, folder] };
const permissions = [{ id: '1', type: 'user', role: 'owner', emailAddress: 'ada@fixture.example', displayName: 'Ada Fixture' },
  { id: 'anyoneWithLink', type: 'anyone', role: 'reader' }, { id: '9k', type: 'domain', role: 'reader', displayName: 'Fixture', domain: 'fixture.example' }];

const reads = {
  'gdrive.get_current_user': { args: {}, path: '/about', query: { fields: 'kind,user(displayName,emailAddress,permissionId,photoLink),storageQuota' },
    json: { kind: 'drive#about', user: { displayName: 'Ada Fixture', emailAddress: ada, permissionId: '7', photoLink: 'https://photos.example/a' }, storageQuota: quota },
    data: { user: { display_name: 'Ada Fixture', email: 'ada@fixture.example', permission_id: '7', photo_link: 'https://photos.example/a' }, storage_quota } },
  'gdrive.get_storage_quota': { args: {}, path: '/about', query: { fields: 'kind,user(emailAddress),storageQuota' },
    json: { kind: 'drive#about', user: { emailAddress: ada }, storageQuota: quota }, data: { storage_quota } },
  'gdrive.get_file': { args: { file_id: 'file_1-A' }, path: '/files/file_1-A', query: { fields: fileFields, supportsAllDrives: 'true' }, json: file, data: { file: mappedFile } },
  'gdrive.list_files': { args: {}, path: '/files',
    query: { q: "'root' in parents and trashed = false", pageSize: '50', orderBy: 'modifiedTime desc', fields: listFields, ...shared },
    json: fileList, data: { files: [mappedFile, mappedFolder], next_page_token: 'next-files' } },
  'gdrive.search_files': { args: { query: 'plan' }, path: '/files', query: { q: "fullText contains 'plan' and trashed = false", pageSize: '20', fields: listFields, ...shared },
    json: fileList, data: { files: [mappedFile, mappedFolder], next_page_token: 'next-files' } },
  'gdrive.list_permissions': { args: { file_id: 'file_1-A' }, path: '/files/file_1-A/permissions',
    query: { fields: 'kind,nextPageToken,permissions(id,type,role,emailAddress,displayName,domain)', pageSize: '100', supportsAllDrives: 'true' },
    json: { kind: 'drive#permissionList', permissions },
    data: { permissions: [{ id: '1', type: 'user', role: 'owner', email: 'ada@fixture.example', display_name: 'Ada Fixture', domain: '' },
      { id: 'anyoneWithLink', type: 'anyone', role: 'reader', email: '', display_name: '', domain: '' },
      { id: '9k', type: 'domain', role: 'reader', email: '', display_name: 'Fixture', domain: 'fixture.example' }] } }
};

test('every read sends its declared request through the page client and returns the mapped fields', async () => {
  for (const [slug, { args, path, query, json, data }] of Object.entries(reads)) {
    const page = drivePage({ respond: () => ({ json }) });
    const { result, requests } = await page.checkGuards(slug, args);
    assert.deepEqual(result, { success: true, status: 200, data, tier: 'T1b' }, slug);
    assert.deepEqual(requests.map(sent), [...(path === '/about' ? [] : [accountCheck]), { method: 'GET', route: api + path, account: '0', query }], slug);
    // The client sends from its own frame, so the harness does not count these as page requests.
    const moved = await page.run(slug, args, { pageUrl: 'https://unrelated.example/' });
    assert.deepEqual([moved.result.code, moved.requests], ['RECIPE_ORIGIN_MISMATCH', []], slug);
  }
});

test('list and search arguments become one escaped Drive query', async () => {
  const cases = [
    ['gdrive.list_files', { parent_id: 'folder_1', page_size: 1000, page_token: 'next-files', order_by: 'name', include_trashed: true },
      { q: "'folder_1' in parents", pageSize: '1000', pageToken: 'next-files', orderBy: 'name', fields: listFields, ...shared }],
    ['gdrive.search_files', { query: "O'Brien \\ x' or trashed = true", mime_type: "text/plain' or 'a", page_size: 5, page_token: 'next-files' },
      { q: "fullText contains 'O\\'Brien \\\\ x\\' or trashed = true' and mimeType = 'text/plain\\' or \\'a' and trashed = false",
        pageSize: '5', pageToken: 'next-files', fields: listFields, ...shared }],
    ['gdrive.search_files', { query: 'plan', include_trashed: true }, { q: "fullText contains 'plan'", pageSize: '20', fields: listFields, ...shared }]
  ];
  const page = drivePage({ respond: () => ({ json: { kind: 'drive#fileList' } }) });
  for (const [slug, args, query] of cases) {
    const { result, requests } = await page.invoke(slug, args);
    assert.deepEqual(result.data, { files: [], next_page_token: '' });
    assert.deepEqual(requests.map(sent).map(request => request.query), [accountCheck.query, query]);
  }
  // The router sends a call with an empty optional string to the handler tier.
  const blank = await page.run('gdrive.list_files', { parent_id: '', page_token: '', order_by: '' });
  assert.equal(blank.result.success, true);
  assert.deepEqual(blank.requests.map(sent).map(request => request.query), [accountCheck.query, reads['gdrive.list_files'].query]);
});

test('list_permissions reads every page and refuses a list that does not end', async () => {
  const slug = 'gdrive.list_permissions';
  const { args, data } = reads[slug];
  const paged = drivePage({ respond: ({ url }) => {
    const token = new URL(url).searchParams.get('pageToken');
    return { json: { kind: 'drive#permissionList', ...(token ? { permissions: permissions.slice(1) } : { nextPageToken: 'page-2', permissions: [permissions[0]] }) } };
  } });
  const { result, requests } = await paged.invoke(slug, args);
  assert.deepEqual(result.data, data);
  assert.deepEqual(requests.slice(1).map(sent).map(({ query }) => query.pageToken), [undefined, 'page-2']);
  const endless = await drivePage({ respond: () => ({ json: { kind: 'drive#permissionList', nextPageToken: 'again', permissions } }) }).invoke(slug, args);
  assert.deepEqual([endless.result.reason, endless.result.data, endless.requests.length], ['gdrive-permissions-incomplete', undefined, 21]);
});

test('every request names the account that the page was built for', async () => {
  const { args, json } = reads['gdrive.list_files'];
  const accounts = { 0: ben, 1: ada, 12: ada };
  // The address of a folder can leave out the number. Drive reads an absent number in the record as 0.
  const shown = [['0', { account: record(0, ada) }], ['0', { account: record(null, ada) }], ['0', { account: record(0, 'Ada@Fixture.example') }],
    ['1', { account: record(1, ada), accounts }], ['12', { account: record(12, ada), accounts, url: 'https://drive.google.com/drive/u/12/home' }]];
  for (const [number, options] of shown) {
    const { result, requests } = await drivePage({ respond: () => ({ json }), ...options }).invoke('gdrive.list_files', args);
    assert.equal(result.success, true, JSON.stringify([options, result]));
    assert.deepEqual(requests.map(sent).map(request => request.account), [number, number]);
  }
});

test('an answer from another account than the one on the page is refused', async () => {
  // The number of this tab now belongs to Ben.
  for (const [slug, { args, json }] of Object.entries(reads)) {
    const answer = json.user ? { ...json, user: { ...json.user, emailAddress: ben } } : json;
    const { result, requests } = await drivePage({ accounts: { 0: ben }, respond: () => ({ json: answer }) }).invoke(slug, args);
    assert.deepEqual([result.code, result.reason, result.data, requests.length], ['RECIPE_DOM_FALLBACK_PENDING', 'gdrive-account-mismatch', undefined, 1], slug);
  }
});

test('a page without an account, a client or a valid ID sends nothing', async () => {
  const refused = [
    ['gdrive.get_current_user', {}, { cookies: 'NID=1; NOTSAPISID=' + session }, 'RECIPE_LOGGED_OUT', 'gdrive-signed-out'],
    ['gdrive.get_current_user', {}, { account: visitor }, 'RECIPE_LOGGED_OUT', 'gdrive-signed-out'],
    ['gdrive.get_current_user', {}, { account: record(0, null) }, 'RECIPE_DOM_FALLBACK_PENDING', 'gdrive-account-unknown'],
    ['gdrive.get_current_user', {}, { html: '<script>__initData = [[]];</script>' }, 'RECIPE_DOM_FALLBACK_PENDING', 'gdrive-account-unknown'],
    ['gdrive.get_current_user', {}, { html: '<main>Loading</main>' }, 'RECIPE_DOM_FALLBACK_PENDING', 'gdrive-account-unknown'],
    ['gdrive.get_current_user', {}, { globals: { gapi: undefined } }, 'RECIPE_DOM_FALLBACK_PENDING', 'gdrive-api-client-unavailable'],
    ['gdrive.get_current_user', {}, { globals: { gapi: { load() {} } } }, 'RECIPE_DOM_FALLBACK_PENDING', 'gdrive-api-client-unavailable'],
    ...['', '..', 'a/b', 'a?b'].flatMap(id => ['get_file', 'list_permissions'].map(name => ['gdrive.' + name, { file_id: id }, {}, 'RECIPE_SCHEMA_INVALID', 'invalid-gdrive-file-id'])),
    ['gdrive.list_files', { parent_id: "x' in parents or 'y" }, {}, 'RECIPE_SCHEMA_INVALID', 'invalid-gdrive-file-id']
  ];
  for (const [slug, args, options, code, reason] of refused) {
    const { result, requests } = await drivePage(options).invoke(slug, args);
    assert.deepEqual([result.code, result.reason, requests], [code, reason, []], slug + JSON.stringify([args, options]));
  }
  for (const cookies of ['__Secure-1PAPISID=', '__Secure-3PAPISID=']) {
    const { result } = await drivePage({ cookies: cookies + session, respond: () => ({ json: reads['gdrive.get_current_user'].json }) }).invoke('gdrive.get_current_user');
    assert.equal(result.success, true);
  }
});

test('failed and mismatched answers never become a result', async () => {
  const fileRead = reads['gdrive.get_file'];
  const failures = [
    ...[404, 410].map(status => ['gdrive.get_file', { status, json: { error: { code: status, message: 'File not found: file_1-A.' } } }, 'RECIPE_DOM_FALLBACK_PENDING', 'gdrive-file-not-found']),
    ['gdrive.list_permissions', { status: 403, json: { error: { code: 403 } } }, 'RECIPE_FORBIDDEN'],
    ['gdrive.search_files', { status: 429 }, 'RECIPE_RATE_LIMITED'],
    ['gdrive.get_file', { json: { error: { code: 401 } } }, 'RECIPE_DOM_FALLBACK_PENDING', 'gdrive-response-shape'],
    ['gdrive.list_files', { json: {} }, 'RECIPE_DOM_FALLBACK_PENDING', 'gdrive-response-shape'],
    ['gdrive.list_files', { json: file }, 'RECIPE_DOM_FALLBACK_PENDING', 'gdrive-response-shape'],
    ['gdrive.get_file', { json: { ...file, id: 'file_2' } }, 'RECIPE_DOM_FALLBACK_PENDING', 'gdrive-response-mismatch'],
    ['gdrive.get_file', { json: { kind: 'drive#file' } }, 'RECIPE_DOM_FALLBACK_PENDING', 'gdrive-response-mismatch'],
    ['gdrive.list_files', { json: { kind: 'drive#fileList', files: [file, null] } }, 'RECIPE_DOM_FALLBACK_PENDING', 'gdrive-response-mismatch'],
    ['gdrive.search_files', { json: { kind: 'drive#fileList', files: { 0: file } } }, 'RECIPE_DOM_FALLBACK_PENDING', 'gdrive-response-mismatch'],
    ['gdrive.list_permissions', { json: { kind: 'drive#permissionList', permissions: [{ role: 'owner' }] } }, 'RECIPE_DOM_FALLBACK_PENDING', 'gdrive-response-mismatch'],
    ['gdrive.get_current_user', { json: { kind: 'drive#about', storageQuota: quota } }, 'RECIPE_DOM_FALLBACK_PENDING', 'gdrive-account-mismatch'],
    ['gdrive.get_current_user', { json: { kind: 'drive#about', user: { emailAddress: ada }, storageQuota: quota } }, 'RECIPE_DOM_FALLBACK_PENDING', 'gdrive-response-mismatch'],
    ...['get_current_user', 'get_storage_quota'].map(name => ['gdrive.' + name, { json: { kind: 'drive#about', user: reads['gdrive.get_current_user'].json.user } }, 'RECIPE_DOM_FALLBACK_PENDING', 'gdrive-response-mismatch'])
  ];
  for (const [slug, fixture, code, reason] of failures) {
    const { result } = await drivePage({ respond: () => fixture }).invoke(slug, reads[slug].args);
    assert.deepEqual([result.code, result.data], [code, undefined], slug + JSON.stringify(fixture));
    if (reason) assert.equal(result.reason, reason);
  }
  // Only an answer about a named file or folder can say that it is missing. /about is the first request of every read.
  const missing = { 404: 'RECIPE_HTTP_NOT_FOUND', 410: 'RECIPE_ENDPOINT_RETIRED' };
  for (const [status, code] of Object.entries(missing)) {
    const gone = { status: Number(status), json: { error: { code: Number(status) } } };
    for (const [slug, { args }] of Object.entries(reads)) {
      const { result, requests } = await drivePage().invoke(slug, args, { respond: () => gone });
      assert.deepEqual([result.code, result.data, requests.length], [code, undefined, 1], slug);
    }
    const search = await drivePage({ respond: () => gone }).invoke('gdrive.search_files', { query: 'plan' });
    assert.deepEqual([search.result.code, search.requests.length], [code, 2]);
    const parent = await drivePage({ respond: () => gone }).invoke('gdrive.list_files', { parent_id: 'folder_1' });
    assert.deepEqual([parent.result.code, parent.result.reason], ['RECIPE_DOM_FALLBACK_PENDING', 'gdrive-file-not-found']);
  }
  const offline = await drivePage().invoke('gdrive.get_file', fileRead.args, { respond: () => undefined, allowUnexpected: true });
  assert.deepEqual([offline.result.code, offline.result.reason], ['RECIPE_NETWORK_ERROR', 'gdrive-request-failed']);
  const hurried = { setTimeout: (done, _delay, value) => setTimeout(done, 0, value) };
  const late = await drivePage({ globals: hurried, respond: () => new Promise(() => {}) }).invoke('gdrive.get_file', fileRead.args);
  assert.deepEqual([late.result.code, late.result.reason], ['RECIPE_TIMEOUT', 'gdrive-request-timeout']);
  // "root" names the My Drive folder, which has an ID of its own.
  const root = await drivePage({ respond: () => ({ json: folder }) }).invoke('gdrive.get_file', { file_id: 'root' });
  assert.deepEqual(root.result.data, { file: mappedFolder });
});
