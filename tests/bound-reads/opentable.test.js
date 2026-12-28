'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');
const { createBoundReadPage } = require('../helpers/bound-read-harness.js');

const origin = 'https://www.opentable.com';
const RESERVATIONS = 'opentable.list_reservations';
const RESTAURANT = 'opentable.get_restaurant';
const SEARCH = 'opentable.search_restaurants';
const QUERY_URL = origin + '/dapi/fe/gql?optype=query&opname=RestaurantsAvailability';

const token = 'fixture-csrf-token';
const secrets = [token, 'fixture-security-token', 'fixture-slot-hash', 'fixture-slot-token', '700100200', 'ada@fixture.example', 'Lovelace'];

// A browser keeps script text as it is, and mini-dom parses it, so the fixture escapes ampersands and tags.
const html = (state, csrf = token) => '<html><head><script id="primary-window-vars" type="application/json">'
  + JSON.stringify({ windowVariables: { __CSRF_TOKEN__: csrf, __INITIAL_STATE__: state } }).replace(/&/g, '&amp;').replace(/</g, '\\u003c')
  + '</script></head><body></body></html>';

const account = { gpid: 700100200, firstName: 'Ada', lastName: 'Lovelace', email: 'ada@fixture.example' };
const signedIn = userProfile => ({ authentication: { isAuthenticated: true, authFinished: true, useClientSideAuth: false }, header: { userProfile } });
// OpenTable's search pages look like this for everyone. The page adds the account later.
const accountLater = { authentication: { isAuthenticated: false, authFinished: false, useClientSideAuth: true }, header: { userProfile: null } };

function pageFor(respond, tabState = signedIn(account)) {
  return createBoundReadPage({ app: 'opentable', url: origin + '/r/fixture-house-springfield', html: html(tabState), secrets, respond });
}

async function refuses(page, slug, args, reason, code) {
  const { result } = await page.invoke(slug, args);
  assert.equal(result.success, false, reason);
  assert.equal(result.reason, reason);
  if (code) assert.equal(result.code, code);
  assert.equal(result.data, undefined);
}

// Reservations

const reservation = (confirmationNumber, dateTime, reservationState, more) => ({
  __typename: 'Reservation', confirmationNumber, confirmationId: confirmationNumber, dateTime, dinerFirstName: 'Ada', dinerLastName: 'Lovelace',
  isForPrimaryDiner: true, isPrivateDining: false, partySize: 2, points: 100, reservationState, reservationType: 'Standard',
  restaurantId: 410001, restaurantName: 'Fixture House', securityToken: 'fixture-security-token', ...more
});
const dashboard = more => ({ ...signedIn(account), diningDashboard: {
  hasError: false, nextPastReservationsUrl: null, upcomingInvites: [], pastInvites: [],
  upcomingReservations: [reservation(9001, '2027-03-05T19:30:00', 'Pending'),
    reservation(9002, '2027-03-09T12:00:00', 'CancelledWeb', { restaurantId: 410002, restaurantName: 'Caf\u00e9 & Bar', partySize: 6 })],
  pastReservations: [reservation(8001, '2026-11-02T18:15:00', 'AssumedSeated'), reservation(8002, '2026-10-01T20:00:00', 'NoShow'),
    reservation(8003, '2026-09-01T20:00:00', 'Cancelled')],
  ...more
} });
const reservationRow = (id, status, opentable_status, date, time, more) => ({ id, status, opentable_status, restaurant_id: '410001',
  restaurant_name: 'Fixture House', date, time, party_size: 2, ...more });
const reservationRows = [
  reservationRow('9001', 'upcoming', 'Pending', '2027-03-05', '19:30'),
  reservationRow('9002', 'cancelled', 'CancelledWeb', '2027-03-09', '12:00', { restaurant_id: '410002', restaurant_name: 'Caf\u00e9 & Bar', party_size: 6 }),
  reservationRow('8001', 'completed', 'AssumedSeated', '2026-11-02', '18:15'),
  reservationRow('8002', 'no_show', 'NoShow', '2026-10-01', '20:00'),
  reservationRow('8003', 'cancelled', 'Cancelled', '2026-09-01', '20:00')
];

