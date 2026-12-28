'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');
const { createBoundReadPage } = require('../helpers/bound-read-harness.js');

const slug = 'pinterest.get_current_user';
const origin = 'https://www.pinterest.com';
const userId = '700000000000000001';
const otherId = '700000000000000002';

// The envelope and the user model are those of Pinterest's public resource responses.
const viewer = {
  node_id: 'VXNlcjo3MDAwMDAwMDAwMDAwMDAwMDE=', type: 'user', id: userId, username: 'fixture_user', full_name: 'Fixture User',
  first_name: 'Fixture', last_name: 'User', image_xlarge_url: 'https://i.pinimg.com/280x280_RS/fixture.jpg',
  image_large_url: 'https://i.pinimg.com/140x140_RS/fixture.jpg', image_medium_url: 'https://i.pinimg.com/75x75_RS/fixture.jpg',
  follower_count: 12, following_count: 34, pin_count: 56, board_count: 7, is_partner: true,
  email: 'user@fixture.example', country: 'NL', created_at: 'Thu, 16 Aug 2012 06:25:03 +0000'
};
const expected = {
  id: userId, username: 'fixture_user', full_name: 'Fixture User', image_url: viewer.image_xlarge_url,
  follower_count: 12, following_count: 34, pin_count: 56, board_count: 7, is_partner: true,
  email: 'user@fixture.example', country: 'NL', created_at: viewer.created_at
};
const reply = (data, resource, context) => ({ json: {
  resource_response: { status: 'success', code: 0, message: 'ok', endpoint_name: 'v3_get_current_user_handler', data, http_status: 200, ...resource },
  client_context: { is_authenticated: true, csp_nonce: 'fixture-nonce', user: { id: data?.id }, ...context },
  resource: { name: 'ApiResource', options: { bookmarks: ['-end-'] } }, request_identifier: '1'
} });
const signedIn = { isAuthenticated: true, userId };
const signedOut = { isAuthenticated: false, userId: '' };
const pinterest = (respond, session = signedIn, state = JSON.stringify({ initialReduxState: { session } })) => createBoundReadPage({
  app: 'pinterest', url: origin + '/fixture_user/_saved/', cookies: 'csrftoken=fixture-csrf', secrets: ['fixture-csrf', 'fixture-nonce'],
  elements: state === null ? {} : { '#__PWS_INITIAL_PROPS__': [{ textContent: state }] }, respond
});

test('the signed-in profile comes from the request of the Edit profile page', async () => {
  const { result, requests } = await pinterest(() => reply(viewer)).checkGuards(slug);
  assert.deepEqual(result, { success: true, status: 200, data: { user: expected }, tier: 'T1b' });

  assert.equal(requests.length, 1);
  const [{ url, method, body, headers, credentials, mode, redirect }] = requests;
  const target = new URL(url);
  assert.equal(target.origin + target.pathname, origin + '/resource/ApiResource/get/');
  assert.deepEqual([...target.searchParams.keys()], ['source_url', 'data']);
  assert.equal(target.searchParams.get('source_url'), '/');
  assert.deepEqual(JSON.parse(target.searchParams.get('data')), { context: {}, options: { url: '/v3/users/me/viewer/', data: { fields: [
    'user.id', 'user.username', 'user.full_name', 'user.first_name', 'user.last_name', 'user.image_xlarge_url', 'user.image_large_url',
    'user.image_medium_url', 'user.follower_count', 'user.following_count', 'user.pin_count', 'user.board_count', 'user.is_partner',
    'user.email', 'user.country', 'user.created_at'
  ] } } });
  assert.deepEqual([method, body, credentials, mode, redirect], ['GET', null, 'include', 'same-origin', 'manual']);
  assert.deepEqual(headers, {
    Accept: 'application/json, text/javascript, */*, q=0.01', 'X-Requested-With': 'XMLHttpRequest', 'X-Pinterest-AppState': 'active',
    'X-Pinterest-PWS-Handler': 'www/index.js', 'X-Pinterest-Source-Url': '/', 'X-APP-VERSION': ''
  });
});

