'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const { createBoundReadPage } = require('../helpers/bound-read-harness.js');

const ACCOUNT = 'https://id.app.clickup.com';
const API = 'https://frontdoor-fixture-1.clickup.com';
const TAB = 'https://app.clickup.com/9001/v/li/300';

function workspaceToken(claims) {
  return 'fixturehead.' + Buffer.from(JSON.stringify(claims)).toString('base64url') + '.fixturesignature';
}
const TOKEN = workspaceToken({ user: 501, workspace_id: 9001, exp: 4102444800 });
const SECRETS = [TOKEN, 'fixture-attachment-token', 'fixture-session-id', 'fixture-refresh-token', 'fixture-preloaded'];
const SIGNED_IN = { refresh_token_meta: { expires: 4102444800, session: 'fixture-session-id' }, access_token_meta: { expires: 4102444800 }, cuTeamId: '9009' };

// Answers as the web app's client and the vendored plugin's types describe them, with fields the read must leave out.
const ada = { id: 501, username: 'Ada Example', email: 'ada@fixture.example', color: '#111111', initials: 'AE', profilePicture: 'https://img.fixture.example/ada.png' };
const adaOut = { id: 501, username: 'Ada Example', email: 'ada@fixture.example', color: '#111111', initials: 'AE', profile_picture: 'https://img.fixture.example/ada.png' };
const space = (id, extra) => ({ id, name: 'Space ' + id, color: '#7b68ee', private: true, archived: false, date_created: '1700000000000', multiple_assignees: true, statuses: [], ...extra });
const spaceOut = (id, extra) => ({ id, name: 'Space ' + id, color: '#7b68ee', private: true, archived: false, date_created: '1700000000000', multiple_assignees: true, ...extra });
const folder = (id, extra) => ({ id, name: 'Folder ' + id, orderindex: 2, archived: false, hidden: false, project_id: '100', date_updated: '1700000001000', permissions: {}, ...extra });
const folderOut = (id, extra) => ({ id, name: 'Folder ' + id, orderindex: 2, archived: false, hidden: false, space_id: '100', date_updated: '1700000001000', ...extra });
const list = (id, extra) => ({ id, name: 'List ' + id, orderindex: 3, archived: false, due_date: '1700000003000', start_date: '1700000002500', category: '200', project_id: '100', date_updated: '1700000002000', taskcount: '12', ...extra });
const listOut = (id, extra) => ({ id, name: 'List ' + id, orderindex: 3, archived: false, due_date: '1700000003000', start_date: '1700000002500', folder_id: '200', space_id: '100', date_updated: '1700000002000', task_count: 12, ...extra });
const goal = (id, extra) => ({ id, pretty_id: '1', name: 'Goal ' + id, description: 'Ship', color: '#222222', date_created: '1700000004000', due_date: null, percent_completed: 0.567, creator: 501, folder_id: null, multiple_owners: false, archived: false, key_results: [], ...extra });
const goalOut = (id, extra) => ({ id, name: 'Goal ' + id, description: 'Ship', color: '#222222', date_created: '1700000004000', due_date: null, percent_completed: 56.7, owner_id: 501, folder_id: null, multiple_owners: false, key_result_count: 0, ...extra });
// Progress 0.75, 1 (past the target), 0 (below the start), 0.5 (from zero), then 0.125, 0.5 and 0.625 from their own field, because
// the steps have no end, no current value or no range. The goal is at 50 percent, whatever its own field says.
const KEY_RESULTS = [{ id: 'kr1', steps_start: 20, steps_end: 60, steps_current: 50 }, { id: 'kr2', steps_start: 0, steps_end: 10, steps_current: 25 },
  { id: 'kr3', steps_start: 10, steps_end: 20, steps_current: 5 }, { id: 'kr4', steps_end: 8, steps_current: 4 },
  { id: 'kr5', steps_current: 3, percent_completed: 0.125 }, { id: 'kr6', steps_end: 10, percent_completed: 0.5 },
  { id: 'kr7', steps_start: 1, steps_end: 1, steps_current: 1, percent_completed: 0.625 }];