test('OpenTable reservations come from the dashboard of the signed-in account', async () => {
  const page = pageFor(() => ({ text: html(dashboard()) }));
  const { result, requests } = await page.checkGuards(RESERVATIONS, {});
  assert.deepEqual(result.data, { reservations: reservationRows, truncated: false });
  assert.deepEqual(requests.map(({ method, url, credentials, headers, body }) => ({ method, url, credentials, headers, body })),
    [{ method: 'GET', url: origin + '/user/dining-dashboard', credentials: 'include', headers: { Accept: 'text/html' }, body: null }]);
});

test('OpenTable reservations apply the status and limit and say when more exist', async () => {
  const cases = [
    [{ status: 'upcoming' }, null, ['9001'], false],
    [{ status: 'completed' }, null, ['8001'], false],
    [{ status: 'cancelled' }, null, ['9002', '8003'], false],
    [{ status: 'cancelled', limit: 1 }, null, ['9002'], true],
    [{ limit: 5 }, null, ['9001', '9002', '8001', '8002', '8003'], false],
    [{ status: 'completed' }, '/user/dining-dashboard?fixture=2', ['8001'], true],
    [{ status: 'upcoming' }, '/user/dining-dashboard?fixture=2', ['9001'], false]
  ];
  for (const [args, nextPastReservationsUrl, ids, truncated] of cases) {
    const { result } = await pageFor(() => ({ text: html(dashboard({ nextPastReservationsUrl })) })).invoke(RESERVATIONS, args);
    assert.deepEqual([result.data.reservations.map(item => item.id), result.data.truncated], [ids, truncated], JSON.stringify(args));
  }
});

test('OpenTable reservations refuse a signed-out or different account', async () => {
  const answer = state => () => ({ text: html(state) });
  await refuses(pageFor(() => ({ type: 'opaqueredirect' })), RESERVATIONS, {}, 'opentable-signed-out', 'RECIPE_LOGGED_OUT');
  for (const change of [{ authentication: { isAuthenticated: false } }, { header: { userProfile: null } }]) {
    await refuses(pageFor(answer({ ...dashboard(), ...change })), RESERVATIONS, {}, 'opentable-signed-out', 'RECIPE_LOGGED_OUT');
  }
  await refuses(pageFor(answer(dashboard()), signedIn({ ...account, gpid: 700999999 })), RESERVATIONS, {}, 'opentable-account-mismatch');
  const noId = signedIn({ email: account.email });
  await refuses(pageFor(answer({ ...dashboard(), ...noId })), RESERVATIONS, {}, 'opentable-account-mismatch');
  await refuses(pageFor(answer({ ...dashboard(), ...noId }), noId), RESERVATIONS, {}, 'opentable-account-mismatch');
  const unnamed = await pageFor(answer(dashboard()), accountLater).invoke(RESERVATIONS, {});
  assert.deepEqual(unnamed.result.data.reservations, reservationRows);
});

test('OpenTable reservations refuse an incomplete dashboard', async () => {
  for (const more of [{ hasError: true }, { hasError: undefined }, { upcomingReservations: null }, { pastReservations: undefined }]) {
    await refuses(pageFor(() => ({ text: html(dashboard(more)) })), RESERVATIONS, {}, 'opentable-reservations-unavailable');
  }
  for (const more of [{ confirmationNumber: undefined }, { restaurantName: '' }, { dateTime: undefined },
    { reservationState: undefined }, { reservationState: '' }, { reservationState: { name: 'CancelledWeb' } }]) {
    const pastReservations = [reservation(8001, '2026-11-02T18:15:00', 'AssumedSeated', more)];
    await refuses(pageFor(() => ({ text: html(dashboard({ pastReservations })) })), RESERVATIONS, {}, 'opentable-reservation-shape-mismatch');
  }
  await refuses(pageFor(() => ({ status: 403, text: 'Access Denied' })), RESERVATIONS, {}, 'opentable-verification-required');
  await refuses(pageFor(() => ({ text: '<div id="sec-if-cpt-container"></div>' })), RESERVATIONS, {}, 'opentable-page-data-missing');
});

