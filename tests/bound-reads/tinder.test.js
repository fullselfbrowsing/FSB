'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');
const { createBoundReadPage } = require('../helpers/bound-read-harness.js');

const origin = 'https://tinder.com';
const api = 'https://api.gotinder.com';
const token = 'fixture-api-token';
const deviceId = 'fixture-device-id';
const me = '5a0000000000000000000001';
const ada = '5a0000000000000000000002';
const eve = '5a0000000000000000000003';
const matchId = me + ada;
const school = { type: 'school', string: 'Fixture College' };

const rawPhoto = { id: 'photo-1', url: 'https://images.example/original.jpg', type: 'image', score: 0.5,
  processedFiles: [{ url: 'https://images.example/640.jpg', height: 800, width: 640 }] };
const photo = { id: 'photo-1', url: 'https://images.example/original.jpg',
  processedFiles: [{ url: 'https://images.example/640.jpg', height: 800, width: 640 }] };
const rawAda = { _id: ada, name: 'Ada', bio: 'Climber', birth_date: '1994-12-28T00:00:00.000Z', gender: 1,
  badges: [{ type: 'selfie_verified' }], jobs: [{ company: { id: 'c1', name: 'Fixture Ltd' }, title: { name: 'Engineer' } }, { title: { name: 'Coach' } }],
  schools: [{ id: 's1', name: 'Fixture College' }], photos: [rawPhoto], hidden_field: 'internal' };
const adaProfile = { id: ada, name: 'Ada', bio: 'Climber', birth_date: '1994-12-28T00:00:00.000Z', gender: 1,
  jobs: [{ company: 'Fixture Ltd', title: 'Engineer' }, { company: '', title: 'Coach' }], schools: [{ name: 'Fixture College' }],
  photos: [photo], verified: true, distance_mi: null };
// Eve hides her gender and distance and is not verified.
const eveProfile = { id: eve, name: 'Eve', bio: '', birth_date: '', gender: null, jobs: [], schools: [], photos: [], verified: false, distance_mi: null };

