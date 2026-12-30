'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');
const { createBoundReadPage } = require('../helpers/bound-read-harness.js');

const origin = 'https://onenote.cloud.microsoft';
const graph = 'https://graph.microsoft.com';
const me = graph + '/v1.0/me';
// The app ID in the script that OneNote serves. It covers work and personal accounts.
const app = '2821b473-fe24-4c86-ba16-62834d6e80c3';
const spaCode = 'fixture-spa-code';

const account = (letter, name) => {
  const oid = letter.repeat(8) + '-0000-4000-8000-000000000000';
  return { oid, home: oid + '.' + 't'.repeat(8), tenant: 't'.repeat(8), name, token: 'fixture-token-' + letter };
};
const [ada, ben] = [account('a', 'ada@fixture.example'), account('b', 'ben@fixture.example')];
const everyScope = 'openid profile ' + graph + '/User.Read ' + graph + '/Notes.Create';

// The plain cache of msal-browser for one app. tokens lists { owner, scope, seconds left }.
function cache({ users = [ada], active, tokens = users.map(owner => ({ owner })) } = {}) {
  const owned = (owner, more) => ({ homeAccountId: owner.home, environment: 'login.windows.net', realm: owner.tenant, ...more });
  const store = {
    'msal.account.keys': users.map(owner => 'account-' + owner.oid),
    ['msal.token.keys.' + app]: { idToken: users.map(owner => 'id-' + owner.oid), accessToken: tokens.map((_token, index) => 'access-' + index), refreshToken: [] }
  };
  for (const owner of users) {
    const claims = Buffer.from(JSON.stringify({ oid: owner.oid, preferred_username: owner.name })).toString('base64url');
    store['account-' + owner.oid] = owned(owner, { localAccountId: owner.oid, username: owner.name });
    store['id-' + owner.oid] = owned(owner, { credentialType: 'IdToken', clientId: app, secret: 'e30.' + claims + '.fixture' });
  }
  tokens.forEach(({ owner, scope = everyScope, seconds = 3600 }, index) => {
    store['access-' + index] = owned(owner, { credentialType: 'AccessToken', tokenType: 'Bearer', clientId: app, secret: owner.token, target: scope,
      cachedAt: String(Math.floor(Date.now() / 1000) - 60), expiresOn: String(Math.floor(Date.now() / 1000) + seconds) });
  });
  if (active) {
    store[`msal.${app}.active-account-filters`] = { homeAccountId: active.home, localAccountId: active.oid, tenantId: active.tenant };
  }
  return store;
}

// The element that OneNote serves in every page. It is empty when the server knows no session.
const bootstrap = state => `<script id="ahp-auth-bootstrap" type="application/json" data-version="1">${state ? JSON.stringify(state) : ''}</script>`;
const shownFor = owner => bootstrap({ version: 1, experience: 'authenticated', account: { homeAccountId: owner.home, loginHint: owner.name }, spaCode, spaCodeClientId: app });

// OneNote can name the account in this second element instead. It ignores the case of these IDs.
const startupFor = (owner, tenant = owner.tenant) => bootstrap() + `<script id="ahp-startup-context" type="application/json" data-version="1">${JSON.stringify({
  version: 1, issuedAtMs: 1, homeAccountId: owner.home.toUpperCase(), userId: owner.oid, tenantId: tenant.toUpperCase() })}</script>`;

const signedOut = bootstrap({ version: 1, experience: 'signedOut' });

// The page changes its address after it loads. Chrome keeps the loaded one in the navigation entry.
function openPage({ html = bootstrap(), localStorage = cache(), respond, path = '/en-us/', loaded = path } = {}) {
  const performance = { getEntriesByType: type => type === 'navigation' ? [{ name: origin + loaded }] : [] };
  return createBoundReadPage({ app: 'onenote', url: origin + path, html, localStorage, respond, isolatedGlobals: { performance }, secrets: [ada.token, ben.token, spaCode] });
}

const person = (id, displayName) => ({ user: { id, displayName } });
const times = { createdDateTime: '2026-06-30T00:00:00Z', lastModifiedDateTime: '2026-07-01T02:00:00Z' };
const authors = { createdBy: person('creator-1', 'Creator'), lastModifiedBy: person('editor-1', 'Editor') };
const shared = { created_at: '2026-06-30T00:00:00Z', last_modified_at: '2026-07-01T02:00:00Z',
  created_by: { id: 'creator-1', display_name: 'Creator' }, last_modified_by: { id: 'editor-1', display_name: 'Editor' } };
