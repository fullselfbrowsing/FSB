'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');
const { createBoundReadPage } = require('../helpers/bound-read-harness.js');

const origin = 'https://www.instagram.com';
const viewer = '700000001';
const secrets = ['fixture-dtsg', 'fixture-lsd', 'fixture-second-lsd', 'fixture-csrf', viewer];
const cookies = 'ds_user_id=' + viewer + '; csrftoken=fixture-csrf';
const FALLBACK = 'RECIPE_DOM_FALLBACK_PENDING';

// The page keeps its modules in JSON scripts, with a second set of tokens further down.
const island = define => JSON.stringify({ require: [['ScheduledServerJS', 'handle', null, [{ __bbox: { define } }]]] });
const signedIn = [
  'window.fixture = ["PolarisViewer",];',
  island([
    ['PolarisViewer', [], { data: { username: 'fixture_viewer' }, id: viewer }, 7365],
    ['CurrentUserInitialData', [], { USER_ID: '0', NON_FACEBOOK_USER_ID: '17841400000000001' }, 270],
    ['DTSGInitialData', [], { token: 'fixture-dtsg' }, 258],
    ['LSD', [], { token: 'fixture-lsd' }, 323]
  ]),
  island([['LSD', [], { token: 'fixture-second-lsd' }, 323]])
];

const connection = {
  users: [
    { position: 0, user: { pk: '101', id: 'relay-101', username: 'ada_fixture', full_name: 'Ada Fixture', is_verified: true,
      profile_pic_url: 'https://cdn.fixture.example/ada.jpg', friendship_status: { following: true } } },
    { position: 1, user: { pk: '102', id: 'relay-102', username: 'grace_fixture', full_name: '', is_verified: false, profile_pic_url: null } }
  ],
  hashtags: [
    { position: 2, hashtag: { id: '201', name: 'fixture', media_count: 1234567, search_result_subtitle: '1.2M posts' } },
    { position: 3, hashtag: { id: '202', name: 'fixtures', search_result_subtitle: '45.3K posts' } },
    { position: 4, hashtag: { id: '203', name: 'fixturelife', search_result_subtitle: '45.3 mil publicaciones' } }
  ],
  places: [{ position: 5, place: { title: 'Fixture Park', subtitle: 'Fixture City',
    location: { pk: '301', name: 'Fixture Park', facebook_places_id: '401' } } }]
};
const answer = found => ({ json: {
  data: { xdt_api__v1__fbsearch__topsearch_connection: found, xig_recent_searches: [{ query: 'private-history' }] },
  extensions: { is_final: true }
} });
// Recorded answers to a plain keyword hold no hashtags.
const respond = ({ body }) => {
  const { query } = JSON.parse(new URLSearchParams(body).get('variables')).data;
  return answer(query.startsWith('#') ? connection : { ...connection, hashtags: [] });
};

const users = [
  { id: '101', username: 'ada_fixture', full_name: 'Ada Fixture', profile_pic_url: 'https://cdn.fixture.example/ada.jpg', verified: true },
  { id: '102', username: 'grace_fixture', full_name: '', profile_pic_url: '', verified: false }
];
const hashtags = [
  { name: 'fixture', media_count: 1234567 }, { name: 'fixtures', media_count: 45300 }, { name: 'fixturelife', media_count: null }
];
const places = [{ id: '301', title: 'Fixture Park', subtitle: 'Fixture City', slug: '' }];

const searchPage = options => createBoundReadPage({
  app: 'instagram', url: origin + '/', cookies, scripts: signedIn, secrets: [...secrets, 'private-history'],
  isolatedGlobals: { crypto: { randomUUID: () => 'fixture-uuid' } }, respond, ...options
});

async function refuses(page, slug, args, overrides, code, reason, sent) {
  const { result, requests } = await page.invoke(slug, args, overrides);
  assert.equal(result.success, false);
  assert.equal(result.code, code, JSON.stringify(result));
  if (reason) assert.equal(result.reason, reason);
  assert.equal(requests.length, sent);
}