const reads = {
  get_current_user: {
    path: '/v2/profile?include=user',
    rule: { path: '/v2/profile', query: { include: ['user'] } },
    json: { meta: { status: 200 }, data: { user: { _id: me, name: 'Sam', bio: 'Hi', birth_date: '1990-01-02T00:00:00.000Z', gender: 0,
      custom_gender: 'Custom', badges: [{ type: 'selfie_not_verified' }], photos: [], jobs: [], schools: [], age_filter_min: 25, age_filter_max: 40,
      distance_filter: 30, gender_filter: -1, discoverable: false, create_date: '2020-05-06T00:00:00.000Z', email: 'internal@fixture.example',
      user_interests: { selected_interests: [{ id: 'it_1', name: 'Hiking' }] } } } },
    data: { profile: { id: me, name: 'Sam', bio: 'Hi', birth_date: '1990-01-02T00:00:00.000Z', gender: 0, jobs: [], schools: [], photos: [],
      verified: false, distance_mi: null, custom_gender: 'Custom', age_filter_min: 25, age_filter_max: 40, distance_filter: 30, gender_filter: -1,
      discoverable: false, create_date: '2020-05-06T00:00:00.000Z', interests: ['Hiking'] } },
    malformed: [{}, { user: null }, { user: { name: 'Sam' } }]
  },
  get_fast_match_count: {
    path: '/v2/fast-match/count',
    rule: { path: '/v2/fast-match/count' },
    json: { meta: { status: 200 }, data: { count: 99, is_range: true } },
    data: { count: 99, is_range: true },
    malformed: [{}, { count: null }, { count: '99' }]
  },
  get_fast_match_preview: {
    path: '/v2/fast-match/teasers',
    rule: { path: '/v2/fast-match/teasers' },
    json: { meta: { status: 200 }, data: { results: [
      { type: 'user', user: { _id: eve, photos: [rawPhoto, { ...rawPhoto, id: 'photo-2' }] }, teaser: school },
      { type: 'user', user: { id: ada, photos: [] } },
      { type: 'user', user: { photos: [] } }] } },
    data: { preview: [{ user_id: eve, teaser: 'Fixture College', photo }, { user_id: ada, teaser: '', photo: null },
      { user_id: '', teaser: '', photo: null }], count: 3, may_have_more: true },
    // The last one is what the singular route returns.
    malformed: [{}, { results: [{ type: 'user' }] }, { count: 3, is_range: false, teaser_url: 'https://images.example/blur.jpg' }]
  },
  get_recommendations: {
    path: '/v2/recs/core?locale=en',
    rule: { path: '/v2/recs/core' },
    json: { meta: { status: 200 }, data: { results: [
      { type: 'user', user: rawAda, distance_mi: 7, content_hash: 'hash-1', s_number: 1234,
        teasers: [{ type: 'job', string: 'Engineer', id: 'x' }, school], teaser: school },
      { type: 'duo', duo: {} },
      { type: 'user', _id: 'card-2', user: { id: eve, name: 'Eve' }, content_hash: 'hash-2', teaser: { ...school, id: 'x' } },
      { type: 'user', user: { _id: me, name: 'Eve' } }] } },
    data: { recommendations: [
      { profile: { ...adaProfile, distance_mi: 7 }, content_hash: 'hash-1', s_number: 1234, teasers: [{ type: 'job', string: 'Engineer' }, school] },
      { profile: eveProfile, content_hash: 'hash-2', s_number: null, teasers: [school] },
      { profile: { ...eveProfile, id: me }, content_hash: '', s_number: null, teasers: [] }], count: 3 },
    malformed: [{}, { results: {} }, { results: [{ type: 'user', user: { name: 'No ID' } }] }]
  },
  get_user: {
    args: { user_id: ada },
    path: '/user/' + ada,
    rule: { path: '/user/*' },
    json: { status: 200, results: { ...rawAda, distance_mi: 0 } },
    data: { profile: { ...adaProfile, distance_mi: 0 } }
  },
  list_matches: {
    args: { count: 2, page_token: 'next/page+1=' },
    path: '/v2/matches?count=2&locale=en&is_tinder_u=false&page_token=next%2Fpage%2B1%3D',
    rule: { path: '/v2/matches' },
    json: { meta: { status: 200 }, data: { next_page_token: 'token-3', matches: [
      { _id: 'closed-match', closed: true, dead: false, person: rawAda },
      { _id: matchId, closed: false, dead: false, person: rawAda, created_date: '2026-12-01T10:00:00.000Z',
        last_activity_date: '2026-12-02T10:00:00.000Z', archive_at: 1, message_count: 4,
        messages: [{ _id: 'message-1', match_id: matchId, from: ada, to: me, message: 'Hello', sent_date: '2026-12-02T10:00:00.000Z', timestamp: 1 }] },
      { _id: 'dead-match', closed: false, dead: true, person: rawAda },
      { _id: 'group-match', other_group_participants: [{ _id: eve }] }] } },
    data: { matches: [
      { id: matchId, person: adaProfile, created_date: '2026-12-01T10:00:00.000Z', last_activity_date: '2026-12-02T10:00:00.000Z', archived: false,
        message_count: 4, may_have_older_messages: true,
        messages: [{ id: 'message-1', match_id: matchId, from: ada, to: me, message: 'Hello', sent_date: '2026-12-02T10:00:00.000Z' }] },
      { id: 'group-match', person: null, created_date: '', last_activity_date: '', archived: false, message_count: null, may_have_older_messages: true, messages: [] }],
      next_page_token: 'token-3', count: 2 },
    malformed: [{}, { matches: {} }, { matches: [{ person: rawAda }] }]
  }
};

function openTinder(respond, stored = {}) {
  const localStorage = { 'TinderWeb/APIToken': token, 'TinderWeb/uuid': deviceId,
    'TinderWeb/ConfigService': { levers: { 'integrity.agent_signals_enabled': [false, '', 'boolean', 1], 'integrity.csh_v1_enabled': [false, '', 'boolean', 1] } },
    ...stored };
  return createBoundReadPage({ app: 'tinder', url: origin + '/app/recs', secrets: [token, deviceId], localStorage, respond });
}