const links = name => ({ oneNoteClientUrl: { href: 'onenote:https://notes.fixture.example/' + name }, oneNoteWebUrl: { href: 'https://notes.fixture.example/' + name } });

const notebookId = '1-e13f257d-78c6-46cf-ae8c-13686517ac5f';
// Personal notebooks have an exclamation mark in their ID.
const personalId = '0-FIXTURE!123';
const sectionId = '1-0bc35248-e4e2-4759-ad85-89407bceccfe';
const groupId = '1-0b13154b-d92d-46c3-b18b-838c4c9fb88d';
const parentNotebook = { id: notebookId, displayName: 'Engineering', self: `${me}/onenote/notebooks/${notebookId}` };

const notebook = { ...times, ...authors, id: notebookId, self: parentNotebook.self, displayName: 'Engineering', isDefault: true, isShared: true, userRole: 'Owner',
  sectionsUrl: parentNotebook.self + '/sections', sectionGroupsUrl: parentNotebook.self + '/sectionGroups', links: links('engineering') };
const notebookOut = { ...shared, id: notebookId, display_name: 'Engineering', is_default: true, is_shared: true, user_role: 'Owner',
  sections_url: notebook.sectionsUrl, section_groups_url: notebook.sectionGroupsUrl, web_url: 'https://notes.fixture.example/engineering' };
const section = { ...times, ...authors, id: sectionId, displayName: 'Planning', isDefault: true, links: links('planning'),
  pagesUrl: `${me}/onenote/sections/${sectionId}/pages`, parentNotebook, parentSectionGroup: null };
const sectionOut = { ...shared, id: sectionId, display_name: 'Planning', is_default: true, pages_url: section.pagesUrl,
  parent_notebook_id: notebookId, parent_notebook_name: 'Engineering' };
const group = { ...times, ...authors, id: groupId, displayName: 'Archive', parentNotebook, parentSectionGroup: null,
  sectionsUrl: `${me}/onenote/sectionGroups/${groupId}/sections`, sectionGroupsUrl: `${me}/onenote/sectionGroups/${groupId}/sectionGroups` };
const groupOut = { ...shared, id: groupId, display_name: 'Archive', sections_url: group.sectionsUrl, section_groups_url: group.sectionGroupsUrl,
  parent_notebook_id: notebookId, parent_notebook_name: 'Engineering' };
const recent = { displayName: 'Team notes', lastAccessedTime: '2026-07-02T03:00:00Z', sourceService: 'OneDriveForBusiness', links: links('team') };
const recentOut = { display_name: 'Team notes', last_accessed_time: '2026-07-02T03:00:00Z', source_service: 'OneDriveForBusiness', web_url: 'https://notes.fixture.example/team' };
const user = { id: ada.oid, displayName: 'Ada Fixture', mail: 'ada.fixture@mail.example', userPrincipalName: ada.name, givenName: 'Ada', surname: 'Fixture', preferredLanguage: 'en-US' };

const recentPath = value => `/onenote/notebooks/getRecentNotebooks(includePersonalNotebooks=${value})`;
const sorted = (sort, top) => `/onenote/notebooks?$orderby=${sort}&$top=${top}`;

// Slug, arguments, path below /me, response body, result.
const reads = [
  ['get_current_user', {}, '?$select=id,displayName,mail,userPrincipalName,givenName,surname,preferredLanguage', { '@odata.context': 'context', ...user },
    { user: { id: ada.oid, display_name: 'Ada Fixture', email: user.mail, given_name: 'Ada', surname: 'Fixture', preferred_language: 'en-US' } }],
  ['list_notebooks', {}, sorted('lastModifiedDateTime%20desc', 20), { value: [notebook] }, { notebooks: [notebookOut], has_more: false }],
  ['get_notebook', { notebook_id: notebookId }, '/onenote/notebooks/' + notebookId, notebook, { notebook: notebookOut }],
  ['get_recent_notebooks', {}, recentPath(true), { value: [recent] }, { notebooks: [recentOut] }],
  ['list_sections', {}, '/onenote/sections?$top=20', { value: [section] }, { sections: [sectionOut], has_more: false }],
  ['get_section', { section_id: sectionId }, '/onenote/sections/' + sectionId, section, { section: sectionOut }],
  ['list_section_groups', {}, '/onenote/sectionGroups?$top=20', { value: [group] }, { section_groups: [groupOut], has_more: false }],
  ['get_section_group', { section_group_id: groupId }, '/onenote/sectionGroups/' + groupId, group, { section_group: groupOut }]
];
const byAction = Object.fromEntries(reads.map(read => [read[0], read]));

