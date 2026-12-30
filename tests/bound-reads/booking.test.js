'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');
const { createBoundReadPage } = require('../helpers/bound-read-harness.js');
const { matchRequest } = require('../../extension/utils/capability-page-kit.js');

const origin = 'https://www.booking.com';
const SEARCH = 'booking.navigate_to_search';
const PROPERTY = 'booking.navigate_to_property';
const csrf = 'fixture-csrf-token';
const stay = { checkin: '2027-08-20', checkout: '2027-08-22' };
const searchArgs = { destination: 'Fixture City & More', ...stay };
const propertyArgs = { page_name: 'fixture-hotel', country_code: 'US', ...stay };
const searchUrl = origin + '/searchresults.html?ss=Fixture%20City%20%26%20More&checkin=2027-08-20&checkout=2027-08-22'
  + '&group_adults=2&group_children=0&no_rooms=1';
const propertyUrl = origin + '/hotel/us/fixture-hotel.html?checkin=2027-08-20&checkout=2027-08-22';

const store = data => '<script type="application/json">' + JSON.stringify(data) + '</script>';
const session = store({ csrfToken: csrf, userIdentity: { userId: 7 } });
// Shaped like a search page captured on 2026-12-05. Its Apollo cache names the search by its GraphQL input, which has
// no rooms or children. The stay that Booking applied is in searchMeta.
const applied = { dates: { ...stay, lengthOfStayInDays: 2 }, nbRooms: 1, nbAdults: 2, nbChildren: 0, childrenAges: [] };
const input = { dates: stay, location: { destId: 0, destType: 'NO_DEST_TYPE', searchString: searchArgs.destination }, nbAdults: 2,
  pagination: { offset: 0, rowsPerPage: 25 } };
const searchKey = input => 'search(' + JSON.stringify({ input }) + ')';
const results = (searchMeta = applied, key = searchKey(input)) => session + store({ ROOT_QUERY: { __typename: 'Query',
  searchQueries: { __typename: 'SearchQueries', [key]: { results: [], pagination: { nbResultsTotal: 0 }, searchMeta } } } });
const property = href => '<head><link rel="canonical" href="' + href + '"></head>' + session;
// The body that Booking's bot check served to an anonymous visitor on 2026-12-28.
const challenge = '<html><head><title></title></head><body><div id="challenge-container"></div></body></html>';

const pageFor = respond => createBoundReadPage({ app: 'booking', url: origin + '/index.html', secrets: [csrf], respond });

async function refuses(slug, args, fixture, reason, code = 'RECIPE_DOM_FALLBACK_PENDING') {
  const { result, requests } = await pageFor(() => fixture).invoke(slug, args);
  assert.equal(result.success, false, reason);
  assert.equal(result.reason, reason);
  assert.equal(result.code, code);
  assert.equal(result.data, undefined);
  return requests;
}

test('Booking search and property addresses are checked with one request and leave the tab in place', async () => {
  for (const [slug, args, url, text] of [
    [SEARCH, searchArgs, searchUrl, results()],
    [PROPERTY, propertyArgs, propertyUrl, property(origin + '/hotel/us/fixture-hotel.html')]
  ]) {
    const { result, requests } = await pageFor(() => ({ text })).checkGuards(slug, args);
    assert.deepEqual(result.data, { url, navigated: false });
    assert.deepEqual(requests.map(({ source, method, url, credentials, body, headers }) => ({ source, method, url, credentials, body, headers })),
      [{ source: 'page', method: 'GET', url, credentials: 'include', body: null, headers: { Accept: 'text/html' } }]);
  }
});

test('Booking search refuses a page for another destination or stay', async () => {
  const party = { ...searchArgs, adults: 3, rooms: 2 };
  const accepted = await pageFor(() => ({ text: results({ ...applied, nbAdults: 3, nbRooms: 2 }) })).invoke(SEARCH, party);
  assert.equal(accepted.result.success, true);
  assert.equal(accepted.requests[0].url, searchUrl.replace('group_adults=2', 'group_adults=3').replace('no_rooms=1', 'no_rooms=2'));

  // The key keeps the requested stay here, so only the applied one can tell.
  for (const other of [
    { dates: { ...stay, checkin: '2027-08-19' } }, { dates: { ...stay, checkout: '2027-08-23' } }, { dates: null },
    { nbAdults: 1 }, { nbRooms: 2 }, { nbChildren: 2, childrenAges: [3, 4] }
  ]) await refuses(SEARCH, searchArgs, { text: results({ ...applied, ...other }) }, 'booking-search-not-applied');
  for (const page of [
    results(null), results(applied, 'search({"input"'), results(applied, searchKey({ ...input, location: null })),
    results(applied, searchKey({ ...input, location: { ...input.location, searchString: 'Other City' } }))
  ]) await refuses(SEARCH, searchArgs, { text: page }, 'booking-search-not-applied');
});