for (const [action, read] of Object.entries(reads)) {
  const slug = 'tinder.' + action;
  const refuses = async (json, reason) => {
    const { result } = await openTinder(() => ({ json })).invoke(slug, read.args);
    assert.deepEqual([result.success, result.reason, result.data], [false, reason, undefined], JSON.stringify(json));
  };

  test(slug + ' sends one request with the session of the page', async () => {
    const page = openTinder(() => ({ json: read.json }));
    assert.deepEqual(page.handlers[slug].boundRead.requests, [{ method: 'GET', origin: api, ...read.rule }]);
    const { result, requests } = await page.checkGuards(slug, read.args);
    assert.deepEqual(result.data, read.data);
    assert.deepEqual(requests, [{
      source: 'page', url: api + read.path, method: 'GET', body: null, credentials: 'omit', mode: 'cors', redirect: 'manual',
      headers: { Accept: 'application/json', 'X-Auth-Token': token, 'persistent-device-id': deviceId, platform: 'web', 'app-version': '1074500',
        'tinder-version': '7.45.0', 'x-supported-image-formats': 'webp,jpeg' }
    }]);
  });

  test(slug + ' refuses a reply that does not fit the request', async () => {
    const failed = read.json.meta ? { ...read.json, meta: { status: 500 } } : { ...read.json, status: 500 };
    await refuses(failed, 'tinder-error-response');
    await refuses({ ...read.json, error: 'fixture' }, 'tinder-error-response');
    await refuses([], 'tinder-api-shape-mismatch');
    for (const data of read.malformed || []) await refuses({ meta: { status: 200 }, data }, 'tinder-api-shape-mismatch');
    // Only a profile by ID names one resource. For the others, the router must learn that the route is gone.
    for (const [status, code] of [[404, 'RECIPE_HTTP_NOT_FOUND'], [410, 'RECIPE_ENDPOINT_RETIRED']]) {
      const { result } = await openTinder(() => ({ status })).invoke(slug, read.args);
      assert.deepEqual([result.code, result.reason], action === 'get_user'
        ? ['RECIPE_DOM_FALLBACK_PENDING', 'tinder-user-unavailable'] : [code, 'http-' + status]);
    }
  });

  test(slug + ' needs a signed-in page without extra request checks', async () => {
    const levers = name => ({ 'TinderWeb/ConfigService': { levers: { [name]: [true, '', 'boolean', 1] } } });
    for (const [stored, code, reason] of [
      [{ 'TinderWeb/APIToken': '' }, 'RECIPE_LOGGED_OUT', 'tinder-signed-out'],
      [levers('integrity.agent_signals_enabled'), 'RECIPE_DOM_FALLBACK_PENDING', 'tinder-page-check-required'],
      [levers('integrity.csh_v1_enabled'), 'RECIPE_DOM_FALLBACK_PENDING', 'tinder-page-check-required']
    ]) {
      const { result, requests } = await openTinder(undefined, stored).invoke(slug, read.args);
      assert.deepEqual([result.code, result.reason, requests], [code, reason, []]);
    }
  });
}

test('A page without stored settings can still be read', async () => {
  const { result } = await openTinder(() => ({ json: reads.get_fast_match_count.json }), { 'TinderWeb/ConfigService': 'null' })
    .invoke('tinder.get_fast_match_count');
  assert.deepEqual(result.data, { count: 99, is_range: true });
});

test('A Tinder profile must be the requested one', async () => {
  const { result } = await openTinder(() => ({ json: { status: 200, results: { ...rawAda, _id: eve } } })).invoke('tinder.get_user', { user_id: ada });
  assert.deepEqual([result.success, result.reason], [false, 'tinder-api-shape-mismatch']);
});

test('With match expiration on, a Tinder match past its archive time is marked', async () => {
  const matches = [Date.now() - 60000, Date.now() + 3600000, null, undefined].map((archive_at, index) => ({ _id: 'match-' + index, archive_at }));
  const { result } = await openTinder(() => ({ json: { meta: { status: 200 }, data: { matches } } }),
    { 'TinderWeb/ConfigService': { levers: { 'postmatch.match_expiration_enabled': [true, '', 'boolean', 1] } } }).invoke('tinder.list_matches');
  assert.deepEqual(result.data.matches.map(match => match.archived), [true, false, false, false]);
});

test('Tinder lists report their end', async () => {
  const list = (json, slug, args) => openTinder(() => ({ json: { meta: { status: 200 }, data: json } })).invoke(slug, args);
  const last = await list({ matches: [] }, 'tinder.list_matches', {});
  assert.equal(last.requests[0].url, api + '/v2/matches?count=20&locale=en&is_tinder_u=false');
  assert.deepEqual(last.result.data, { matches: [], next_page_token: '', count: 0 });
  const waiting = await list({ timeout: 1800000 }, 'tinder.get_recommendations');
  assert.deepEqual(waiting.result.data, { recommendations: [], count: 0 });
  const exact = await list({ count: 3, is_range: false }, 'tinder.get_fast_match_count');
  assert.deepEqual(exact.result.data, { count: 3, is_range: false });
  // Without is_range, the page keeps its plus sign, so the count must not pass for exact.
  const unknown = await list({ count: 3 }, 'tinder.get_fast_match_count');
  assert.deepEqual(unknown.result.data, { count: 3, is_range: null });
});

test('Unusable Tinder arguments and the www host never send a request', async () => {
  const page = openTinder();
  for (const [slug, args] of [
    ...['', '..', 'recs', ada + '/x', ada + '?a=1', matchId].map(user_id => ['tinder.get_user', { user_id }]),
    ['tinder.get_user', {}], ['tinder.list_matches', { count: 0 }], ['tinder.list_matches', { count: 101 }], ['tinder.list_matches', { count: 1.5 }]
  ]) {
    for (const tier of ['T1a', 'T1b']) {
      const { result, requests } = await page.run(slug, args, { tier });
      assert.deepEqual([result.code, requests], ['RECIPE_SCHEMA_INVALID', []], JSON.stringify(args));
    }
  }
  const www = await page.run('tinder.get_current_user', {}, { origin: 'https://www.tinder.com', tabUrl: 'https://www.tinder.com/' });
  assert.deepEqual([www.result.code, www.requests], ['RECIPE_ORIGIN_MISMATCH', []]);
});
