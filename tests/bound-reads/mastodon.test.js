'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');
const { createBoundReadPage } = require('../helpers/bound-read-harness.js');

const slug = 'mastodon.list_timeline';
const origin = 'https://mastodon.social';
const route = origin + '/api/v1/timelines/home';
const token = 'fixture-web-access-token';

// The fields that InitialStateSerializer renders for each kind of visitor in Mastodon 5.0.4.
const visitor = { access_token: null, domain: 'mastodon.social', locale: 'en', version: '5.0.4' };
const member = { ...visitor, access_token: token, me: '42' };

function status(id, fields) {
  return {
    id, created_at: '2026-12-27T10:00:00.000Z', in_reply_to_id: null, sensitive: false, spoiler_text: '', visibility: 'public',
    uri: origin + '/users/ada/statuses/' + id, url: origin + '/@ada/' + id, replies_count: 1, reblogs_count: 2, favourites_count: 3,
    favourited: true, bookmarked: true, filtered: [], content: '<p>Post <b>' + id + '</b></p>', reblog: null,
    account: { id: '7', username: 'ada', acct: 'ada', display_name: 'Ada', url: origin + '/@ada', avatar: origin + '/ada.png',
      note: '<p>Fixture note</p>', followers_count: 5 },
    media_attachments: [], mentions: [], tags: [], emojis: [], card: null, poll: null, ...fields
  };
}

function projected(id, fields) {
  return {
    id, uri: origin + '/users/ada/statuses/' + id, url: origin + '/@ada/' + id, created_at: '2026-12-27T10:00:00.000Z',
    content: '<p>Post <b>' + id + '</b></p>', text: 'Post ' + id, spoiler_text: '', visibility: 'public',
    account: { id: '7', username: 'ada', acct: 'ada', display_name: 'Ada', url: origin + '/@ada', avatar: origin + '/ada.png' },
    favourites_count: 3, reblogs_count: 2, replies_count: 1, ...fields
  };
}

function openPage(meta, json = [status('117824890129817707')], options = {}) {
  const state = meta === undefined ? '' : '<script id="initial-state" type="application/json">'
    + JSON.stringify({ meta, compose: { text: '' }, accounts: {}, settings: {} }) + '</script>';
  return createBoundReadPage({
    app: 'mastodon', url: origin + '/home', html: state + '<div id="mastodon"></div>', secrets: [token],
    respond: ({ url }) => url.split('?')[0] === route ? { json, ...options } : undefined
  });
}

test('The home timeline is read with the access token of the open web app', async () => {
  const boosted = status('117824000000000001', { uri: 'https://other.example/notes/1', url: 'https://other.example/@bo/1' });
  const page = openPage(member, [
    status('117824890129817707'),
    status('117824890129817706', { content: '', reblog: boosted, visibility: 'private' }),
    // The home feed holds direct messages. The web app drops them with exclude_direct=true, this read marks them.
    status('117824890129817705', { visibility: 'direct' })
  ]);
  const { result, requests } = await page.checkGuards(slug);
  assert.deepEqual(result.data, { statuses: [
    projected('117824890129817707'),
    projected('117824890129817706', { content: '', text: '', visibility: 'private',
      reblog: projected('117824000000000001', { uri: 'https://other.example/notes/1', url: 'https://other.example/@bo/1' }) }),
    projected('117824890129817705', { visibility: 'direct' })
  ] });
  assert.deepEqual(requests, [{
    source: 'page', url: route, method: 'GET', headers: { Accept: 'application/json', Authorization: 'Bearer ' + token },
    body: null, credentials: 'include', mode: 'same-origin', redirect: 'manual'
  }]);
});

test('Paging sends the cursor and the limit, and accepts only older statuses', async () => {
  // The two IDs are the same number once they are rounded to a double.
  const args = { max_id: '117824890129817707', limit: 40 };
  const older = openPage(member, [status('117824890129817706')]);
  const { result, requests } = await older.checkGuards(slug, args);
  assert.deepEqual(result.data.statuses.map(({ id }) => id), ['117824890129817706']);
  assert.equal(requests[0].url, route + '?max_id=117824890129817707&limit=40');

  // The router sends a call with an empty string to the handler, so the two tiers are not compared.
  for (const blank of ['', '  ']) {
    const first = await older.run(slug, { max_id: blank });
    assert.equal(first.result.success, true);
    assert.equal(first.requests[0].url, route);
  }

  const last = await openPage(member, []).invoke(slug, args);
  assert.deepEqual(last.result.data, { statuses: [] });

  const repeated = await openPage(member, [status('117824890129817706'), status('117824890129817707')]).invoke(slug, args);
  assert.equal(repeated.result.reason, 'mastodon-api-shape-mismatch');
});

test('A timeline that the server still rebuilds is marked as partial', async () => {
  const { result } = await openPage(member, undefined, { status: 206 }).invoke(slug);
  assert.deepEqual(result.data, { statuses: [projected('117824890129817707')], partial: true });
});

test('A page without a usable session sends nothing', async () => {
  for (const [meta, code, reason] of [
    [visitor, 'RECIPE_LOGGED_OUT', 'mastodon-signed-out'],
    [{ ...member, access_token: null }, 'RECIPE_LOGGED_OUT', 'mastodon-signed-out'],
    [{ ...visitor, disabled_account_id: '42' }, 'RECIPE_DOM_FALLBACK_PENDING', 'mastodon-account-disabled'],
    // The sign-in page has no such element.
    [undefined, 'RECIPE_DOM_FALLBACK_PENDING', 'mastodon-web-app-not-open'],
    [null, 'RECIPE_DOM_FALLBACK_PENDING', 'mastodon-web-app-not-open']
  ]) {
    const { result, requests } = await openPage(meta).invoke(slug);
    assert.equal(result.success, false);
    assert.deepEqual([result.code, result.reason], [code, reason]);
    assert.deepEqual(requests, []);
  }
});

test('Invalid arguments and malformed answers are refused', async () => {
  const page = openPage(member);
  for (const args of [{ max_id: '12abc' }, { max_id: '-1' }, { max_id: 12 }, { limit: 0 }, { limit: 41 }, { limit: '5' }, { since_id: '1' }]) {
    for (const tier of ['T1b', 'T1a']) {
      const { result, requests } = await page.run(slug, args, { tier });
      assert.equal(result.code, 'RECIPE_SCHEMA_INVALID', JSON.stringify(args));
      assert.deepEqual(requests, []);
    }
  }

  const expired = await openPage(member, { error: 'The access token is invalid' }, { status: 401 }).invoke(slug);
  assert.equal(expired.result.code, 'RECIPE_LOGGED_OUT');

  const { account, ...anonymous } = status('117824890129817707');
  for (const json of [{ error: 'Fixture error' }, { statuses: [] }, null, [null], [anonymous], [{ ...anonymous, account, id: 117824890129817707 }]]) {
    const { result } = await openPage(member, json).invoke(slug);
    assert.equal(result.reason, 'mastodon-api-shape-mismatch', JSON.stringify(json));
    assert.equal(result.data, undefined);
  }
});