// Restaurants

const restaurant = (restaurantId, name, more) => ({
  restaurantId, name, description: 'Pasta &amp; wine.<br /> <br />Since 1999.', primaryCuisine: { name: 'Italian' },
  priceBand: { name: '$31 to $50', currencySymbol: '$', priceBandId: 3 }, neighborhood: { name: 'Old Town' },
  address: { line1: '1 Fixture Street', line2: '', city: 'Springfield', state: 'CA', postCode: '90000' },
  contactInformation: { phoneNumber: '5550100', formattedPhoneNumber: '(555) 555-0100' },
  statistics: { recentReservationCount: 3, reviews: { allTimeTextReviewCount: 1466, ratings: { overall: { rating: 4.7 } } } }, ...more
});
const restaurantRow = (id, name, more) => ({
  id, name, url: origin + '/restaurant/profile/' + id, description: 'Pasta & wine.\n\nSince 1999.', cuisine: 'Italian', price_range: '$31 to $50',
  neighborhood: 'Old Town', address: '1 Fixture Street, Springfield, CA, 90000', phone: '(555) 555-0100', rating: 4.7, review_count: 1466, ...more
});
const servedBy = otEnv => ({ domainId: 1, tld: 'com', otEnv, deploymentRegionKey: 'na' });
const defaults = { availabilityDate: '2027-01-08T00:00:00', availabilityTime: '2000-02-01T19:00:00', availabilityPartySize: 2 };

// OpenTable's own scripts drop an empty entry of a menu and read a missing list as an empty one.
const profile = (more, menus) => ({ ...signedIn(account), domain: servedBy('prod-sc2'), availability: defaults, restaurantProfile: {
  restaurant: restaurant(410001, 'Fixture House', {
    cuisines: [{ name: 'Italian' }, { name: 'Seafood' }], hoursOfOperation: 'Lunch\n<br />Mon-Fri 11:30 am-2:30 pm', diningStyle: 'Fine Dining',
    dressCode: 'Business Casual', parkingDetails: 'Valet', website: 'https://fixture-house.example/', type: 'GuestCenter', stateId: 1, maxAdvanceDays: 60,
    metro: { metroId: 4, displayName: 'Fixture Bay Area' },
    features: { permanentlyClosed: false, networkNonBookable: null, waitlistV2Only: false, waitlistV2Enabled: false, reservationMaxPartySize: 8 }, ...more
  }),
  menus: menus || { menuInfo: { url: 'https://menu.fixture-house.example/' }, menuData: [null, { title: 'Lunch', description: '', currency: { code: 'USD' },
    sections: [null, { title: 'Primi', description: 'Small plates', items: [
      { title: 'Calamari', description: 'lemon aioli', price: '16.00', variationGroups: null }, null,
      { title: 'Shrimp', description: null, price: null,
        variationGroups: [null, { items: null }, { items: [{ title: 'Half', price: '15.00' }, null, { title: 'Full', price: '24.00' }] }] }
    ] }, { title: 'Dolci', description: null, items: null }] }, { title: 'Dinner', description: null, currency: null, sections: null }] }
} });
const menusRow = [{ name: 'Lunch', description: '', currency_code: 'USD', sections: [{ name: 'Primi', description: 'Small plates', items: [
  { name: 'Calamari', description: 'lemon aioli', price: '16.00', options: [] },
  { name: 'Shrimp', description: '', price: null, options: [{ name: 'Half', price: '15.00' }, { name: 'Full', price: '24.00' }] }
] }, { name: 'Dolci', description: '', items: [] }] }, { name: 'Dinner', description: '', currency_code: '', sections: [] }];

const slot = (timeOffsetMinutes, more) => ({ isAvailable: true, timeOffsetMinutes, slotHash: 'fixture-slot-hash', slotAvailabilityToken: 'fixture-slot-token',
  pointsType: 'Standard', pointsValue: 100, type: 'Standard', attributes: ['default'], __typename: 'AvailableSlot', ...more });