test('the three searches send the search box query and project its answer', async () => {
  const page = searchPage();
  for (const [slug, args, sent, data] of [
    ['instagram.search', { query: ' #fixture & co ' }, '#fixture & co', { query: '#fixture & co', users, hashtags, places }],
    ['instagram.search_users', { query: 'ada' }, 'ada', { query: 'ada', users }],
    ['instagram.search_hashtags', { query: 'fixture' }, '#fixture', { query: 'fixture', hashtags }],
    ['instagram.search_hashtags', { query: ' #fixture', count: 2 }, '#fixture', { query: 'fixture', hashtags: hashtags.slice(0, 2) }]
  ]) {
    const { result, requests } = await page.checkGuards(slug, args);
    assert.deepEqual(result.data, data);
    assert.equal(requests.length, 1);
    const [{ source, url, method, credentials, redirect, headers, body }] = requests;
    assert.deepEqual({ source, url, method, credentials, redirect },
      { source: 'page', url: origin + '/api/graphql', method: 'POST', credentials: 'include', redirect: 'manual' });
    assert.deepEqual(headers, { Accept: 'application/json', 'Content-Type': 'application/x-www-form-urlencoded',
      'X-CSRFToken': 'fixture-csrf', 'X-FB-LSD': 'fixture-lsd', 'X-FB-Friendly-Name': 'PolarisSearchBoxRefetchableQuery',
      'X-IG-App-ID': '936619743392459' });
    const { variables, ...form } = Object.fromEntries(new URLSearchParams(body));
    assert.deepEqual(form, { fb_dtsg: 'fixture-dtsg', lsd: 'fixture-lsd', fb_api_caller_class: 'RelayModern',
      fb_api_req_friendly_name: 'PolarisSearchBoxRefetchableQuery', server_timestamps: 'true', doc_id: '27706427925724183' });
    assert.deepEqual(JSON.parse(variables), { data: { context: 'blended', include_reel: 'true', query: sent, rank_token: '',
      search_session_id: 'fixture-uuid', search_surface: 'web_top_search' }, hasQuery: true });
  }
});

test('a hashtag search returns 20 hashtags unless count says otherwise', async () => {
  const many = Array.from({ length: 25 }, (_, index) => ({ hashtag: { name: 'tag' + index } }));
  const page = searchPage({ respond: () => answer({ users: [], hashtags: many, places: [] }) });
  for (const [args, length] of [[{ query: 'tag' }, 20], [{ query: 'tag', count: 25 }, 25]]) {
    assert.equal((await page.invoke('instagram.search_hashtags', args)).result.data.hashtags.length, length);
  }
});

test('an empty answer is a result for accounts but not for hashtags', async () => {
  for (const nothing of [{ users: [], hashtags: [], places: [] }, { users: [], hashtags: null }]) {
    const page = searchPage({ respond: () => answer(nothing) });
    assert.deepEqual((await page.invoke('instagram.search', { query: 'none' })).result.data,
      { query: 'none', users: [], hashtags: [], places: [] });
    assert.deepEqual((await page.invoke('instagram.search_users', { query: 'none' })).result.data, { query: 'none', users: [] });
    await refuses(page, 'instagram.search_hashtags', { query: 'none' }, {}, FALLBACK, 'instagram-no-hashtag-suggestions', 1);
  }
});

test('a search needs the account that the page shows', async () => {
  const withViewer = id => [island([['PolarisViewer', [], { data: null, id }, 7365], ['DTSGInitialData', [], { token: 'fixture-dtsg' }, 258],
    ['LSD', [], { token: 'fixture-lsd' }, 323]])];
  for (const [options, code, reason] of [
    [{ cookies: 'csrftoken=fixture-csrf' }, 'RECIPE_LOGGED_OUT', 'instagram-signed-out'],
    [{ scripts: withViewer(null) }, FALLBACK, 'instagram-account-unconfirmed'],
    [{ scripts: withViewer('700000002') }, FALLBACK, 'instagram-account-unconfirmed'],
    [{ scripts: signedIn.slice(2) }, FALLBACK, 'instagram-account-unconfirmed'],
    [{ scripts: [island([['PolarisViewer', [], { id: viewer }, 7365], ['DTSGInitialData', [], {}, 258], ['LSD', [], { token: 'fixture-lsd' }, 323]])] },
      FALLBACK, 'instagram-page-state-unavailable'],
    [{ scripts: [island([['PolarisViewer', [], { id: viewer }, 7365], ['DTSGInitialData', [], { token: 'fixture-dtsg' }, 258]])] },
      FALLBACK, 'instagram-page-state-unavailable'],
    [{ cookies: 'ds_user_id=' + viewer }, FALLBACK, 'instagram-page-state-unavailable']
  ]) {
    await refuses(searchPage(options), 'instagram.search_users', { query: 'ada' }, {}, code, reason, 0);
  }
});