const READS = {
  get_current_user: { args: {}, url: ACCOUNT + '/user/v1/user?include_teams=true&include_invited_by=true',
    json: { user: { ...ada, timezone: 'Europe/London', week_start_day: 1 }, teams: [{ id: '9001' }] },
    data: { user: { ...adaOut, timezone: 'Europe/London' } } },
  get_workspace: { args: {}, url: API + '/team/v1/team/9001?include_plan_info=false',
    json: { id: '9001', name: 'Fixture Works', color: '#333333', plan_id: '4', billed_users_this_cycle: 7, date_created: '1690000000000', owner: ada, billing: { card: '1' } },
    data: { workspace: { id: '9001', name: 'Fixture Works', color: '#333333', plan_id: '4', member_count: 7, date_created: '1690000000000', owner: adaOut } } },
  get_workspace_members: { args: {}, url: API + '/user/v1/team/9001/member',
    json: { members: [{ user: ada, role: 1, role_subtype: 0 }, { user: { id: 502, username: null, email: 'new@fixture.example' }, role: 4 }] },
    data: { members: [{ ...adaOut, role: 1 },
      { id: 502, username: '', email: 'new@fixture.example', color: '', initials: '', profile_picture: null, role: 4 }] } },
  get_spaces: { args: {}, url: API + '/hierarchy/v1/project?team=9001&include_archived=false',
    json: [space('100'), space('101', { archived: true })], data: { spaces: [spaceOut('100')] } },
  get_space: { args: { space_id: '100' }, url: API + '/hierarchy/v1/project/100', json: space('100'), data: { space: spaceOut('100') } },
  get_folders: { args: { space_id: '100' }, url: API + '/hierarchy/v1/project/100/category?include_archived=false',
    json: { categories: [folder('200'), folder('201', { archived: true })] }, data: { folders: [folderOut('200')] } },
  get_folder: { args: { folder_id: '200' }, url: API + '/hierarchy/v1/category/200?v2=true', json: folder('200', { hidden: true }), data: { folder: folderOut('200', { hidden: true }) } },
  get_lists: { args: { folder_id: '200' }, url: API + '/hierarchy/v1/category/200?v2=true&include_archived=false',
    json: folder('200', { subcategories: [list('300'), list('301', { archived: true }), list('302', { category: undefined, project_id: undefined, start_date: null, taskcount: undefined, task_count: null })] }),
    data: { lists: [listOut('300'), listOut('302', { start_date: null, task_count: null })] } },
  get_list: { args: { list_id: '300' }, url: API + '/hierarchy/v1/subcategory/300', json: list('300'), data: { list: listOut('300') } },
  get_goals: { args: {}, url: API + '/goals/v1/team/9001/goal?all_goals=true&archived=true&completed=true&v2=true',
    json: { goals: [goal('g1', { key_results: KEY_RESULTS }), goal('g3'), goal('g4', { archived: true })], folders: [{ id: 'f1', goals: [goal('g3'),
      goal('g2', { folder_id: 'f1', due_date: '1700000005000', multiple_owners: true, key_results: undefined, key_result_count: 4, percent_completed: 1.5 }),
      goal('g5', { folder_id: 'f1', archived: true })] }, { id: 'f2' }] },
    data: { goals: [goalOut('g1', { key_result_count: 7, percent_completed: 50 }), goalOut('g3'),
      goalOut('g2', { folder_id: 'f1', due_date: '1700000005000', multiple_owners: true, key_result_count: 4, percent_completed: 100 })] } },
  get_custom_fields: { args: {}, url: API + '/customFields/v1/team/9001/fields',
    json: { fields: [{ id: 'cf1', name: 'Budget', type: 'currency', required: true, type_config: {} }, { id: 'cf2', name: 'Notes', type: 'text' }] },
    data: { fields: [{ id: 'cf1', name: 'Budget', type: 'currency', required: true }, { id: 'cf2', name: 'Notes', type: 'text', required: false }] } }
};
const WORKSPACE_READS = Object.keys(READS).filter(action => action !== 'get_current_user');

// answers: { handshake, exchange, read } replace the default fixtures.
function open(action, options = {}) {
  const { answers = {}, ...page } = options;
  return createBoundReadPage({
    app: 'clickup', url: TAB, localStorage: SIGNED_IN, sessionStorage: { teamId: '9009' }, secrets: SECRETS,
    respond(request) {
      const handshake = /^https:\/\/id\.app\.clickup\.com\/shard\/v1\/handshake\/(\d+)$/.exec(request.url);
      if (handshake) { return answers.handshake || { json: { workspaceId: handshake[1], shardId: 'fixture-1', appEnvironment: { apiUrlBase: API } } }; }
      if (request.method === 'POST') { return answers.exchange || { json: { token: TOKEN, expiration: 4102444800, attachment_token: 'fixture-attachment-token' } }; }
      return answers.read || { json: READS[action].json };
    },
    ...page
  });
}