test('each read sends one Graph request for the active account and projects its answer', async () => {
  for (const [action, args, path, json, data] of reads) {
    const page = openPage({ respond: () => ({ json }) });
    const { result, requests } = await page.checkGuards('onenote.' + action, args);
    assert.deepEqual(result.data, data, action);
    assert.deepEqual(requests, [{ source: 'page', url: me + path, method: 'GET', body: null, credentials: 'omit', mode: 'cors', redirect: 'manual',
      headers: { Accept: 'application/json', Authorization: 'Bearer ' + ada.token } }], action);
  }
});

test('a missing mail address becomes the sign-in name, and a missing flag is false', async () => {
  const cases = [
    ['get_current_user', { mail: null }, { email: ada.name }],
    ['get_notebook', { isDefault: false, isShared: undefined }, { is_default: false, is_shared: false }],
    ['get_section', { isDefault: undefined }, { is_default: false }]
  ];
  for (const [action, change, expected] of cases) {
    const [, args, , json, data] = byAction[action];
    const [[key, row]] = Object.entries(data);
    const { result } = await openPage({ respond: () => ({ json: { ...json, ...change } }) }).invoke('onenote.' + action, args);
    assert.deepEqual(result.data, { [key]: { ...row, ...expected } });
  }
});

test('arguments shape the request and stay inside their place', async () => {
  const inside = '/onenote/notebooks/' + notebookId;
  const cases = [
    ['list_notebooks', { order_by: 'displayName, createdBy/user/displayName desc', top: 5 }, sorted('displayName%2C%20createdBy%2Fuser%2FdisplayName%20desc', 5), { value: [notebook] }],
    ['get_recent_notebooks', { include_personal: false }, recentPath(false), { value: [recent] }],
    ['list_sections', { notebook_id: notebookId, top: 3 }, inside + '/sections?$top=3', { value: [section] }],
    ['list_section_groups', { notebook_id: notebookId, top: 100 }, inside + '/sectionGroups?$top=100', { value: [group] }],
    ['get_notebook', { notebook_id: personalId }, '/onenote/notebooks/' + personalId, { ...notebook, id: personalId.toLowerCase() }],
    ['get_notebook', { notebook_id: 'a?b#c' }, '/onenote/notebooks/a%3Fb%23c', { ...notebook, id: 'a?b#c' }],
    ['list_sections', { notebook_id: 'a%2Fb' }, '/onenote/notebooks/a%252Fb/sections?$top=20', { value: [] }],
    ['list_section_groups', { notebook_id: 'a%2Fb' }, '/onenote/notebooks/a%252Fb/sectionGroups?$top=20', { value: [] }]
  ];
  for (const [action, args, path, json] of cases) {
    const { result, requests } = await openPage({ respond: () => ({ json }) }).invoke('onenote.' + action, args);
    assert.equal(result.success, true, JSON.stringify(result));
    assert.deepEqual(requests.map(request => request.url), [me + path]);
  }

  const invalid = [
    ['get_notebook', {}], ['get_notebook', { notebook_id: '' }], ['get_notebook', { notebook_id: '..' }],
    ['get_section', { section_id: sectionId + '/pages' }], ['get_section_group', { section_group_id: '1 2' }],
    ['list_sections', { notebook_id: '..' }], ['list_section_groups', { notebook_id: 'a/b' }],
    ['list_sections', { top: 0 }], ['list_section_groups', { top: 101 }], ['list_notebooks', { top: 1.5 }],
    ['list_notebooks', { order_by: 'displayName desc&$expand=sections' }], ['list_notebooks', { order_by: 'displayName upwards' }],
    ['get_recent_notebooks', { include_personal: 'no' }], ['get_current_user', { user_id: ben.oid }]
  ];
  const page = openPage({ respond: () => assert.fail('No request expected') });
  for (const [action, args] of invalid) {
    for (const tier of ['T1b', 'T1a']) {
      const { result, requests } = await page.run('onenote.' + action, args, { tier });
      assert.equal(result.code, 'RECIPE_SCHEMA_INVALID', action + JSON.stringify(args));
      assert.deepEqual(requests, []);
    }
  }
});