const answered = (restaurantId, slots, noTimesReasons = []) => ({ restaurantId, restaurantAvailabilityToken: 'fixture-slot-token',
  availabilityDays: [null, { dayOffset: 1, noTimesReasons: [], slots: [slot(45)] }, { dayOffset: 0, noTimesReasons, slots }] });
const openSlots = [{ isAvailable: false, __typename: 'UnavailableSlot' }, null, slot(-15), slot(30, { type: 'Experience', attributes: ['outdoor', 'bar'] }), slot(300)];
const slotRows = [
  { date: '2027-01-08', time: '18:45', type: 'Standard', seating: ['default'] },
  { date: '2027-01-08', time: '19:30', type: 'Experience', seating: ['outdoor', 'bar'] },
  { date: '2027-01-09', time: '00:00', type: 'Standard', seating: ['default'] }
];

// Answers each request by its path, so that a page and the query can fail independently.
const server = (pages, query) => request => {
  const { pathname } = new URL(request.url);
  return request.method === 'POST' ? query : pages[pathname];
};
const answers = (...rows) => ({ json: { data: { availability: rows } } });
const checkedAt = more => ({ checked: true, reason: null, date: '2027-01-08', time: '19:00', party_size: 2, may_omit_times: true, ...more });
const PROFILE_PATH = '/restaurant/profile/410001';

// OpenTable's full list asks for the whole day in minutes and in quarter-hours. A search asks for the minutes only.
const day = (backwardMinutes, forwardMinutes, backwardTimeslots, forwardTimeslots) => ({ backwardMinutes, forwardMinutes, backwardTimeslots, forwardTimeslots });
const dayFrom19 = day(1140, 295, 76, 20);
const nearby = { backwardMinutes: 150, forwardMinutes: 150 };

function assertQuery(request, group, type, ids, date, time, partySize, range, databaseRegion = 'NA') {
  assert.deepEqual({ method: request.method, url: request.url, credentials: request.credentials, headers: request.headers }, {
    method: 'POST', url: QUERY_URL, credentials: 'include',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json', 'x-csrf-token': token, 'ot-page-group': group, 'ot-page-type': type }
  });
  assert.deepEqual(JSON.parse(request.body), {
    operationName: 'RestaurantsAvailability',
    variables: { restaurantIds: ids, date, time, partySize, databaseRegion, onlyPop: false, forwardDays: 0, requireTimes: false,
      requireTypes: ['Standard', 'Experience'], privilegedAccess: [], includeAvailableSpaces: false, restaurantAvailabilityTokens: [],
      loyaltyRedemptionTiers: [], ...range },
    extensions: { persistedQuery: { version: 1, sha256Hash: '9d41be178447f0688ceebc509e9e1d8b68c48c02e37a6a5fe313a8231975a4a0' } }
  });
}

test('OpenTable restaurant returns details, menus and open times', async () => {
  const page = pageFor(server({ [PROFILE_PATH]: { text: html(profile()) } }, answers(answered(410001, openSlots))));
  const { result, requests } = await page.checkGuards(RESTAURANT, { restaurant_id: '410001' });
  assert.deepEqual(result.data, {
    restaurant: restaurantRow('410001', 'Fixture House', {
      slots: slotRows, no_slots_reasons: [], cuisines: ['Italian', 'Seafood'], hours: 'Lunch\nMon-Fri 11:30 am-2:30 pm', dining_style: 'Fine Dining',
      dress_code: 'Business Casual', parking: 'Valet', website: 'https://fixture-house.example/', bookable: true, permanently_closed: false,
      max_party_size: 8, max_advance_days: 60, menus: menusRow, menu_url: 'https://menu.fixture-house.example/'
    }),
    availability: checkedAt()
  });
  assert.deepEqual(requests.map(request => [request.method, request.url]), [['GET', origin + PROFILE_PATH], ['POST', QUERY_URL]]);
  assertQuery(requests[1], 'rest-profile', 'restprofilepage', [410001], '2027-01-08', '19:00', 2, dayFrom19);
});