test('a search refuses error envelopes, redirects and unknown shapes', async () => {
  const page = searchPage();
  const shape = 'instagram-search-shape-mismatch';
  for (const [fixture, code, reason] of [
    [{ text: 'for (;;);{"__ar":1,"error":1357001,"errorSummary":"Not logged in"}' }, 'RECIPE_LOGGED_OUT', 'instagram-signed-out'],
    [{ text: 'for (;;);{"__ar":1,"error":1357004,"errorSummary":"Please reload"}' }, FALLBACK, 'instagram-page-token-expired'],
    [{ json: { data: null, errors: [{ message: 'Unauthorized logged out query', severity: 'CRITICAL', code: 1675002 }] } },
      'RECIPE_LOGGED_OUT', 'instagram-signed-out'],
    [{ json: { data: null, errors: [{ message: 'Incorrect Query', severity: 'CRITICAL', code: 1675002 }] } }, FALLBACK, 'instagram-search-refused'],
    [{ json: { errors: [{ message: 'Rate limit exceeded', severity: 'CRITICAL', code: 1675004 }] } }, 'RECIPE_RATE_LIMITED'],
    [{ json: { ...answer(connection).json, errors: [{ message: 'Fixture', code: 1 }] } }, FALLBACK, 'instagram-search-refused'],
    [{ type: 'opaqueredirect' }, FALLBACK, 'instagram-search-redirected'],
    [{ json: [] }, FALLBACK, shape],
    [{ json: { data: null } }, FALLBACK, shape],
    [answer(null), FALLBACK, shape],
    [answer({ hashtags: [], places: [] }), FALLBACK, shape],
    [answer({ users: [{ user: { id: 'relay-only', username: 'ada_fixture' } }] }), FALLBACK, shape],
    [answer({ users: [], hashtags: {} }), FALLBACK, shape],
    [answer({ users: [], places: [{ place: {} }] }), FALLBACK, shape]
  ]) {
    await refuses(page, 'instagram.search', { query: 'ada' }, { respond: () => fixture }, code, reason, 1);
  }
  await refuses(page, 'instagram.search_hashtags', { query: 'ada' },
    { respond: () => answer({ users: [], hashtags: [{ hashtag: {} }] }) }, FALLBACK, shape, 1);
  for (const [slug, query] of [['instagram.search', ' '], ['instagram.search_users', ' '], ['instagram.search_hashtags', ' ## ']]) {
    await refuses(page, slug, { query }, {}, 'RECIPE_SCHEMA_INVALID', 'instagram-query-required', 0);
  }
});

const profile = { pk: '401', username: 'Ada.Fixture', full_name: 'Ada </script> Fixture', biography: 'First line\nSecond "line"', is_private: false,
  is_verified: true, profile_pic_url: 'https://cdn.fixture.example/ada.jpg', follower_count: 1234567, following_count: 12, all_media_count: null };
function profileHtml(user, description = '1.2M Followers, 11 Following, 8,692 Posts - See Instagram photos and videos from Ada (&#064;ada.fixture)') {
  const data = value => '<script type="application/json" data-sjs>' + JSON.stringify({ require: [['RelayPrefetchedStreamCache', 'next', [],
    ['adp_fixture', { __bbox: { complete: true, result: { data: { xig_user_by_username: value } } } }]]] }).replace(/</g, '\\u003C') + '</script>';
  return '<html><head><meta property="og:description" content="' + description + '" /></head><body>'
    + data({ pk: '401', polaris_ordered_timeline_connection: { edges: [] } }) + data(user) + '</body></html>';
}
const profileResult = { username: 'Ada.Fixture', full_name: 'Ada </script> Fixture', biography: 'First line\nSecond "line"',
  url: origin + '/Ada.Fixture/', profile_pic_url: 'https://cdn.fixture.example/ada.jpg', follower_count: 1234567, following_count: 12,
  post_count: 8692, verified: true };
const profilePage = createBoundReadPage({ app: 'instagram', url: origin + '/explore/', cookies, scripts: signedIn, secrets,
  respond: () => ({ text: profileHtml(profile) }) });

test('a profile comes from the public page, read without cookies', async () => {
  const { result, requests } = await profilePage.checkGuards('instagram.get_user_profile', { username: '@ada.fixture/' });
  assert.deepEqual(result.data, { user: profileResult });
  assert.equal(requests.length, 1);
  const { source, url, method, credentials, headers } = requests[0];
  assert.deepEqual({ source, url, method, credentials, headers }, { source: 'page', url: origin + '/ada.fixture/', method: 'GET', credentials: 'omit',
    headers: { Accept: 'text/html', 'Accept-Language': 'en-US,en;q=0.9' } });
});