test('an account without optional details keeps the promised shape', async () => {
  const { full_name, image_xlarge_url, is_partner, ...sparse } = viewer;
  const { result } = await pinterest(() => reply({ ...sparse, email: null, country: null })).invoke(slug);
  assert.deepEqual(result.data, { user: { ...expected, image_url: viewer.image_large_url, email: '', country: '', is_partner: false } });
});

test('the read is bound to the account that the tab shows', async () => {
  const invoke = (session, state) => pinterest(() => reply(viewer), session, state).invoke(slug);

  // Another account, or a sign-in since this tab loaded. The user is signed in, so the failure must not ask for a sign-in.
  for (const session of [{ isAuthenticated: true, userId: otherId }, { isAuthenticated: true }, signedOut, { isAuthenticated: false, userId }]) {
    const { result } = await invoke(session);
    assert.deepEqual([result.success, result.code, result.reason, result.data],
      [false, 'RECIPE_DOM_FALLBACK_PENDING', 'pinterest-account-changed-reload-tab', undefined], JSON.stringify(session));
  }

  for (const state of [null, 'not json', '{}', '{"initialReduxState":{"session":{"userId":"' + userId + '"}}}']) {
    const { result, requests } = await invoke(signedIn, state);
    assert.deepEqual([result.success, result.reason], [false, 'pinterest-page-account-unavailable'], String(state));
    assert.deepEqual(requests, []);
  }
});

test('a signed-out browser is reported as signed out, also when the tab still shows an account', async () => {
  const anonymous = { type: 'anonymous_user', id: '0' };
  for (const answer of [reply(anonymous, {}, { is_authenticated: false, user: { unauth_id: 'fixture' } }), reply(anonymous),
    reply(viewer, {}, { is_authenticated: false }), { status: 401 }]) {
    for (const session of [signedOut, signedIn]) {
      const { result, requests } = await pinterest(() => answer, session).invoke(slug);
      assert.deepEqual([result.success, result.code, result.data], [false, 'RECIPE_LOGGED_OUT', undefined], JSON.stringify([answer, session]));
      assert.equal(requests.length, 1);
    }
  }
});

test('an error envelope or a malformed profile is refused', async () => {
  const error = { status: 'failure', http_status: 403, error: { status: 'failure', http_status: 403, code: 2, message: 'Not allowed.' } };
  for (const [answer, reason] of [
    [reply(null, error), 'pinterest-resource-error-envelope'],
    [reply(viewer, error), 'pinterest-resource-error-envelope'],
    [reply(viewer, { error: error.error }), 'pinterest-resource-error-envelope'],
    [reply(viewer, { status: 'failure' }), 'pinterest-resource-error-envelope'],
    [{ json: {} }, 'pinterest-resource-error-envelope'],
    [{ json: null }, 'pinterest-resource-error-envelope'],
    [reply(null), 'pinterest-current-user-shape-mismatch'],
    [reply([viewer]), 'pinterest-current-user-shape-mismatch'],
    [reply({ ...viewer, id: '0' }), 'pinterest-current-user-shape-mismatch'],
    [reply({ ...viewer, id: undefined }), 'pinterest-current-user-shape-mismatch'],
    [reply({ ...viewer, username: '' }), 'pinterest-current-user-shape-mismatch'],
    // Pinterest answers 200 without the fields that it withholds. An absent email must not read as an account without one.
    ...['email', 'country', 'follower_count', 'following_count', 'pin_count', 'board_count'].map(name =>
      [reply({ ...viewer, [name]: undefined }), 'pinterest-current-user-shape-mismatch'])
  ]) {
    const { result } = await pinterest(() => answer).invoke(slug);
    assert.deepEqual([result.success, result.code, result.reason, result.data],
      [false, 'RECIPE_DOM_FALLBACK_PENDING', reason, undefined], JSON.stringify(answer));
  }
});

test('the tool takes no arguments', async () => {
  const { result, requests } = await pinterest(() => reply(viewer)).run(slug, { username: 'someone_else' });
  assert.equal(result.success, false);
  assert.deepEqual(requests, []);
});