test('OpenTable restaurant asks for the given date and party size', async () => {
  const full = answers(answered(410001, [{ isAvailable: false }], ['AboveMaxPartySize']));
  const { result, requests } = await pageFor(server({ [PROFILE_PATH]: { text: html(profile({}, { menuData: null, menuInfo: null })) } }, full))
    .invoke(RESTAURANT, { restaurant_id: '410001', date: '2028-02-29', party_size: 12 });
  assertQuery(requests[1], 'rest-profile', 'restprofilepage', [410001], '2028-02-29', '19:00', 12, dayFrom19);
  const { slots, no_slots_reasons, menus, menu_url } = result.data.restaurant;
  assert.deepEqual({ slots, no_slots_reasons, menus, menu_url }, { slots: [], no_slots_reasons: ['AboveMaxPartySize'], menus: [], menu_url: '' });
  assert.deepEqual(result.data.availability, checkedAt({ date: '2028-02-29', party_size: 12 }));
});

test('OpenTable restaurant asks for the whole day when the page starts at another time', async () => {
  const cases = [
    ['11:40', {}, '2027-01-08', '11:40', day(700, 735, 46, 50), '11:10'],
    // Late in the evening the page starts at 23:30. That is no start for another date.
    ['23:30', {}, '2027-01-08', '23:30', day(1410, 25, 94, 2), '23:00'],
    ['23:30', { date: '2027-01-08' }, '2027-01-08', '23:30', day(1410, 25, 94, 2), '23:00'],
    ['23:30', { date: '2027-01-15' }, '2027-01-15', '19:00', dayFrom19, '18:30']
  ];
  for (const [pageTime, more, date, time, range, open] of cases) {
    const state = { ...profile(), availability: { ...defaults, availabilityTime: '2000-02-01T' + pageTime + ':00', availabilityPartySize: 4 } };
    const { result, requests } = await pageFor(server({ [PROFILE_PATH]: { text: html(state) } }, answers(answered(410001, [slot(-30)]))))
      .invoke(RESTAURANT, { restaurant_id: '410001', ...more });
    assertQuery(requests[1], 'rest-profile', 'restprofilepage', [410001], date, time, 4, range);
    assert.deepEqual(result.data.restaurant.slots.map(item => [item.date, item.time]), [[date, open]]);
    assert.deepEqual(result.data.availability, checkedAt({ date, time, party_size: 4 }));
  }
});

test('OpenTable restaurant is bookable when OpenTable itself would take a reservation', async () => {
  const cases = [
    [{ type: 'OTConnectPlus' }, true],
    [{ type: 'RestaurantApiPartner', features: null }, true],
    [{ features: { waitlistV2Only: false, waitlistV2Enabled: true } }, true],
    [{ features: { waitlistV2Only: true, waitlistV2Enabled: false } }, true],
    [{ features: { waitlistV2Only: true, waitlistV2Enabled: true } }, false],
    [{ features: { networkNonBookable: true } }, false],
    [{ stateId: 5 }, false],
    [{ metro: { metroId: 58 } }, false],
    [{ type: 'Listing' }, false]
  ];
  for (const [more, bookable] of cases) {
    const { result } = await pageFor(server({ [PROFILE_PATH]: { text: html(profile(more)) } }, answers(answered(410001, openSlots))))
      .invoke(RESTAURANT, { restaurant_id: '410001' });
    assert.equal(result.data.restaurant.bookable, bookable, JSON.stringify(more));
  }
});

test('OpenTable open times come from the database of the data centre that served the page', async () => {
  for (const [domain, region] of [[servedBy('prod-rs'), 'EU'], [servedBy('prod-sc2'), 'NA'], [undefined, 'NA']]) {
    const pages = { [PROFILE_PATH]: { text: html({ ...profile(), domain }) }, '/s': { text: html({ ...search(pair), domain }) } };
    const one = await pageFor(server(pages, answers())).invoke(RESTAURANT, { restaurant_id: '410001' });
    assertQuery(one.requests[1], 'rest-profile', 'restprofilepage', [410001], '2027-01-08', '19:00', 2, dayFrom19, region);
    const many = await pageFor(server(pages, answers())).invoke(SEARCH, { location: 'Springfield' });
    assertQuery(many.requests[1], 'search', 'multi-search', [410001, 410002], '2027-01-08', '19:00', 2, nearby, region);
  }
});