async function refuses(action, options, code, reason, sent, args = READS[action].args) {
  const { result, requests } = await open(action, options).invoke('clickup.' + action, args);
  assert.deepEqual([result.success, result.code, result.reason], [false, code, reason], action);
  assert.equal(requests.length, sent, action + ' ' + reason);
}

for (const [action, read] of Object.entries(READS)) {
  test('clickup.' + action + ' sends the requests of the web app and returns the promised fields', async () => {
    const { result, requests } = await open(action).checkGuards('clickup.' + action, read.args);
    assert.deepEqual(result.data, read.data);
    const last = requests.at(-1);
    assert.deepEqual([last.method, last.url, last.body], ['GET', read.url, null]);
    if (action === 'get_current_user') {
      assert.equal(requests.length, 1);
      assert.equal(last.credentials, 'include');
      assert.equal(last.headers.Authorization, undefined);
      return;
    }
    assert.deepEqual(requests.map(request => [request.method, request.url, request.credentials, request.headers.Authorization]), [
      ['GET', ACCOUNT + '/shard/v1/handshake/9001', 'omit', undefined],
      ['POST', ACCOUNT + '/data/v3/workspaces/9001/authentication/access_tokens', 'include', undefined],
      ['GET', read.url, 'omit', 'Bearer ' + TOKEN]
    ]);
    assert.equal(requests[1].body, null);
  });
}

test('archived entries are returned only on request', async () => {
  for (const [action, key, count] of [['get_spaces', 'spaces', 2], ['get_folders', 'folders', 2], ['get_lists', 'lists', 3]]) {
    const { result, requests } = await open(action).invoke('clickup.' + action, { ...READS[action].args, include_archived: true });
    assert.equal(result.data[key].length, count);
    assert.equal(result.data[key][1].archived, true);
    assert.equal(new URL(requests.at(-1).url).searchParams.get('include_archived'), 'true');
  }
});

test('a list that names its folder and space as objects keeps their IDs', async () => {
  const json = list('300', { category: { id: '200' }, project_id: undefined, project: { id: '100' }, taskcount: undefined, task_count: 0 });
  const { result } = await open('get_list', { answers: { read: { json } } }).invoke('clickup.get_list', { list_id: '300' });
  assert.deepEqual(result.data, { list: listOut('300', { task_count: 0 }) });
});

test('the workspace is the one the tab shows, unless the caller names another', async () => {
  const cases = [
    ['https://app.clickup.com/9002/home', {}, '9002'],
    ['https://app.clickup.com/9002', {}, '9002'],
    ['https://app.clickup.com/t/9003/DEV-12', {}, '9003'],
    ['https://app.clickup.com/t/9003/DEV-12/syncup', {}, '9003'],
    ['https://app.clickup.com/t/86abc', {}, '9009'],
    // Without a workspace in front of it, this number is a task ID.
    ['https://app.clickup.com/t/12345', {}, '9009'],
    ['https://app.clickup.com/9002/home', { workspace_id: '9004' }, '9004']
  ];
  for (const [url, args, expected] of cases) {
    const token = workspaceToken({ workspace_id: expected });
    const page = open('get_spaces', { url, answers: { exchange: { json: { token } } } });
    const { result, requests } = await page.invoke('clickup.get_spaces', args);
    assert.equal(result.success, true, url);
    assert.deepEqual(requests.map(request => request.url.match(/\/handshake\/(\d+)|workspaces\/(\d+)|team=(\d+)/).slice(1).join('')),
      [expected, expected, expected], url);
  }
});