test('profile counts prefer the record and fall back to the description', async () => {
  const hidden = { ...profile, is_verified: false, follower_count: null, following_count: null };
  for (const [html, counts] of [
    [profileHtml({ ...profile, all_media_count: 8701 }), [1234567, 12, 8701, true]],
    [profileHtml({ ...profile, follower_count: 0, following_count: 0, all_media_count: 0 }), [0, 0, 0, true]],
    [profileHtml(hidden), [1200000, 11, 8692, false]],
    [profileHtml(hidden, '1 Follower, 0 Following, 1 Post - See Instagram photos'), [1, 0, 1, false]],
    [profileHtml(hidden, 'Fixture'), [null, null, null, false]]
  ]) {
    const { result } = await profilePage.invoke('instagram.get_user_profile', { username: 'ada.fixture' }, { respond: () => ({ text: html }) });
    const user = result.data.user;
    assert.deepEqual([user.follower_count, user.following_count, user.post_count, user.verified], counts);
  }
});

test('a profile read refuses other profiles, error pages and bad names', async () => {
  // The request has no cookies, so none of these may count as a signed-out user or a retired route.
  for (const fixture of [
    { text: profileHtml({ ...profile, username: 'someone.else' }) },
    { text: profileHtml(null) },
    { text: '<script type="application/json">{"canonicalRouteName":"comet.igweb.PolarisErrorRoute"}</script>' },
    { text: '<html><meta property="og:title" content="Sign in"><meta property="og:description" content="1 Followers, 2 Following, 3 Posts"></html>' },
    { type: 'opaqueredirect' }, { status: 401 }, { status: 403 }, { status: 404 }, { status: 410 }
  ]) {
    await refuses(profilePage, 'instagram.get_user_profile', { username: 'ada.fixture' }, { respond: () => fixture },
      FALLBACK, 'instagram-profile-not-public', 1);
  }
  await refuses(profilePage, 'instagram.get_user_profile', { username: 'ada.fixture' }, { respond: () => ({ status: 429 }) }, 'RECIPE_RATE_LIMITED', undefined, 1);
  for (const username of ['@', 'ada/followers', 'ada?x=1', 'ada fixture', '..', 'a'.repeat(31)]) {
    await refuses(profilePage, 'instagram.get_user_profile', { username }, {}, 'RECIPE_SCHEMA_INVALID', undefined, 0);
  }
});

test('a post read keeps its page request and checks the shortcode', async () => {
  // The caption names another account and holds text that looks like markup and like an entity.
  const quote = '&quot;Ada&#x2019;s &quot;first&quot; post\n(&#064;grace.fixture): 1 &lt; 2 &gt; 0, &amp;#064; &#x1f31f;&quot;';
  const english = '2M likes, 7,254 comments - ada_fixture on December 7, 2026: ';
  const html = (shortcode, { owner = '/ada_fixture', stats = english } = {}) => '<html><head><meta property="og:url" content="' + origin + owner + '/p/' + shortcode + '/" />'
    + '<meta property="og:title" content="Ada (&#064;other.fixture) on Instagram: ' + quote + '" />'
    + '<meta property="og:image" content="https://cdn.fixture.example/post.jpg?a=1&amp;b=2" />'
    + '<meta property="og:description" content="' + stats + quote + '. " /></head></html>';
  const page = createBoundReadPage({ app: 'instagram', url: origin + '/', cookies, secrets, respond: () => ({ text: html('B') }) });
  const { result, requests } = await page.checkGuards('instagram.get_post', { media_id: '1' });
  assert.deepEqual(requests.map(({ url, method }) => method + ' ' + url), ['GET ' + origin + '/p/B/']);
  assert.deepEqual(result.data, { post: { media_id: '1', shortcode: 'B', caption: 'Ada\u2019s "first" post (@grace.fixture): 1 < 2 > 0, &#064; \u{1f31f}',
    url: origin + '/ada_fixture/p/B/', image_url: 'https://cdn.fixture.example/post.jpg?a=1&b=2', author: { username: 'ada_fixture', full_name: '' } } });
  // The description pattern is English only, and the display name in the title is not a handle.
  const italian = '2M Mi piace, 7.254 commenti - ada_fixture il 7 dicembre 2026: ';
  for (const [parts, username] of [[{ stats: italian }, 'ada_fixture'], [{ owner: '' }, 'ada_fixture'], [{ owner: '', stats: italian }, '']]) {
    const { result: { data } } = await page.invoke('instagram.get_post', { media_id: '1' }, { respond: () => ({ text: html('B', parts) }) });
    assert.equal(data.post.author.username, username);
  }
  for (const [fixture, reason] of [[{ text: html('C') }, 'instagram-public-html-shape-mismatch'],
    [{ status: 404 }, 'instagram-post-unavailable'], [{ status: 410 }, 'instagram-post-unavailable']]) {
    await refuses(page, 'instagram.get_post', { media_id: '1' }, { respond: () => fixture }, FALLBACK, reason, 1);
  }
});
