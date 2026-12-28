'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');
const { createBoundReadPage } = require('../helpers/bound-read-harness.js');

const origin = 'https://www.tripadvisor.com';
const AWARDS = 'tripadvisor.get_restaurant_awards';
const args = { location_id: 1234567 };

// The field layout follows the OpenTabs Tripadvisor plugin and algo7/TripAdvisor-Review-Scraper.
const star = { award_name: 'michelin_stars_1', award_title: 'MICHELIN', yearOfAward: '2026',
  description: 'One Star: High quality cooking', awardIconUrl: 'https://fixture.example/star.svg' };
const green = { award_name: 'michelin_green_star', award_title: 'MICHELIN', yearOfAward: '2025', description: null };
const entry = { awardHeader: 'MICHELIN Guide', awardReadMore: 'Read more', awards: [star, green],
  summaries: [{ text: 'A fixture review.', externalUrl: 'https://guide.example/fixture' }] };
const answer = (...entries) => ({ json: [{ data: { RestaurantAwards_getRestaurantAwards: entries } }] });
const pageFor = respond => createBoundReadPage({ app: 'tripadvisor', url: origin + '/Restaurant_Review-g1-d1234567-Reviews-Fixture.html',
  cookies: 'TASID=fixture-session', secrets: ['fixture-session'], respond });

test('Tripadvisor awards come from the stored query for one restaurant', async () => {
  const { result, requests } = await pageFor(() => answer(entry)).checkGuards(AWARDS, args);
  assert.deepEqual(result.data, { awards: [
    { award_name: 'michelin_stars_1', award_title: 'MICHELIN', year: '2026', description: 'One Star: High quality cooking',
      summary: 'A fixture review.', external_url: 'https://guide.example/fixture' },
    { award_name: 'michelin_green_star', award_title: 'MICHELIN', year: '2025', description: '', summary: '', external_url: '' }
  ] });
  assert.deepEqual(requests.map(({ source, method, url, credentials, headers, body }) =>
    ({ source, method, url, credentials, headers, body: JSON.parse(body) })), [{
    source: 'page', method: 'POST', url: origin + '/data/graphql/ids', credentials: 'include',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: [{ variables: { ids: [1234567] }, extensions: { preRegisteredQueryId: '496720f897546a4e' } }]
  }]);

  const plain = await pageFor(() => answer({ ...entry, awards: [star], summaries: null })).invoke(AWARDS, args);
  assert.deepEqual(plain.result.data.awards, [{ ...result.data.awards[0], summary: '', external_url: '' }]);

  // The plugin marks every award field as optional, so a name or a title alone is still an award.
  const partial = await pageFor(() => answer({ awards: [{ award_name: 'michelin_stars_2' }, { award_title: 'MICHELIN' }] })).invoke(AWARDS, args);
  const blank = { award_name: '', award_title: '', year: '', description: '', summary: '', external_url: '' };
  assert.deepEqual(partial.result.data, { awards: [{ ...blank, award_name: 'michelin_stars_2' }, { ...blank, award_title: 'MICHELIN' }] });
});

test('A restaurant without awards is an empty list', async () => {
  const none = { awardHeader: null, awardReadMore: null, summaries: null };
  for (const fixture of [answer(), answer(null), answer({ ...none, awards: null }), answer({ ...none, awards: [] })]) {
    const { result } = await pageFor(() => fixture).invoke(AWARDS, args);
    assert.deepEqual(result.data, { awards: [] }, JSON.stringify(result));
  }
});

test('Tripadvisor awards refuse an answer that is not the awards of one restaurant', async () => {
  const data = answer(entry).json[0].data;
  const cases = [
    ['tripadvisor-awards-query-retired', { json: [{ errors: [{ message: 'PersistedQueryNotFound' }] }] }],
    ['tripadvisor-awards-query-failed', { json: [{ data, errors: [{ message: 'Fixture error' }] }] }],
    ['tripadvisor-verification-required', { status: 403 }],
    ['tripadvisor-awards-redirected', { type: 'opaqueredirect' }],
    ...[{ json: [] }, { json: { data } }, { json: [{ data }, { data }] }, { json: [null] }, { json: [{ data: null }] }, { json: [{ data: {} }] },
      { json: [{ data: { RestaurantAwards_getRestaurantAwards: null } }] }, answer(entry, entry), answer({}), answer('michelin'),
      answer({ awards: star }), answer({ awards: [star, null] }), answer({ awards: [{ yearOfAward: '2026' }] })
    ].map(fixture => ['tripadvisor-awards-shape-mismatch', fixture])
  ];
  for (const [reason, fixture] of cases) {
    const { result } = await pageFor(() => fixture).invoke(AWARDS, args);
    assert.equal(result.success, false, JSON.stringify(fixture));
    assert.equal(result.code, 'RECIPE_DOM_FALLBACK_PENDING');
    assert.equal(result.reason, reason, JSON.stringify(fixture));
    assert.equal(result.data, undefined);
  }
});

test('Tripadvisor awards keep the code of an HTTP failure', async () => {
  for (const [status, code] of [[401, 'RECIPE_LOGGED_OUT'], [429, 'RECIPE_RATE_LIMITED'], [503, 'RECIPE_HTTP_5XX']]) {
    const { result } = await pageFor(() => ({ status })).invoke(AWARDS, args);
    assert.equal(result.success, false);
    assert.equal(result.code, code);
    assert.equal(result.reason, 'http-' + status);
  }
});

test('Tripadvisor awards need a positive location ID', async () => {
  for (const location_id of [0, -5]) {
    const { result, requests } = await pageFor(() => answer(entry)).invoke(AWARDS, { location_id });
    assert.equal(result.code, 'RECIPE_SCHEMA_INVALID');
    assert.equal(result.reason, 'tripadvisor-invalid-location-id');
    assert.deepEqual(requests, []);
  }
});