test('a page without a session or without a workspace sends nothing', async () => {
  for (const action of Object.keys(READS)) {
    await refuses(action, { localStorage: { cuTeamId: '9009' } }, 'RECIPE_LOGGED_OUT', 'clickup-signed-out', 0);
    // The page then uses this token instead of the cookies.
    await refuses(action, { localStorage: { ...SIGNED_IN, 'preloaded-ws-jwt-token': 'fixture-preloaded' } },
      'RECIPE_DOM_FALLBACK_PENDING', 'clickup-session-ambiguous', 0);
  }
  for (const action of WORKSPACE_READS) {
    // The workspace in localStorage is shared by all tabs, so it does not say what this tab shows.
    for (const sessionStorage of [{}, { teamId: 'undefined' }]) {
      await refuses(action, { url: 'https://app.clickup.com/settings/profile', sessionStorage },
        'RECIPE_DOM_FALLBACK_PENDING', 'clickup-workspace-not-open', 0);
    }
  }
  for (const session of [{ localStorage: { refresh_token: 'fixture-refresh-token' } },
    { localStorage: {}, cookies: 'cu_session_meta=%7B%22expires%22%3A4102444800%7D' }]) {
    const { result } = await open('get_current_user', session).invoke('clickup.get_current_user');
    assert.equal(result.success, true);
  }
});

test('an ID that is not a number is refused before any request', async () => {
  for (const [action, name] of [['get_workspace', 'workspace_id'], ['get_spaces', 'workspace_id'], ['get_space', 'space_id'],
    ['get_folders', 'space_id'], ['get_folder', 'folder_id'], ['get_lists', 'folder_id'], ['get_list', 'list_id']]) {
    for (const value of ['../9001', '100?x=1', '1/2', 'abc', ' 100']) {
      await refuses(action, {}, 'RECIPE_SCHEMA_INVALID', 'clickup-id-invalid', 0, { [name]: value });
    }
  }
});

test('a workspace that does not match stops the read before the token leaves', async () => {
  const mismatch = 'clickup-workspace-mismatch';
  const fallback = 'RECIPE_DOM_FALLBACK_PENDING';
  await refuses('get_spaces', { answers: { handshake: { json: { workspaceId: '9002', appEnvironment: { apiUrlBase: API } } } } }, fallback, mismatch, 1);
  await refuses('get_spaces', { answers: { handshake: { json: { workspaceId: '9001', appEnvironment: {} } } } }, fallback, mismatch, 1);
  await refuses('get_spaces', { answers: { exchange: { json: { token: workspaceToken({ workspace_id: 9002 }) } } } }, fallback, mismatch, 2);
  for (const json of [{}, { token: 7 }, { err: 'Not allowed', ECODE: 'WST_2FA_REQUIRED' }]) {
    await refuses('get_spaces', { answers: { exchange: { json } } }, fallback, 'clickup-token-missing', 2);
  }
  for (const apiUrlBase of ['https://clickup.com.unrelated.example', 'https://unrelated.example', 'http://frontdoor-fixture-1.clickup.com']) {
    await refuses('get_spaces', { answers: { handshake: { json: { workspaceId: 9001, appEnvironment: { apiUrlBase } } } } },
      'RECIPE_SCHEMA_INVALID', 'unreviewed-request', 2);
  }
});

test('ClickUp refusals keep their meaning', async () => {
  for (const status of [400, 401]) {
    await refuses('get_current_user', { answers: { read: { status } } }, 'RECIPE_LOGGED_OUT', 'clickup-session-refused', 1);
    await refuses('get_spaces', { answers: { exchange: { status } } }, 'RECIPE_LOGGED_OUT', 'clickup-session-refused', 2);
  }
  for (const status of [403, 404, 410]) {
    await refuses('get_spaces', { answers: { handshake: { status } } }, 'RECIPE_DOM_FALLBACK_PENDING', 'clickup-workspace-unavailable', 1);
    await refuses('get_spaces', { answers: { exchange: { status } } }, 'RECIPE_DOM_FALLBACK_PENDING', 'clickup-workspace-unavailable', 2);
  }
  // ClickUp answers 401 as well as 404 for data the user may not see. That is no sign-out, and a deleted item must not retire the read.
  for (const action of WORKSPACE_READS) {
    const reason = Object.keys(READS[action].args).length ? 'clickup-item-unavailable' : 'clickup-data-unavailable';
    for (const status of [401, 403, 404, 410]) {
      await refuses(action, { answers: { read: { status } } }, 'RECIPE_DOM_FALLBACK_PENDING', reason, 3);
    }
  }
});