test('OpenTable restaurant keeps its details when the times cannot be read', async () => {
  const cases = [
    [{ status: 403, text: 'Access Denied' }, 'opentable-availability-http-403'],
    [{ status: 409 }, 'opentable-availability-http-409'],
    [{ type: 'opaqueredirect' }, 'opentable-availability-redirected'],
    [{ text: '<html>Sign in</html>' }, 'response-is-not-json'],
    [{ json: { errors: [{ message: 'PersistedQueryNotFound' }] } }, 'opentable-availability-error'],
    [{ json: { errors: [{ message: 'fixture' }], data: { availability: [answered(410001, [])] } } }, 'opentable-availability-error'],
    [{ json: { data: { availability: null } } }, 'opentable-availability-error']
  ];
  for (const [query, reason] of cases) {
    const { result } = await pageFor(server({ [PROFILE_PATH]: { text: html(profile()) } }, query)).invoke(RESTAURANT, { restaurant_id: '410001' });
    assert.equal(result.data.restaurant.name, 'Fixture House');
    assert.deepEqual([result.data.restaurant.slots, result.data.restaurant.no_slots_reasons], [null, [reason]]);
    assert.deepEqual(result.data.availability, checkedAt({ checked: false, reason }));
  }
  // Nothing is sent without the token of the page or without a date.
  for (const [text, reason] of [[html(profile(), null), 'opentable-availability-token-missing'],
    [html({ ...profile(), availability: {} }), 'opentable-availability-defaults-missing']]) {
    const { result, requests } = await pageFor(server({ [PROFILE_PATH]: { text } })).invoke(RESTAURANT, { restaurant_id: '410001' });
    assert.deepEqual([result.data.restaurant.slots, result.data.availability.reason, requests.length], [null, reason, 1]);
  }
  // Another restaurant's times, a missing day or a malformed slot are no answer. A listing takes no reservations.
  const listing = html(profile({ type: 'Listing', features: { permanentlyClosed: true } }));
  const noDay = { ...answered(410001, []), availabilityDays: [] };
  for (const rows of [[], [null], [answered(410009, openSlots)], [noDay], [answered(410001, [slot(-15), slot('15')])]]) {
    const { result } = await pageFor(server({ [PROFILE_PATH]: { text: listing } }, answers(...rows))).invoke(RESTAURANT, { restaurant_id: '410001' });
    const { slots, no_slots_reasons, bookable, permanently_closed } = result.data.restaurant;
    assert.deepEqual({ slots, no_slots_reasons, bookable, permanently_closed },
      { slots: null, no_slots_reasons: ['opentable-availability-no-answer'], bookable: false, permanently_closed: true });
    assert.deepEqual(result.data.availability, checkedAt({ checked: false, reason: 'opentable-availability-no-answer' }));
  }
});

test('OpenTable restaurant refuses another, removed or unreadable page', async () => {
  const cases = [
    [{ text: html(profile({ restaurantId: 410002 })) }, 'opentable-restaurant-id-mismatch'],
    [{ text: html(profile({ name: '' })) }, 'opentable-restaurant-shape-mismatch'],
    [{ text: html(accountLater) }, 'opentable-restaurant-shape-mismatch'],
    [{ text: '<div id="sec-if-cpt-container"></div>' }, 'opentable-page-data-missing'],
    [{ status: 403, text: 'Access Denied' }, 'opentable-verification-required'],
    [{ status: 404 }, 'opentable-restaurant-unavailable'],
    [{ status: 410 }, 'opentable-restaurant-unavailable'],
    [{ type: 'opaqueredirect' }, 'opentable-page-redirected']
  ];
  for (const [fixture, reason] of cases) {
    await refuses(pageFor(server({ [PROFILE_PATH]: fixture })), RESTAURANT, { restaurant_id: '410001' }, reason);
  }
});