test('Booking tells a search without results from a page that is not a search page', async () => {
  await refuses(SEARCH, searchArgs, { text: session + store({ ROOT_QUERY: { __typename: 'Query' } }) }, 'booking-search-no-results');
  for (const text of [session, '<html>Sign in</html>']) await refuses(SEARCH, searchArgs, { text }, 'booking-search-results-missing');
});

test('Booking reads may request only a search page or a property page', () => {
  for (const [slug, allowed, refused] of [
    [SEARCH, '/searchresults.html', ['/searchresults.de.html', '/hotel/us/fixture-hotel.html']],
    [PROPERTY, '/hotel/us/fixture-hotel.html', ['/hotel/us/fixture-hotel', '/hotel/us/reviews/fixture-hotel.html', '/hotel/us.html', '/searchresults.html']]
  ]) {
    const match = path => !!matchRequest(pageFor().handlers[slug].boundRead.requests, { method: 'GET', url: origin + path }, origin);
    assert.equal(match(allowed), true, allowed);
    for (const path of refused) assert.equal(match(path), false, path);
  }
});

test('Booking property accepts its own page in any language or letter case and refuses another one', async () => {
  for (const [page_name, page] of [
    ['fixture-hotel', '/hotel/us/fixture-hotel.html'], ['fixture-hotel', '/hotel/us/fixture-hotel.de.html'],
    ['fixture-hotel', '/hotel/us/fixture-hotel.en-gb.html'], ['Fixture-Hotel', '/hotel/us/fixture-hotel.html']
  ]) {
    const { result } = await pageFor(() => ({ text: property(origin + page) })).invoke(PROPERTY, { page_name, country_code: 'us' });
    assert.deepEqual(result.data, { url: origin + '/hotel/us/' + page_name + '.html', navigated: false });
  }
  for (const href of [origin + '/hotel/us/other-hotel.html', origin + '/hotel/fr/fixture-hotel.html', origin + '/searchresults.html',
    'https://other.example/hotel/us/fixture-hotel.html']) {
    await refuses(PROPERTY, propertyArgs, { text: property(href) }, 'booking-property-mismatch');
  }
  await refuses(PROPERTY, propertyArgs, { text: session }, 'booking-property-mismatch');
});

test('Booking reports the bot check, a redirect and a missing page as failures of its own', async () => {
  for (const [slug, args, text] of [
    [SEARCH, searchArgs, results()], [PROPERTY, propertyArgs, property(origin + '/hotel/us/fixture-hotel.html')]
  ]) {
    await refuses(slug, args, { status: 202, text: challenge }, 'booking-verification-required');
    await refuses(slug, args, { status: 202, text }, 'booking-verification-required');
    await refuses(slug, args, { text: challenge }, 'booking-verification-required');
    await refuses(slug, args, { type: 'opaqueredirect' }, 'booking-page-redirected');
    for (const status of [404, 410]) await refuses(slug, args, { status }, 'booking-page-not-found');
  }
});

test('Booking refuses invalid arguments before any request', async () => {
  for (const [slug, args, reason] of [
    [SEARCH, { ...searchArgs, checkin: '20 August' }, 'booking-invalid-dates'],
    [SEARCH, { ...searchArgs, checkout: '2027-02-30' }, 'booking-invalid-dates'],
    [SEARCH, { ...searchArgs, checkout: stay.checkin }, 'booking-invalid-dates'],
    [PROPERTY, { ...propertyArgs, checkin: '2027-8-20' }, 'booking-invalid-dates'],
    [PROPERTY, { ...propertyArgs, country_code: '..' }, 'booking-invalid-country-code'],
    [PROPERTY, { ...propertyArgs, country_code: 'usa' }, 'booking-invalid-country-code']
  ]) assert.deepEqual(await refuses(slug, args, undefined, reason, 'RECIPE_SCHEMA_INVALID'), [], reason);

  const encoded = await pageFor(() => ({ text: property(origin + '/hotel/us/x.html') })).invoke(PROPERTY, { page_name: '../a?b#c', country_code: 'us' });
  assert.equal(encoded.requests[0].url, origin + '/hotel/us/..%2Fa%3Fb%23c.html');
});