test('a list says when more rows can exist', async () => {
  const lists = { list_notebooks: notebook, list_sections: section, list_section_groups: group };
  for (const [action, row] of Object.entries(lists)) {
    for (const [args, json, more] of [
      [{ top: 2 }, { value: [row, row] }, true],
      [{ top: 3 }, { value: [row, row] }, false],
      [{ top: 3 }, { value: [row], '@odata.nextLink': me + '/onenote/next?$skip=1' }, true],
      [{}, { value: [] }, false]
    ]) {
      const { result } = await openPage({ respond: () => ({ json }) }).invoke('onenote.' + action, args);
      assert.equal(result.data.has_more, more, action);
      assert.ok(!JSON.stringify(result).includes('$skip'));
    }
  }
  // The limit on recent notebooks is not documented, so nothing says that they are complete.
  const { result } = await openPage({ respond: () => ({ json: { value: [recent], '@odata.nextLink': me + '/next' } }) }).invoke('onenote.get_recent_notebooks');
  assert.deepEqual(result.data, { notebooks: [recentOut], has_more: true });
});

test('the account of the selected page decides whose notes are read', async () => {
  const both = { users: [ada, ben] };
  const [action, args, , json] = byAction.list_notebooks;
  const answered = {
    'the marked account': [{ localStorage: cache({ ...both, active: ben }) }, ben],
    'the account that the server names': [{ localStorage: cache({ ...both, active: ben }), html: shownFor(ben) }, ben],
    'the account that only the second element names': [{ localStorage: cache({ ...both, active: ben }), html: startupFor(ben) }, ben],
    'the only account': [{ html: shownFor(ada) }, ada]
  };
  // Outside its start page, or with a sign-in hint or the state of a sign-in answer, the page ignores signedOut and signs in from the cache.
  for (const loaded of ['/en-us/notebooks', '/search', '/en-us/?login_hint=ada%40fixture.example', '/?adpLoginHint=opaque', '/en-us/?prompt=none',
    '/en-us/?state=fixture', '/en-us/#code=fixture&state=fixture']) {
    answered['signedOut on ' + loaded] = [{ html: signedOut, loaded }, ada];
  }
  for (const [name, [options, owner]] of Object.entries(answered)) {
    const { result, requests } = await openPage({ ...options, respond: () => ({ json }) }).invoke('onenote.' + action, args);
    assert.equal(result.success, true, name + JSON.stringify(result));
    assert.deepEqual(requests.map(request => request.headers.Authorization), ['Bearer ' + owner.token], name);
  }

  const notesOnly = [{ owner: ada, scope: graph + '/Notes.Create' }];
  const refused = [
    ['get_current_user', { localStorage: {} }, 'RECIPE_LOGGED_OUT', 'microsoft-signed-out'],
    ['list_notebooks', { localStorage: {} }, 'RECIPE_LOGGED_OUT', 'microsoft-signed-out'],
    // The server can render the signed-out page while an older sign-in is still cached.
    ...['/', '/en-us#main', '/sr-latn-rs/?wdOrigin=fixture'].map(loaded =>
      ['list_notebooks', { html: signedOut, path: '/en-us/notebooks', loaded }, 'RECIPE_LOGGED_OUT', 'onenote-signed-out']),
    ['list_notebooks', { localStorage: cache(both) }, 'RECIPE_DOM_FALLBACK_PENDING', 'microsoft-account-ambiguous'],
    // Another tab switched to Ben after this page had loaded for Ada.
    ['list_notebooks', { localStorage: cache({ ...both, active: ben }), html: shownFor(ada) }, 'RECIPE_DOM_FALLBACK_PENDING', 'onenote-account-mismatch'],
    ...['get_current_user', 'list_notebooks'].map(name =>
      [name, { localStorage: cache({ ...both, active: ben }), html: startupFor(ada) }, 'RECIPE_DOM_FALLBACK_PENDING', 'onenote-account-mismatch']),
    // As a guest in another tenant, the same person is another user.
    ['list_notebooks', { html: startupFor(ada, 'u'.repeat(8)) }, 'RECIPE_DOM_FALLBACK_PENDING', 'onenote-account-mismatch'],
    ['list_notebooks', { localStorage: cache({ ...both, active: ben, tokens: [{ owner: ada }] }) }, 'RECIPE_DOM_FALLBACK_PENDING', 'microsoft-token-missing'],
    ['list_notebooks', { localStorage: cache({ tokens: [{ owner: ada, scope: 'openid profile User.Read' }] }) }, 'RECIPE_DOM_FALLBACK_PENDING', 'microsoft-token-missing'],
    ['get_current_user', { localStorage: cache({ tokens: notesOnly }) }, 'RECIPE_DOM_FALLBACK_PENDING', 'microsoft-token-missing'],
    ['list_notebooks', { localStorage: cache({ tokens: [{ owner: ada, seconds: 30 }] }) }, 'RECIPE_DOM_FALLBACK_PENDING', 'microsoft-token-expired']
  ];
  for (const [name, options, code, reason] of refused) {
    const { result, requests } = await openPage({ ...options, respond: () => assert.fail('No request expected') }).invoke('onenote.' + name);
    assert.deepEqual([result.code, result.reason], [code, reason]);
    assert.deepEqual(requests, []);
  }
});