const search = (restaurants, more) => ({ ...accountLater, domain: servedBy('prod-sc2'), availability: defaults,
  multiSearch: { isServerError: false, restaurants, totalRestaurantCount: restaurants.length, metro: { name: 'Fixture Bay Area' }, limit: 50, ...more } });
const pair = [restaurant(410001, 'Fixture House'), restaurant(410002, 'Second House', { description: null, statistics: null, priceBand: null })];
const pairRows = [restaurantRow('410001', 'Fixture House'),
  restaurantRow('410002', 'Second House', { description: '', rating: null, review_count: null, price_range: '' })];

test('OpenTable search returns the restaurants with their open times', async () => {
  const page = pageFor(server({ '/s': { text: html(search(pair, { totalRestaurantCount: 120 })) } },
    answers(answered(410002, [], ['BlockedAvailability']), answered(410001, openSlots))));
  const args = { location: ' Old  Town & Springfield ', date: '2027-01-08', time: '19:00', party_size: 2 };
  const { result, requests } = await page.checkGuards(SEARCH, args);
  assert.deepEqual(result.data, {
    area: 'Fixture Bay Area',
    restaurants: [{ ...pairRows[0], slots: slotRows, no_slots_reasons: [] }, { ...pairRows[1], slots: [], no_slots_reasons: ['BlockedAvailability'] }],
    total_results: 120, truncated: true, availability: checkedAt()
  });
  assert.deepEqual(requests.map(request => [request.method, request.url]), [
    ['GET', origin + '/s?term=Old+Town+%26+Springfield&covers=2&dateTime=2027-01-08T19%3A00%3A00'], ['POST', QUERY_URL]]);
  assertQuery(requests[1], 'search', 'multi-search', [410001, 410002], '2027-01-08', '19:00', 2, nearby);
});

test('OpenTable search uses the page defaults for a missing date, time or party size', async () => {
  const cases = [
    [{}, '', ['2027-01-08', '19:00', 4]],
    [{ date: '2027-02-01' }, '&dateTime=2027-02-01T19%3A00%3A00', ['2027-02-01', '19:00', 4]],
    [{ time: '12:30' }, '', ['2027-01-08', '12:30', 4]],
    [{ date: '2027-02-01', time: '12:30' }, '&dateTime=2027-02-01T12%3A30%3A00', ['2027-02-01', '12:30', 4]],
    [{ party_size: 5 }, '&covers=5', ['2027-01-08', '19:00', 5]]
  ];
  const state = { ...search(pair), availability: { ...defaults, availabilityPartySize: 4 } };
  for (const [more, query, expected] of cases) {
    const { result, requests } = await pageFor(server({ '/s': { text: html(state) } }, answers())).invoke(SEARCH, { location: 'Springfield', ...more });
    assert.equal(requests[0].url, origin + '/s?term=Springfield' + query);
    assertQuery(requests[1], 'search', 'multi-search', [410001, 410002], ...expected, nearby);
    const { date, time, party_size } = result.data.availability;
    assert.deepEqual([[date, time, party_size], result.data.truncated], [expected, false]);
  }
});

test('OpenTable search takes the token from the first restaurant when its own page has none', async () => {
  const pages = { '/s': { text: html(search(pair), null) }, [PROFILE_PATH]: { text: html(profile()) } };
  const { result, requests } = await pageFor(server(pages, answers(answered(410001, openSlots)))).invoke(SEARCH, { location: 'Springfield' });
  assert.deepEqual(requests.map(request => request.url), [origin + '/s?term=Springfield', origin + PROFILE_PATH, QUERY_URL]);
  assertQuery(requests[2], 'search', 'multi-search', [410001, 410002], '2027-01-08', '19:00', 2, nearby);
  assert.deepEqual(result.data.restaurants.map(item => [item.slots, item.no_slots_reasons]), [[slotRows, []], [null, ['opentable-availability-no-answer']]]);
  assert.deepEqual(result.data.availability, checkedAt());

  pages[PROFILE_PATH] = { status: 403 };
  const refused = await pageFor(server(pages)).invoke(SEARCH, { location: 'Springfield' });
  assert.equal(refused.requests.length, 2);
  assert.deepEqual(refused.result.data.availability, checkedAt({ checked: false, reason: 'opentable-availability-token-missing' }));
});