test('a refused user request is no sign-out while the page has an expired access cookie to renew', async () => {
  const now = Math.floor(Date.now() / 1000);
  const session = meta => ({ localStorage: { ...SIGNED_IN, access_token_meta: meta } });
  for (const [meta, code, reason] of [
    [{ expires: now - 3600 }, 'RECIPE_DOM_FALLBACK_PENDING', 'clickup-token-expired'],
    // The web app no longer sends this request in the last 30 seconds.
    [{ expires: now + 15 }, 'RECIPE_DOM_FALLBACK_PENDING', 'clickup-token-expired'],
    [{ expires: now + 90 }, 'RECIPE_LOGGED_OUT', 'clickup-session-refused'],
    [{ expires: null }, 'RECIPE_LOGGED_OUT', 'clickup-session-refused'],
    [undefined, 'RECIPE_LOGGED_OUT', 'clickup-session-refused']
  ]) {
    for (const status of [400, 401]) {
      await refuses('get_current_user', { ...session(meta), answers: { read: { status } } }, code, reason, 1);
    }
  }
  const expired = session({ expires: now - 3600 });
  assert.equal((await open('get_current_user', expired).invoke('clickup.get_current_user')).result.success, true);
  // The web app exchanges the session for a workspace token whatever the access cookie's age, and logs out when that is refused.
  await refuses('get_spaces', { ...expired, answers: { exchange: { status: 401 } } }, 'RECIPE_LOGGED_OUT', 'clickup-session-refused', 2);

  // The page renews the cookie while the refused request is on its way.
  const stored = { ...SIGNED_IN, access_token_meta: { expires: now - 3600 } };
  const page = open('get_current_user', { answers: { read: { status: 401 } },
    isolatedGlobals: { localStorage: { getItem: key => JSON.stringify(stored[key]) ?? null } } });
  const { result } = await page.run('clickup.get_current_user', {}, { afterRequest: () => { stored.access_token_meta = { expires: now + 3600 }; } });
  assert.equal(result.reason, 'clickup-token-expired');
});

test('an answer that does not match the request is refused', async () => {
  const other = { get_workspace: { id: '9002' }, get_space: space('101'), get_folder: folder('201'), get_list: list('301'),
    get_lists: folder('201', { subcategories: [list('300')] }) };
  const withoutIds = { get_current_user: { user: {} }, get_workspace_members: { members: [{ role: 1 }] }, get_spaces: [{}],
    get_folders: { categories: [{}] }, get_lists: folder('200', { subcategories: [{}] }), get_goals: { goals: [{}] }, get_custom_fields: { fields: [{}] } };
  for (const action of Object.keys(READS)) {
    const answers = [{ err: 'Team(s) not authorized', ECODE: 'ACCESS_999' }, {}, [], null, other[action], withoutIds[action]];
    for (const json of answers.filter(value => value !== undefined)) {
      if (action === 'get_spaces' && Array.isArray(json) && !json.length) { continue; }
      await refuses(action, { answers: { read: { text: JSON.stringify(json) } } }, 'RECIPE_DOM_FALLBACK_PENDING', 'clickup-response-mismatch',
        action === 'get_current_user' ? 1 : 3);
    }
  }
});

test('an empty workspace gives empty lists', async () => {
  for (const [action, json, data] of [['get_spaces', [], { spaces: [] }], ['get_folders', { categories: [] }, { folders: [] }],
    ['get_lists', folder('200', { subcategories: [] }), { lists: [] }], ['get_goals', { goals: [], folders: [] }, { goals: [] }],
    ['get_custom_fields', { fields: [] }, { fields: [] }]]) {
    const { result } = await open(action, { answers: { read: { json } } }).invoke('clickup.' + action, READS[action].args);
    assert.deepEqual(result.data, data);
  }
});

test('a workspace switch during the read is refused', async () => {
  for (const [args, code] of [[{}, 'RECIPE_ORIGIN_MISMATCH'], [{ workspace_id: '9001' }, undefined]]) {
    let teamId = '9001';
    const page = open('get_spaces', { url: 'https://app.clickup.com/home',
      isolatedGlobals: { sessionStorage: { getItem: () => teamId } } });
    const { result } = await page.run('clickup.get_spaces', args, { afterRequest: () => { teamId = '9002'; } });
    assert.equal(result.code, code);
    assert.equal(result.success, !code);
  }
});