test('every permission that Graph documents is enough on its own', async () => {
  const documented = {
    get_current_user: ['User.Read', 'User.ReadWrite', 'User.Read.All', 'User.ReadWrite.All'],
    list_sections: ['Notes.Create', 'Notes.Read', 'Notes.ReadWrite', 'Notes.Read.All', 'Notes.ReadWrite.All']
  };
  for (const [action, scopes] of Object.entries(documented)) {
    for (const scope of scopes) {
      const localStorage = cache({ tokens: [{ owner: ada, scope: `${graph}/${scope}` }] });
      const { result } = await openPage({ localStorage, respond: () => ({ json: byAction[action][3] }) }).invoke('onenote.' + action);
      assert.equal(result.success, true, scope);
    }
  }
});

test('an answer that does not match the request is refused', async () => {
  const other = { id: '1-ffffffff-0000-4000-8000-000000000000' };
  const mismatched = [
    ['get_notebook', { notebook_id: notebookId }, { ...notebook, ...other }],
    ['get_section', { section_id: sectionId }, { ...section, ...other }],
    ['get_section_group', { section_group_id: groupId }, { ...group, ...other }],
    ['list_sections', { notebook_id: notebookId }, { value: [section, { ...section, parentNotebook: other }] }],
    ['list_section_groups', { notebook_id: notebookId }, { value: [{ ...group, parentNotebook: other }] }]
  ];
  for (const [action, args, json] of mismatched) {
    const { result } = await openPage({ respond: () => ({ json }) }).invoke('onenote.' + action, args);
    assert.equal(result.reason, 'onenote-item-mismatch', action);
    assert.equal(result.data, undefined);
  }

  const error = { code: '19999', message: 'The request failed.' };
  for (const [action, args, , json] of reads) {
    const broken = json.value ? [{}, { value: {} }, { value: [null] }, { value: [{}] }, { ...json, error }] : [{}, [json], { ...json, id: 7 }, { ...json, error }];
    for (const body of [null, { error }, ...broken]) {
      const { result } = await openPage({ respond: () => ({ json: body }) }).invoke('onenote.' + action, args);
      assert.equal(result.reason, 'onenote-graph-shape-mismatch', action + JSON.stringify(body));
      assert.equal(result.data, undefined);
    }
  }
});

test('one missing item does not retire a read, and other HTTP failures keep their meaning', async () => {
  const items = [['get_notebook', { notebook_id: notebookId }], ['get_section', { section_id: sectionId }], ['get_section_group', { section_group_id: groupId }],
    ['list_sections', { notebook_id: notebookId }], ['list_section_groups', { notebook_id: notebookId }]];
  for (const [action, args] of items) {
    for (const status of [404, 410]) {
      const { result } = await openPage({ respond: () => ({ status, json: { error: { code: '20102' } } }) }).invoke('onenote.' + action, args);
      assert.deepEqual([result.code, result.reason], ['RECIPE_DOM_FALLBACK_PENDING', 'onenote-item-not-found'], action + status);
    }
  }
  // Without an item in the request, the missing thing is the endpoint.
  for (const [action] of reads.filter(([, args]) => !Object.keys(args).length)) {
    for (const [status, code] of [[404, 'RECIPE_HTTP_NOT_FOUND'], [410, 'RECIPE_ENDPOINT_RETIRED']]) {
      const { result } = await openPage({ respond: () => ({ status }) }).invoke('onenote.' + action);
      assert.equal(result.code, code, action);
    }
  }
  const { result } = await openPage({ respond: () => ({ status: 429, headers: { 'Retry-After': '7' } }) }).invoke('onenote.list_notebooks');
  assert.deepEqual([result.code, result.retryAfterMs], ['RECIPE_RATE_LIMITED', 7000]);
  const forbidden = await openPage({ respond: () => ({ status: 403 }) }).invoke('onenote.list_sections');
  assert.equal(forbidden.result.code, 'RECIPE_FORBIDDEN');
});