test('OpenTable search checks the times of the first 20 restaurants and handles no match', async () => {
  const many = Array.from({ length: 22 }, (_, index) => restaurant(410001 + index, 'Fixture ' + index));
  const rows = many.slice(0, 20).map(item => answered(item.restaurantId, []));
  for (const [query, first] of [[answers(...rows), [[], []]], [{ status: 409 }, [null, ['opentable-availability-http-409']]]]) {
    const { result, requests } = await pageFor(server({ '/s': { text: html(search(many)) } }, query)).invoke(SEARCH, { location: 'Springfield' });
    assert.deepEqual(JSON.parse(requests[1].body).variables.restaurantIds, many.slice(0, 20).map(item => item.restaurantId));
    assert.deepEqual(result.data.restaurants.map(item => [item.slots, item.no_slots_reasons]),
      many.map((_, index) => index < 20 ? first : [null, ['opentable-availability-not-checked']]));
  }

  const none = await pageFor(server({ '/s': { text: html(search([])) } })).invoke(SEARCH, { location: 'Nowhere' });
  assert.equal(none.requests.length, 1);
  assert.deepEqual([none.result.data.restaurants, none.result.data.total_results, none.result.data.availability.reason], [[], 0, 'opentable-no-results']);
});

test('OpenTable search refuses a page without results', async () => {
  const cases = [
    [{ text: html(search(pair, { isServerError: true })) }, 'opentable-search-unavailable'],
    [{ text: html(search(pair, { restaurants: null, totalRestaurantCount: 0 })) }, 'opentable-search-unavailable'],
    [{ text: html(search(pair, { totalRestaurantCount: undefined })) }, 'opentable-search-unavailable'],
    [{ text: html(accountLater) }, 'opentable-search-unavailable'],
    [{ text: html(search([restaurant(undefined, 'Fixture House')])) }, 'opentable-restaurant-shape-mismatch'],
    [{ text: '<div id="sec-if-cpt-container"></div>' }, 'opentable-page-data-missing'],
    [{ status: 403, text: 'Access Denied' }, 'opentable-verification-required'],
    [{ type: 'opaqueredirect' }, 'opentable-page-redirected']
  ];
  for (const [fixture, reason] of cases) {
    await refuses(pageFor(server({ '/s': fixture })), SEARCH, { location: 'Springfield' }, reason);
  }
  // Only a restaurant can be removed. The search route itself must still be able to count as retired.
  const retired = await pageFor(server({ '/s': { status: 410 } })).invoke(SEARCH, { location: 'Springfield' });
  assert.equal(retired.result.code, 'RECIPE_ENDPOINT_RETIRED');
});

test('OpenTable reads send nothing for an invalid argument', async () => {
  const cases = [[RESTAURANT, { restaurant_id: 'fixture-house' }], [RESTAURANT, { restaurant_id: '1/../../user' }], [RESTAURANT, { restaurant_id: '0' }],
    [RESTAURANT, { restaurant_id: '410001', date: '2027-02-30' }], [RESTAURANT, { restaurant_id: '410001', date: '' }],
    [SEARCH, { location: '  ' }], [SEARCH, { location: 'Springfield', date: 'tomorrow' }], [SEARCH, { location: 'Springfield', date: '2027-1-8' }],
    [SEARCH, { location: 'Springfield', time: '24:00' }], [SEARCH, { location: 'Springfield', time: '7pm' }]];
  for (const [slug, args] of cases) {
    const { result, requests } = await pageFor(() => undefined).invoke(slug, args);
    assert.equal(result.code, 'RECIPE_SCHEMA_INVALID', JSON.stringify(args));
    assert.deepEqual(requests, []);
  }
});
